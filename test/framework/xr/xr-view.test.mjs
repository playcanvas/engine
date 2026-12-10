import { expect } from 'chai';
import { restore, spy } from 'sinon';

import { EventHandler } from '../../../src/core/event-handler.js';
import { Mat4 } from '../../../src/core/math/mat4.js';
import { XRDEPTHSENSINGFORMAT_F32, XRDEPTHSENSINGUSAGE_CPU } from '../../../src/framework/xr/constants.js';
import { XrView } from '../../../src/framework/xr/xr-view.js';
import { XrViews } from '../../../src/framework/xr/xr-views.js';
import { createApp } from '../../app.mjs';
import { jsdomSetup, jsdomTeardown } from '../../jsdom.mjs';

/**
 * Creates a stand-in for an XRView.
 *
 * @param {string} eye - The eye of the view.
 * @returns {object} The view.
 */
const createXrView = (eye) => {
    const identity = new Mat4().data;
    return {
        eye,
        projectionMatrix: identity,
        transform: {
            matrix: identity,
            inverse: { matrix: identity }
        }
    };
};

/**
 * Creates a stand-in for an XRFrame of a session with CPU depth sensing, which has the given
 * depth for each eye.
 *
 * @param {number} width - The width of the depth of each view.
 * @param {number} height - The height of the depth of each view.
 * @param {Object<string, number[]>} depth - The depth of each eye, in meters.
 * @returns {object} The frame.
 */
const createDepthFrame = (width, height, depth) => ({
    getDepthInformation: xrView => ({
        width,
        height,
        data: new Float32Array(depth[xrView.eye]).buffer,
        rawValueToMeters: 1,
        normDepthBufferFromNormView: { matrix: new Mat4().data }
    })
});

describe('XrView', function () {

    let app;

    beforeEach(function () {
        jsdomSetup();
        app = createApp();
    });

    afterEach(function () {
        restore();
        app.destroy();
        app = null;
        jsdomTeardown();
    });

    describe('#destroy', function () {

        it('stops listening for the loss of the graphics device', function () {
            const onDeviceLost = spy(XrView.prototype, '_onDeviceLost');

            // a view with a camera image texture listens for the loss of the graphics device
            const manager = {
                app,
                views: {
                    supportedColor: true,
                    availableColor: true,
                    supportedDepth: false
                }
            };
            const view = new XrView(manager, { eye: 'none', camera: { width: 4, height: 4 } }, 1);

            app.graphicsDevice.fire('devicelost');
            expect(onDeviceLost.callCount).to.equal(1);

            view.destroy();
            app.graphicsDevice.fire('devicelost');
            expect(onDeviceLost.callCount).to.equal(1);
        });

    });

    describe('#textureDepth', function () {

        let manager;

        beforeEach(function () {
            manager = new EventHandler();
            manager.app = app;
            manager.xrBridge = {
                getViewport: () => ({ x: 0, y: 0, width: 4, height: 4 })
            };
            manager.views = new XrViews(manager);

            // a session with float CPU depth sensing
            const views = manager.views;
            views._supportedDepth = true;
            views._availableDepth = true;
            views._depthUsage = XRDEPTHSENSINGUSAGE_CPU;
            views._depthFormat = XRDEPTHSENSINGFORMAT_F32;
        });

        it('is a texture array that the views of a CPU depth session share, with each view\'s depth in its layer', function () {
            const depth = { left: [1, 2, 3, 4, 5, 6], right: [7, 8, 9, 10, 11, 12] };
            manager.views.update(createDepthFrame(3, 2, depth), [createXrView('left'), createXrView('right')]);

            const [left, right] = manager.views.list;
            const texture = left.textureDepth;
            expect(right.textureDepth).to.equal(texture);
            expect(texture.arrayLength).to.equal(2);
            expect(texture.width).to.equal(3);
            expect(texture.height).to.equal(2);

            const layers = texture._levels[0];
            expect(layers).to.have.lengthOf(2);
            expect(layers[0]).to.be.an.instanceof(Float32Array);
            expect(Array.from(layers[0])).to.deep.equal(depth.left);
            expect(Array.from(layers[1])).to.deep.equal(depth.right);
        });

        it('is a 2D texture of the depth of the only view of a CPU depth session, as floats', function () {
            const depth = { none: [1, 2, 3, 4, 5, 6] };
            manager.views.update(createDepthFrame(3, 2, depth), [createXrView('none')]);

            const texture = manager.views.list[0].textureDepth;
            expect(texture.array).to.equal(false);
            expect(texture.width).to.equal(3);
            expect(texture.height).to.equal(2);
            expect(texture._levels[0]).to.be.an.instanceof(Float32Array);
            expect(Array.from(texture._levels[0])).to.deep.equal(depth.none);
        });

        it('is resized with the depth, and each view fires depth:resize', function () {
            const xrViews = [createXrView('left'), createXrView('right')];
            manager.views.update(createDepthFrame(1, 1, { left: [1], right: [2] }), xrViews);

            const resized = [];
            for (const view of manager.views.list) {
                view.on('depth:resize', () => resized.push(view.eye));
            }
            manager.views.update(createDepthFrame(2, 1, { left: [1, 2], right: [3, 4] }), xrViews);

            const texture = manager.views.list[0].textureDepth;
            expect(texture.width).to.equal(2);
            expect(texture.height).to.equal(1);
            expect(resized).to.deep.equal(['left', 'right']);
            expect(Array.from(texture._levels[0][1])).to.deep.equal([3, 4]);
        });

        it('is destroyed once, when the session ends, if the views share it', function () {
            manager.views.update(createDepthFrame(1, 1, { left: [1], right: [2] }), [createXrView('left'), createXrView('right')]);
            const destroy = spy(manager.views.list[0].textureDepth, 'destroy');

            manager.fire('end');

            expect(destroy.callCount).to.equal(1);
        });

    });

});
