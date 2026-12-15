import { expect } from 'chai';
import sinon from 'sinon';

import { Debug } from '../../../src/core/debug.js';
import { Entity } from '../../../src/framework/entity.js';
import { FEATURE_XR } from '../../../src/framework/features/constants.js';
import { xrPlatform as xrWebgl } from '../../../src/framework/features/platform/xr-webgl.js';
import { xrPlatform as xrWebgpu } from '../../../src/framework/features/platform/xr-webgpu.js';
import { XRSPACE_LOCAL, XRTYPE_VR } from '../../../src/framework/xr/constants.js';
import { XrManager } from '../../../src/framework/xr/xr-manager.js';
import { WebglXrBridge } from '../../../src/platform/graphics/webgl/webgl-xr-bridge.js';
import { WebgpuXrBridge } from '../../../src/platform/graphics/webgpu/webgpu-xr-bridge.js';
import { XrBridge } from '../../../src/platform/graphics/xr-bridge.js';
import { hasFeature } from '../../../src/scene/features/constants.js';
import { createApp } from '../../app.mjs';
import { jsdomSetup, jsdomTeardown } from '../../jsdom.mjs';

describe('XR feature', function () {

    let app;

    // an application without the XR feature
    const createAppWithoutXr = () => {
        app.destroy();
        app = createApp({ appOptions: { features: [] } });
    };

    // the messages of the failed asserts
    const failedAsserts = assert => assert.getCalls().filter(call => !call.args[0]).map(call => call.args[1]);

    beforeEach(function () {
        jsdomSetup();
        app = createApp();
    });

    afterEach(function () {
        sinon.restore();
        app.destroy();
        jsdomTeardown();
    });

    it('creates the XR manager when listed in the features of the application', function () {
        expect(hasFeature(app.graphicsDevice, FEATURE_XR)).to.equal(true);
        expect(app.xr).to.be.an.instanceof(XrManager);
    });

    it('is not installed when not listed', function () {
        createAppWithoutXr();

        expect(hasFeature(app.graphicsDevice, FEATURE_XR)).to.equal(false);
        expect(app.xr).to.equal(null);
        expect(app.graphicsDevice.xrBridgeImpl).to.equal(null);
    });

    it('the platform part of each device gives a device of its type the XR presentation of that type', function () {
        const webgl = { isWebGL2: true, isWebGPU: false, xrBridgeImpl: null };
        const webgpu = { isWebGL2: false, isWebGPU: true, xrBridgeImpl: null };

        // without a package condition, '#features/xr' brings both, so each sets only a device of
        // its type
        for (const device of [webgl, webgpu]) {
            xrWebgl.install({ graphicsDevice: device });
            xrWebgpu.install({ graphicsDevice: device });
        }

        expect(webgl.xrBridgeImpl).to.equal(WebglXrBridge);
        expect(webgpu.xrBridgeImpl).to.equal(WebgpuXrBridge);
    });

    it('asserts when XR presentation is started without the feature', function () {
        createAppWithoutXr();
        const assert = sinon.stub(Debug, 'assert');

        expect(() => new XrBridge(app.graphicsDevice, app)).to.throw();
        expect(failedAsserts(assert)).to.include('XR presentation needs featureXr, listed in AppOptions#features.');
    });

    it('asserts when a camera starts XR without the feature, and calls back with an error', function () {
        createAppWithoutXr();
        const assert = sinon.stub(Debug, 'assert');

        const camera = new Entity('Camera');
        camera.addComponent('camera');
        app.root.addChild(camera);

        const callback = sinon.spy();
        camera.camera.startXr(XRTYPE_VR, XRSPACE_LOCAL, { callback });

        expect(failedAsserts(assert)).to.include('CameraComponent#startXr needs featureXr, listed in AppOptions#features.');
        expect(callback.calledOnce).to.equal(true);
        expect(callback.firstCall.args[0]).to.be.an.instanceof(Error);
    });

    it('the xr option is removed', function () {
        app.destroy();
        const removed = sinon.stub(Debug, 'removed');

        app = createApp({ appOptions: { features: [], xr: XrManager } });

        expect(app.xr).to.equal(null);
        expect(removed.calledWithMatch('AppOptions#xr is removed')).to.equal(true);
    });
});
