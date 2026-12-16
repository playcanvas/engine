import { expect } from 'chai';
import sinon from 'sinon';

import { EventHandler } from '../../../../src/core/event-handler.js';
import { Vec2 } from '../../../../src/core/math/vec2.js';
import { WebgpuXrBridge } from '../../../../src/platform/graphics/webgpu/webgpu-xr-bridge.js';
import { XrBridge } from '../../../../src/platform/graphics/xr-bridge.js';

describe('WebgpuXrBridge', function () {

    let previousBinding;

    // the depth texture the runtime hands out with every view's sub-image, as Safari on visionOS
    // does whether or not the layer asked for one, or null for none
    let depthTexture;

    // the projection layers made so far, whether a new one is lost from the start, and whether one
    // cannot be made at all: a lost layer's texture cannot be acquired, as the Quest Browser's after
    // the headset sleeps and wakes
    let layers;
    let newLayersLost;
    let newLayersFail;

    beforeEach(function () {
        previousBinding = globalThis.XRGPUBinding;
        depthTexture = null;
        layers = [];
        newLayersLost = false;
        newLayersFail = false;
        globalThis.XRGPUBinding = class {
            getPreferredColorFormat() {
                return 'bgra8unorm';
            }

            createProjectionLayer(options) {
                if (newLayersFail) {
                    throw new Error('Unable to create the WebGPU projection layer.');
                }
                const layer = {
                    options,
                    lost: newLayersLost,
                    fixedFoveation: 0,
                    textureWidth: 64 * options.scaleFactor,
                    textureHeight: 32 * options.scaleFactor,
                    destroy: sinon.spy()
                };
                layers.push(layer);
                return layer;
            }

            // a view's sub-image: a slice of the layer's color, and the depth; a layer with a
            // lostFromView fails from that view on, so a frame acquires only the views before it
            getViewSubImage(layer, view) {
                if (layer.lost || view.index >= (layer.lostFromView ?? Infinity)) {
                    throw new Error('Unable to acquire the WebGPU projection layer texture.');
                }
                return {
                    colorTexture: { width: 64, height: 64, format: 'bgra8unorm' },
                    depthStencilTexture: depthTexture,
                    viewport: { x: 0, y: 0, width: 64, height: 64 },
                    getViewDescriptor: () => ({ baseArrayLayer: view.index })
                };
            }
        };
    });

    afterEach(function () {
        globalThis.XRGPUBinding = previousBinding;
    });

    // a depth texture of the format, whose views record the descriptor they were created with
    const createDepthTexture = format => ({
        format,
        createView: sinon.stub().callsFake(descriptor => ({ descriptor }))
    });

    const createBridge = () => {
        const passEncoder = { end: sinon.spy() };
        const commandEncoder = { beginRenderPass: sinon.stub().returns(passEncoder) };
        const device = {
            wgpu: {},
            xrSubImages: [],
            passEncoder,
            commandEncoder,
            on: () => ({ off() {} }),
            getCommandEncoder: () => commandEncoder,
            setXrBackBufferFormat() {},
            _clearXrState() {
                this.xrSubImages.length = 0;
            },
            createXrBridgeImpl: bridge => new WebgpuXrBridge(bridge)
        };
        const bridge = new XrBridge(device, new EventHandler());
        bridge.attachPresentation({
            renderState: { depthNear: 0.1, depthFar: 1000 },
            updateRenderState: sinon.spy()
        }, { framebufferScaleFactor: 1, depthNear: 0.1, depthFar: 1000, onBindingError: sinon.spy() });
        return bridge;
    };

    // an XR frame whose viewer pose has the given number of views
    const frame = viewCount => ({
        getViewerPose: () => ({ views: Array.from({ length: viewCount }, (_, index) => ({ index })) })
    });

    it('clears the depth of every view to the far plane', function () {
        depthTexture = createDepthTexture('depth24plus');
        const bridge = createBridge();
        bridge.impl.beginFrame(frame(2), {});

        const { commandEncoder, passEncoder } = bridge.device;
        expect(bridge.device.xrSubImages).to.have.length(2);
        expect(depthTexture.createView.calledTwice).to.be.true;
        expect(commandEncoder.beginRenderPass.calledTwice).to.be.true;
        expect(passEncoder.end.calledTwice).to.be.true;

        for (let view = 0; view < 2; view++) {
            // the view's own array layer of the depth
            const viewDescriptor = depthTexture.createView.getCall(view).args[0];
            expect(viewDescriptor).to.deep.equal({
                dimension: '2d',
                baseMipLevel: 0,
                mipLevelCount: 1,
                baseArrayLayer: view,
                arrayLayerCount: 1
            });

            const descriptor = commandEncoder.beginRenderPass.getCall(view).args[0];
            expect(descriptor.colorAttachments).to.deep.equal([]);
            const attachment = descriptor.depthStencilAttachment;
            expect(attachment.view).to.equal(depthTexture.createView.getCall(view).returnValue);
            expect(attachment.depthClearValue).to.equal(1);
            expect(attachment.depthLoadOp).to.equal('clear');
            expect(attachment.depthStoreOp).to.equal('store');

            // a depth-only format takes no stencil operations
            expect(attachment).to.not.have.property('stencilLoadOp');
            expect(attachment).to.not.have.property('stencilStoreOp');
        }
    });

    it('clears the stencil of a depth-stencil texture along with its depth', function () {
        depthTexture = createDepthTexture('depth24plus-stencil8');
        const bridge = createBridge();
        bridge.impl.beginFrame(frame(1), {});

        const attachment = bridge.device.commandEncoder.beginRenderPass.firstCall.args[0].depthStencilAttachment;
        expect(attachment.depthLoadOp).to.equal('clear');
        expect(attachment.depthStoreOp).to.equal('store');
        expect(attachment.stencilLoadOp).to.equal('clear');
        expect(attachment.stencilStoreOp).to.equal('store');
    });

    it('clears no depth for a view without one', function () {
        const bridge = createBridge();
        bridge.impl.beginFrame(frame(1), {});
        expect(bridge.device.xrSubImages).to.have.length(1);
        expect(bridge.device.commandEncoder.beginRenderPass.called).to.be.false;
    });

    it('makes the projection layer again once a second frame in a row cannot acquire its texture', function () {
        const bridge = createBridge();
        const session = bridge._session;
        const lost = bridge.impl.presentationLayer;
        lost.lost = true;

        // the first frame the layer is lost in reports the error and has no views
        bridge.impl.beginFrame(frame(2), {});
        expect(bridge._onBindingError.calledOnce).to.be.true;
        expect(bridge.device.xrSubImages).to.have.length(0);
        expect(layers).to.have.length(1);

        // the second replaces it in the session with a new layer, leaving the depth range as it is
        // (one changed earlier in the frame is not yet in the render state), and destroys it
        bridge.impl.beginFrame(frame(2), {});
        expect(bridge._onBindingError.calledTwice).to.be.true;
        const layer = bridge.impl.presentationLayer;
        expect(layer).to.not.equal(lost);
        expect(layers).to.have.length(2);
        expect(session.updateRenderState.lastCall.args[0]).to.deep.equal({ layers: [layer] });
        expect(lost.destroy.calledOnce).to.be.true;

        // and the next frame draws into it
        bridge.impl.beginFrame(frame(2), {});
        expect(bridge.device.xrSubImages).to.have.length(2);
        expect(bridge._onBindingError.calledTwice).to.be.true;
    });

    it('keeps no view, and clears no depth, of a frame that cannot acquire a later view\'s texture', function () {
        depthTexture = createDepthTexture('depth24plus');
        const bridge = createBridge();
        const lost = bridge.impl.presentationLayer;
        lost.lostFromView = 1;

        // the second frame makes the layer again and destroys the lost one, which neither frame's
        // first view, nor its depth clear, may then reference
        for (let i = 0; i < 2; i++) {
            bridge.impl.beginFrame(frame(2), {});
            expect(bridge.device.xrSubImages).to.have.length(0);
        }
        expect(lost.destroy.calledOnce).to.be.true;
        expect(bridge.device.commandEncoder.beginRenderPass.called).to.be.false;

        // the next frame draws both views into the new layer and clears both depths
        bridge.impl.beginFrame(frame(2), {});
        expect(bridge.device.xrSubImages).to.have.length(2);
        expect(bridge.device.commandEncoder.beginRenderPass.calledTwice).to.be.true;
    });

    it('keeps the projection layer when a single frame cannot acquire its texture', function () {
        const bridge = createBridge();
        const layer = bridge.impl.presentationLayer;

        for (let i = 0; i < 2; i++) {
            layer.lost = true;
            bridge.impl.beginFrame(frame(1), {});
            layer.lost = false;
            bridge.impl.beginFrame(frame(1), {});
            expect(bridge.device.xrSubImages).to.have.length(1);
        }
        expect(layers).to.have.length(1);
        expect(layer.destroy.called).to.be.false;
    });

    it('makes the projection layer again about once a second while the new one fails as well', function () {
        const bridge = createBridge();
        bridge.impl.presentationLayer.lost = true;
        newLayersLost = true;

        // once on the second failing frame, and not again for the next 59
        for (let i = 0; i < 61; i++) bridge.impl.beginFrame(frame(1), {});
        expect(layers).to.have.length(2);
        expect(bridge._onBindingError.callCount).to.equal(61);

        // and again on the 60th after it
        bridge.impl.beginFrame(frame(1), {});
        expect(layers).to.have.length(3);

        // a layer that works then recovers the session
        newLayersLost = false;
        for (let i = 0; i < 60; i++) bridge.impl.beginFrame(frame(1), {});
        expect(layers).to.have.length(4);
        bridge.impl.beginFrame(frame(1), {});
        expect(bridge.device.xrSubImages).to.have.length(1);
    });

    it('makes the projection layer again for a later loss, once a frame has drawn', function () {
        const bridge = createBridge();
        bridge.impl.presentationLayer.lost = true;
        for (let i = 0; i < 3; i++) bridge.impl.beginFrame(frame(1), {});
        expect(bridge.device.xrSubImages).to.have.length(1);

        bridge.impl.presentationLayer.lost = true;
        for (let i = 0; i < 2; i++) bridge.impl.beginFrame(frame(1), {});
        expect(layers).to.have.length(3);
    });

    it('keeps the fixed foveation of the lost projection layer', function () {
        const bridge = createBridge();
        const lost = bridge.impl.presentationLayer;
        lost.fixedFoveation = 0.5;
        lost.lost = true;

        for (let i = 0; i < 2; i++) bridge.impl.beginFrame(frame(1), {});
        expect(bridge.impl.presentationLayer).to.not.equal(lost);
        expect(bridge.impl.presentationLayer.fixedFoveation).to.equal(0.5);
    });

    it('reports a failure to make the projection layer again', function () {
        const bridge = createBridge();
        const lost = bridge.impl.presentationLayer;
        lost.lost = true;
        newLayersFail = true;

        // the acquire failure of both frames, then the failure to make the layer
        for (let i = 0; i < 2; i++) {
            expect(() => bridge.impl.beginFrame(frame(1), {})).to.not.throw();
        }
        expect(bridge._onBindingError.callCount).to.equal(3);
        expect(bridge._onBindingError.lastCall.args[0].message).to.equal('Unable to create the WebGPU projection layer.');
        expect(lost.destroy.called).to.be.false;
    });

    it('keeps the binding and the layer together when the new layer cannot be made', function () {
        const bridge = createBridge();
        const binding = bridge.impl.graphicsBinding;
        const lost = bridge.impl.presentationLayer;
        lost.lost = true;
        newLayersFail = true;

        for (let i = 0; i < 2; i++) bridge.impl.beginFrame(frame(1), {});
        expect(bridge.impl.graphicsBinding).to.equal(binding);
        expect(bridge.impl.presentationLayer).to.equal(lost);
    });

    it('counts the failing frames again after the graphics device is lost', function () {
        const bridge = createBridge();
        bridge.impl.presentationLayer.lost = true;
        bridge.impl.beginFrame(frame(1), {});
        expect(bridge.impl._acquireFailures).to.equal(1);

        bridge.impl.onGraphicsDeviceLost();
        expect(bridge.impl._acquireFailures).to.equal(0);
    });

    describe('#setFramebufferScaleFactor', function () {

        // like the browser, the session presents the layers of an update to its render state from
        // the next frame
        const present = (session) => {
            session.renderState.layers = session.updateRenderState.lastCall.args[0].layers;
        };

        it('makes the projection layer again at the new scale, and draws into it from the frame the session presents it in', function () {
            const bridge = createBridge();
            const session = bridge._session;
            present(session);
            const binding = bridge.impl.graphicsBinding;
            const getViewSubImage = sinon.spy(binding, 'getViewSubImage');
            const [replaced] = layers;

            bridge.setFramebufferScaleFactor(0.5);
            expect(layers).to.have.length(2);
            const layer = layers[1];
            expect(layer.options).to.deep.equal({ colorFormat: 'bgra8unorm', scaleFactor: 0.5, textureType: 'texture-array' });
            expect(session.updateRenderState.lastCall.args[0]).to.deep.equal({ layers: [layer] });
            expect(bridge.impl.graphicsBinding).to.equal(binding);

            // until then, frames draw into the layer it replaces
            const size = new Vec2();
            bridge.impl.getFramebufferSize(frame(1), size);
            expect(size).to.deep.equal(new Vec2(64, 32));
            bridge.impl.beginFrame(frame(1), {});
            expect(getViewSubImage.lastCall.args[0]).to.equal(replaced);
            expect(replaced.destroy.called).to.be.false;

            // from then, the size and viewports read before beginFrame follow it, and the layer it
            // replaces is destroyed
            present(session);
            bridge.impl.getFramebufferSize(frame(1), size);
            expect(size).to.deep.equal(new Vec2(32, 16));
            expect(replaced.destroy.calledOnce).to.be.true;
            bridge.impl.getViewport(frame(1), { index: 0 });
            expect(getViewSubImage.lastCall.args[0]).to.equal(layer);
            bridge.impl.beginFrame(frame(1), {});
            expect(getViewSubImage.lastCall.args[0]).to.equal(layer);
            expect(bridge.device.xrSubImages).to.have.length(1);
            expect(layer.destroy.called).to.be.false;
        });

        it('keeps the fixed foveation of the newest projection layer', function () {
            const bridge = createBridge();
            bridge.impl.presentationLayer.fixedFoveation = 0.5;
            bridge.setFramebufferScaleFactor(0.5);
            expect(layers[1].fixedFoveation).to.equal(0.5);

            // the foveation is set on the new layer before the session presents it
            bridge.impl.presentationLayer.fixedFoveation = 1;
            expect(layers[1].fixedFoveation).to.equal(1);
            bridge.setFramebufferScaleFactor(0.25);
            expect(layers[2].fixedFoveation).to.equal(1);
        });

        it('destroys a projection layer made at a new scale that the session never presents', function () {
            const bridge = createBridge();
            const session = bridge._session;
            present(session);

            bridge.setFramebufferScaleFactor(0.5);
            bridge.setFramebufferScaleFactor(0.25);
            const [replaced, skipped, layer] = layers;
            expect(skipped.destroy.calledOnce).to.be.true;
            expect(replaced.destroy.called).to.be.false;

            present(session);
            bridge.impl.beginFrame(frame(1), {});
            expect(replaced.destroy.calledOnce).to.be.true;
            expect(layer.destroy.called).to.be.false;
            expect(bridge.impl.presentationLayer).to.equal(layer);
        });

        it('reports a failure to make the projection layer, and keeps the current one', function () {
            const bridge = createBridge();
            const layer = bridge.impl.presentationLayer;
            newLayersFail = true;

            expect(() => bridge.setFramebufferScaleFactor(0.5)).to.not.throw();
            expect(bridge._onBindingError.calledOnce).to.be.true;
            expect(bridge.impl.presentationLayer).to.equal(layer);
            expect(bridge._session.updateRenderState.calledOnce).to.be.true;
        });

        it('makes a lost projection layer again at the new scale, in place of one the session does not present yet', function () {
            const bridge = createBridge();
            const lost = bridge.impl.presentationLayer;
            bridge.setFramebufferScaleFactor(0.5);
            const pending = layers[1];

            lost.lost = true;
            for (let i = 0; i < 2; i++) bridge.impl.beginFrame(frame(1), {});
            expect(layers).to.have.length(3);
            expect(layers[2].options.scaleFactor).to.equal(0.5);
            expect(pending.destroy.calledOnce).to.be.true;
            expect(lost.destroy.calledOnce).to.be.true;
            expect(bridge.impl.presentationLayer).to.equal(layers[2]);
        });

        it('makes no projection layer while the graphics device is lost, and makes the restored one at the new scale', async function () {
            const bridge = createBridge();
            bridge.impl.onGraphicsDeviceLost();
            bridge.setFramebufferScaleFactor(0.5);
            expect(layers).to.have.length(1);

            bridge.impl.onGraphicsDeviceRestored();
            await new Promise((resolve) => {
                setTimeout(resolve);
            });
            expect(layers).to.have.length(2);
            expect(layers[1].options.scaleFactor).to.equal(0.5);
        });

    });
});
