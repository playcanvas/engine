import { expect } from 'chai';
import sinon from 'sinon';

import { EventHandler } from '../../../../src/core/event-handler.js';
import { Vec2 } from '../../../../src/core/math/vec2.js';
import { WebglXrBridge } from '../../../../src/platform/graphics/webgl/webgl-xr-bridge.js';
import { XrBridge } from '../../../../src/platform/graphics/xr-bridge.js';

describe('WebglXrBridge', function () {

    let previous;

    // the base layers and bindings made so far, and whether a new layer cannot be made
    let layers;
    let bindings;
    let newLayersFail;

    beforeEach(function () {
        previous = {
            window: globalThis.window,
            XRWebGLLayer: globalThis.XRWebGLLayer,
            XRWebGLBinding: globalThis.XRWebGLBinding
        };
        layers = [];
        bindings = [];
        newLayersFail = false;

        globalThis.XRWebGLLayer = class {
            fixedFoveation = 0;

            framebuffer = {};

            constructor(session, gl, init) {
                if (newLayersFail) {
                    throw new Error('Unable to create the WebGL layer.');
                }
                this.init = init;
                this.framebufferWidth = 64 * init.framebufferScaleFactor;
                this.framebufferHeight = 32 * init.framebufferScaleFactor;
                layers.push(this);
            }
        };
        globalThis.XRWebGLBinding = class {
            constructor() {
                bindings.push(this);
            }
        };
        globalThis.window = { XRWebGLBinding: globalThis.XRWebGLBinding };
    });

    afterEach(function () {
        for (const [name, value] of Object.entries(previous)) {
            if (value === undefined) {
                delete globalThis[name];
            } else {
                globalThis[name] = value;
            }
        }
    });

    const createBridge = () => {
        const device = {
            gl: { makeXRCompatible: () => Promise.resolve() },
            defaultFramebuffer: null,
            on: () => ({ off() {} }),
            createXrBridgeImpl: bridge => new WebglXrBridge(bridge)
        };
        const bridge = new XrBridge(device, new EventHandler());
        bridge.attachPresentation({
            renderState: { depthNear: 0.1, depthFar: 1000 },
            updateRenderState: sinon.spy()
        }, { framebufferScaleFactor: 1, depthNear: 0.1, depthFar: 1000, onBindingError: sinon.spy() });
        return bridge;
    };

    // like the browser, the session presents the base layer of an update to its render state from
    // the next frame
    const present = (session) => {
        session.renderState.baseLayer = session.updateRenderState.lastCall.args[0].baseLayer;
    };

    describe('#setFramebufferScaleFactor', function () {

        it('makes the base layer again at the new scale, with the fixed foveation of the one it replaces', function () {
            const bridge = createBridge();
            const session = bridge._session;
            const [replaced] = layers;
            replaced.fixedFoveation = 0.5;

            bridge.setFramebufferScaleFactor(0.5);
            expect(layers).to.have.length(2);
            const layer = layers[1];
            expect(layer.init).to.deep.equal({
                alpha: true,
                depth: true,
                stencil: true,
                framebufferScaleFactor: 0.5,
                antialias: false
            });
            expect(layer.fixedFoveation).to.equal(0.5);
            expect(bridge.impl.presentationLayer).to.equal(layer);

            // the depth range is left as it is, and the binding, which belongs to the session, is kept
            expect(session.updateRenderState.lastCall.args[0]).to.deep.equal({ baseLayer: layer });
            expect(bindings).to.have.length(1);
        });

        it('draws into the base layer the session presents', function () {
            const bridge = createBridge();
            const session = bridge._session;
            present(session);
            const [replaced] = layers;
            bridge.setFramebufferScaleFactor(0.5);
            const layer = layers[1];

            // until it presents the new layer, frames draw into the one it replaces
            const frame = { session };
            const size = new Vec2();
            bridge.impl.getFramebufferSize(frame, size);
            expect(size).to.deep.equal(new Vec2(64, 32));
            bridge.impl.beginFrame(frame, null);
            expect(bridge.device.defaultFramebuffer).to.equal(replaced.framebuffer);

            present(session);
            bridge.impl.getFramebufferSize(frame, size);
            expect(size).to.deep.equal(new Vec2(32, 16));
            bridge.impl.beginFrame(frame, null);
            expect(bridge.device.defaultFramebuffer).to.equal(layer.framebuffer);
        });

        it('reports a failure to make the base layer, and keeps the current one', function () {
            const bridge = createBridge();
            const [layer] = layers;
            newLayersFail = true;

            expect(() => bridge.setFramebufferScaleFactor(0.5)).to.not.throw();
            expect(bridge._onBindingError.calledOnce).to.be.true;
            expect(bridge.impl.presentationLayer).to.equal(layer);
            expect(bridge._session.updateRenderState.calledOnce).to.be.true;
        });

        it('makes no base layer while the graphics device is lost, and makes the restored one at the new scale', async function () {
            const bridge = createBridge();
            bridge.impl.onGraphicsDeviceLost();
            bridge.setFramebufferScaleFactor(0.5);
            expect(layers).to.have.length(1);

            bridge.impl.onGraphicsDeviceRestored();
            await new Promise((resolve) => {
                setTimeout(resolve);
            });
            expect(layers).to.have.length(2);
            expect(layers[1].init.framebufferScaleFactor).to.equal(0.5);
        });

    });

    describe('#syncCameraColorTexture', function () {

        const camera = { width: 4, height: 8 };

        // records the copy's GL calls and the texture bound to the active unit, and gives a texture
        // nothing has used yet, so it is not on the GPU
        const setUp = () => {
            const bridge = createBridge();
            const device = bridge.device;
            const gl = device.gl;
            Object.assign(gl, {
                TEXTURE_2D: 0x0DE1,
                FRAMEBUFFER: 0x8D40,
                READ_FRAMEBUFFER: 0x8CA8,
                DRAW_FRAMEBUFFER: 0x8CA9,
                COLOR_ATTACHMENT0: 0x8CE0,
                COLOR_BUFFER_BIT: 0x4000,
                NEAREST: 0x2600,
                bound: null,
                bindTexture: sinon.spy((target, glTexture) => {
                    gl.bound = glTexture;
                }),
                createFramebuffer: () => ({}),
                framebufferTexture2D: sinon.spy(),
                bindFramebuffer: () => {},
                blitFramebuffer: sinon.spy()
            });
            device.textureUnit = 0;
            device.textureUnits = [[null, null, null, null], [null, null, null, null]];
            device.setFramebuffer = () => {};

            // like the engine's, creates the texture on the GPU the first time, and binds it
            device.setTexture = sinon.spy((texture, unit) => {
                texture.impl._glTexture ??= { name: 'copy' };
                device.textureUnit = unit;
                device.textureUnits[unit][0] = texture.impl._glTexture;
                gl.bound = texture.impl._glTexture;
            });

            // like Chrome's, binds the camera image to the active unit as it makes it, which WebGL
            // does not track
            const image = { name: 'camera image' };
            bindings[0].getCameraImage = () => {
                gl.bound = image;
                return image;
            };

            const texture = { impl: {} };
            return { bridge, device, gl, image, texture };
        };

        it('creates the texture on the GPU if nothing has used it yet, so the first frame is copied', function () {
            const { bridge, device, gl, image, texture } = setUp();

            bridge.impl.syncCameraColorTexture(camera, texture);
            expect(device.setTexture.calledOnceWithExactly(texture, 0)).to.be.true;
            expect(gl.framebufferTexture2D.firstCall.args[3]).to.equal(image);
            expect(gl.framebufferTexture2D.secondCall.args[3]).to.equal(texture.impl._glTexture);
            expect(gl.blitFramebuffer.calledOnce).to.be.true;

            bridge.impl.syncCameraColorTexture(camera, texture);
            expect(device.setTexture.calledOnce).to.be.true;
            expect(gl.blitFramebuffer.calledTwice).to.be.true;
        });

        it('binds back the texture the engine has on the active unit, in place of the camera image', function () {
            const { bridge, device, gl, texture } = setUp();
            texture.impl._glTexture = { name: 'copy' };
            const font = { name: 'font' };
            device.textureUnit = 1;
            device.textureUnits[1][0] = font;
            gl.bound = font;

            bridge.impl.syncCameraColorTexture(camera, texture);
            expect(gl.bindTexture.calledOnceWithExactly(gl.TEXTURE_2D, font)).to.be.true;
            expect(gl.bound).to.equal(font);
        });

    });
});
