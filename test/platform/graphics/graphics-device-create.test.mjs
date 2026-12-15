import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { expect } from 'chai';
import sinon from 'sinon';

import { Debug } from '../../../src/core/debug.js';
import { DEVICETYPE_NULL, DEVICETYPE_WEBGL2, DEVICETYPE_WEBGPU } from '../../../src/platform/graphics/constants.js';
import { createGraphicsDeviceFrom } from '../../../src/platform/graphics/graphics-device-create-core.js';
import { createGraphicsDevice as createWebglEntryDevice } from '../../../src/platform/graphics/graphics-device-create-webgl.js';
import { createGraphicsDevice as createWebgpuEntryDevice } from '../../../src/platform/graphics/graphics-device-create-webgpu.js';
import { createGraphicsDevice } from '../../../src/platform/graphics/graphics-device-create.js';
import { deviceConfig as deviceConfigWebgl } from '../../../src/platform/graphics/webgl/device-config-webgl.js';
import { deviceConfig as deviceConfigWebgpu } from '../../../src/platform/graphics/webgpu/device-config-webgpu.js';
import { WebgpuGraphicsDevice } from '../../../src/platform/graphics/webgpu/webgpu-graphics-device.js';

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));

// the device types, and the fallback, of the device config that '#device/config' resolves to in
// node with the given package conditions, as a bundler with the same conditions would resolve it
const resolvedDeviceTypes = (conditions) => {
    const script = `
        const { deviceConfig } = await import('#device/config');
        console.log([...deviceConfig.creators.keys()].join() + '|' + (deviceConfig.fallbackDeviceType ?? ''));
    `;
    return execFileSync(process.execPath, [
        ...conditions.map(condition => `--conditions=${condition}`),
        '--input-type=module', '--eval', script
    ], { cwd: ROOT, encoding: 'utf8' }).trim();
};

/**
 * Waits for a promise to settle. The devices tested here fail without waiting on anything but
 * microtasks, so a promise still pending after the timeout will never settle.
 *
 * @param {Promise} promise - The promise.
 * @returns {Promise<{ status: string, value?: any, reason?: any }>} The outcome, with a status of
 * 'fulfilled', 'rejected' or 'pending'.
 */
const settle = (promise) => {
    let timer;
    const timeout = new Promise((resolve) => {
        timer = setTimeout(() => resolve({ status: 'pending' }), 100);
    });
    const outcome = promise.then(
        value => ({ status: 'fulfilled', value }),
        reason => ({ status: 'rejected', reason })
    );
    return Promise.race([outcome, timeout]).finally(() => clearTimeout(timer));
};

describe('createGraphicsDevice', function () {

    let canvas;

    beforeEach(function () {
        // a canvas without a WebGL 2 context, as in a browser with WebGL disabled, which makes the
        // WebGL device constructor throw synchronously
        canvas = { width: 1, height: 1, getContext: sinon.stub().returns(null) };

        // silence the error logged for each device that fails to be created
        sinon.stub(console, 'log');
    });

    afterEach(function () {
        sinon.restore();
    });

    const expectFailure = (result, errorMessages, webglAttempted = true) => {
        expect(result.status).to.equal('rejected');
        expect(result.reason).to.be.an.instanceof(AggregateError);
        expect(result.reason.message).to.equal('Failed to create a graphics device');
        expect(result.reason.errors.map(err => err.message)).to.deep.equal(errorMessages);
        expect(canvas.getContext.calledWith('webgl2'), 'WebGL attempted').to.equal(webglAttempted);
    };

    // exposes WebGPU to the device creation, so that it is attempted, with its initialization
    // stubbed. Returns the stub.
    const exposeWebgpu = (context) => {
        context.hadWindow = 'window' in globalThis;
        context.savedWindow = globalThis.window;
        globalThis.window = { navigator: { gpu: {} } };
        return sinon.stub(WebgpuGraphicsDevice.prototype, 'initWebGpu');
    };

    const restoreWindow = (context) => {
        if (context.hadWindow) {
            globalThis.window = context.savedWindow;
        } else {
            delete globalThis.window;
        }
    };

    describe('when WebGL is attempted first', function () {

        it('rejects when WebGL fails', async function () {
            const result = await settle(createGraphicsDevice(canvas, {
                deviceTypes: [DEVICETYPE_WEBGL2]
            }));
            expectFailure(result, ['WebGL not supported']);
        });

    });

    describe('when a null device is requested', function () {

        let warnOnce;

        beforeEach(function () {
            warnOnce = sinon.stub(Debug, 'warnOnce');
        });

        it('ignores it with a warning, and rejects when WebGL fails', async function () {
            const result = await settle(createGraphicsDevice(canvas, {
                deviceTypes: [DEVICETYPE_WEBGL2, DEVICETYPE_NULL]
            }));
            expectFailure(result, ['WebGL not supported']);
            expect(warnOnce.calledOnce).to.be.true;
            expect(warnOnce.firstCall.args[0]).to.include('NullGraphicsDevice');
        });

        it('attempts the default device types when it is the only device type requested', async function () {
            // a stubbed WebGPU, so that the outcome does not depend on the WebGPU of the test run
            const context = {};
            const initWebGpu = exposeWebgpu(context);
            initWebGpu.rejects(new Error('No WebGPU adapter'));
            try {
                const deviceTypes = [DEVICETYPE_NULL];
                const result = await settle(createGraphicsDevice(canvas, { deviceTypes }));
                expectFailure(result, ['No WebGPU adapter', 'WebGL not supported']);
                expect(warnOnce.calledOnce).to.be.true;

                // the array passed in is not modified
                expect(deviceTypes).to.deep.equal([DEVICETYPE_NULL]);
            } finally {
                restoreWindow(context);
            }
        });

    });

    describe('when WebGPU is attempted first', function () {

        const context = {};
        let initWebGpu;

        beforeEach(function () {
            initWebGpu = exposeWebgpu(context);
        });

        afterEach(function () {
            restoreWindow(context);
        });

        it('attempts WebGPU and then WebGL when no device types are passed', async function () {
            initWebGpu.rejects(new Error('No WebGPU adapter'));
            const result = await settle(createGraphicsDevice(canvas));
            expectFailure(result, ['No WebGPU adapter', 'WebGL not supported']);
        });

        it('creates WebGL only when only WebGL is requested', async function () {
            const result = await settle(createGraphicsDevice(canvas, {
                deviceTypes: [DEVICETYPE_WEBGL2]
            }));
            expectFailure(result, ['WebGL not supported']);
            expect(initWebGpu.called, 'WebGPU attempted').to.be.false;
        });

        it('attempts WebGL before WebGPU when requested in that order', async function () {
            initWebGpu.rejects(new Error('No WebGPU adapter'));
            const result = await settle(createGraphicsDevice(canvas, {
                deviceTypes: [DEVICETYPE_WEBGL2, DEVICETYPE_WEBGPU]
            }));
            expectFailure(result, ['WebGL not supported', 'No WebGPU adapter']);
        });

        it('rejects when WebGPU rejects and WebGL fails', async function () {
            initWebGpu.rejects(new Error('No WebGPU adapter'));
            const result = await settle(createGraphicsDevice(canvas, {
                deviceTypes: [DEVICETYPE_WEBGPU]
            }));
            expectFailure(result, ['No WebGPU adapter', 'WebGL not supported']);
        });

        it('rejects when WebGPU resolves without a device and WebGL fails', async function () {
            initWebGpu.resolves(null);
            const result = await settle(createGraphicsDevice(canvas, {
                deviceTypes: [DEVICETYPE_WEBGPU]
            }));
            expectFailure(result, ['WebGL not supported']);
        });

        it('rejects when no WebGPU adapter is available and WebGL fails', async function () {
            initWebGpu.callThrough();
            globalThis.window.navigator.gpu.requestAdapter = sinon.stub().resolves(null);
            const result = await settle(createGraphicsDevice(canvas, {
                deviceTypes: [DEVICETYPE_WEBGPU]
            }));
            expectFailure(result, ['Unable to retrieve a WebGPU adapter', 'WebGL not supported']);
        });

        it('rejects when WebGPU is disabled on a PowerVR adapter and WebGL fails', async function () {
            initWebGpu.callThrough();
            globalThis.window.navigator.gpu.requestAdapter = sinon.stub().resolves({ info: { vendor: 'img-tec' } });
            const result = await settle(createGraphicsDevice(canvas, {
                deviceTypes: [DEVICETYPE_WEBGPU]
            }));
            expectFailure(result, [
                'WebGPU is disabled on Imagination PowerVR GPUs due to driver issues. See https://github.com/playcanvas/engine/issues/8874',
                'WebGL not supported'
            ]);
        });

        it('does not fall back to a requested null device when WebGPU and WebGL fail', async function () {
            sinon.stub(Debug, 'warnOnce');
            initWebGpu.rejects(new Error('No WebGPU adapter'));
            const result = await settle(createGraphicsDevice(canvas, {
                deviceTypes: [DEVICETYPE_WEBGPU, DEVICETYPE_WEBGL2, DEVICETYPE_NULL]
            }));
            expectFailure(result, ['No WebGPU adapter', 'WebGL not supported']);
        });

    });

    describe('createGraphicsDevice of the root entry point under a platform package condition', function () {

        const context = {};
        let initWebGpu;
        let warnOnce;

        beforeEach(function () {
            initWebGpu = exposeWebgpu(context);
            warnOnce = sinon.stub(Debug, 'warnOnce');
        });

        afterEach(function () {
            restoreWindow(context);
        });

        it('resolves #device/config to the device types of the condition', function () {
            this.timeout(10000);
            expect(resolvedDeviceTypes([])).to.equal('webgpu,webgpu:bare,webgl2,webgl2:bare|webgl2');
            expect(resolvedDeviceTypes(['playcanvas-webgl'])).to.equal('webgl2,webgl2:bare|webgl2');
            expect(resolvedDeviceTypes(['playcanvas-webgpu'])).to.equal('webgpu,webgpu:bare|');
        });

        it('under playcanvas-webgl, ignores WebGPU with a warning naming the condition', async function () {
            const result = await settle(createGraphicsDeviceFrom(canvas, {
                deviceTypes: [DEVICETYPE_WEBGPU, DEVICETYPE_WEBGL2]
            }, 'playcanvas', deviceConfigWebgl));
            expectFailure(result, ['WebGL not supported']);
            expect(initWebGpu.called, 'WebGPU attempted').to.be.false;
            expect(warnOnce.calledOnce).to.be.true;
            expect(warnOnce.firstCall.args[0]).to.include('\'playcanvas-webgl\' package condition').and.include('webgpu');
        });

        it('under playcanvas-webgpu, does not fall back to WebGL', async function () {
            initWebGpu.rejects(new Error('No WebGPU adapter'));
            const result = await settle(createGraphicsDeviceFrom(canvas, {}, 'playcanvas', deviceConfigWebgpu));
            expectFailure(result, ['No WebGPU adapter'], false);
        });

    });

    describe('createGraphicsDevice of the WebGL entry point', function () {

        const context = {};
        let initWebGpu;
        let warnOnce;

        beforeEach(function () {
            initWebGpu = exposeWebgpu(context);
            warnOnce = sinon.stub(Debug, 'warnOnce');
        });

        afterEach(function () {
            restoreWindow(context);
        });

        it('creates WebGL by default, and not WebGPU, even where it is available', async function () {
            const result = await settle(createWebglEntryDevice(canvas));
            expectFailure(result, ['WebGL not supported']);
            expect(initWebGpu.called, 'WebGPU attempted').to.be.false;
        });

        it('ignores WebGPU with a warning', async function () {
            const result = await settle(createWebglEntryDevice(canvas, {
                deviceTypes: [DEVICETYPE_WEBGPU, DEVICETYPE_WEBGL2]
            }));
            expectFailure(result, ['WebGL not supported']);
            expect(initWebGpu.called, 'WebGPU attempted').to.be.false;
            expect(warnOnce.calledOnce).to.be.true;
            expect(warnOnce.firstCall.args[0]).to.include('playcanvas/webgl').and.include('webgpu');
        });

    });

    describe('createGraphicsDevice of the WebGPU entry point', function () {

        const context = {};
        let initWebGpu;
        let warnOnce;

        beforeEach(function () {
            initWebGpu = exposeWebgpu(context);
            warnOnce = sinon.stub(Debug, 'warnOnce');
        });

        afterEach(function () {
            restoreWindow(context);
        });

        it('resolves with the WebGPU device', async function () {
            const device = {};
            initWebGpu.resolves(device);
            const result = await settle(createWebgpuEntryDevice(canvas));
            expect(result.status).to.equal('fulfilled');
            expect(result.value).to.equal(device);
        });

        it('does not fall back to WebGL when WebGPU fails', async function () {
            initWebGpu.rejects(new Error('No WebGPU adapter'));
            const result = await settle(createWebgpuEntryDevice(canvas));
            expectFailure(result, ['No WebGPU adapter'], false);
        });

        it('rejects where WebGPU is not available', async function () {
            delete globalThis.window.navigator.gpu;
            const result = await settle(createWebgpuEntryDevice(canvas));
            expectFailure(result, [], false);
            expect(initWebGpu.called, 'WebGPU attempted').to.be.false;
        });

        it('ignores WebGL with a warning', async function () {
            initWebGpu.rejects(new Error('No WebGPU adapter'));
            const result = await settle(createWebgpuEntryDevice(canvas, {
                deviceTypes: [DEVICETYPE_WEBGL2]
            }));
            expectFailure(result, ['No WebGPU adapter'], false);
            expect(warnOnce.calledOnce).to.be.true;
            expect(warnOnce.firstCall.args[0]).to.include('playcanvas/webgpu').and.include('webgl2');
        });

    });

});
