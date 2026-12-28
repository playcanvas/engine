import { expect } from 'chai';
import sinon from 'sinon';

import { WebgpuDebug } from '../../../../src/platform/graphics/webgpu/webgpu-debug.js';

// the queries a GPU process crash leaves pending reject, instead of reporting an error
const lostError = () => new DOMException('Instance dropped in popErrorScope', 'OperationError');

const createLostDevice = () => ({
    wgpu: {
        pushErrorScope() {},
        popErrorScope: () => Promise.reject(lostError())
    }
});

describe('WebgpuDebug', function () {
    afterEach(function () {
        sinon.restore();
    });

    describe('#end', function () {
        it('resolves without logging when the device is lost', async function () {
            const consoleError = sinon.stub(console, 'error');
            const device = createLostDevice();
            WebgpuDebug.validate(device);
            await WebgpuDebug.end(device, 'test');
            expect(consoleError.called).to.be.false;
        });
    });

    describe('#endWithFallback', function () {
        it('does not log a second scope failure on device loss', async function () {
            const report = sinon.stub(console, 'error');
            const device = createLostDevice();
            WebgpuDebug.validate(device);
            await WebgpuDebug.endWithFallback(device, 'test', Promise.resolve(lostError()));
            expect(report.called).to.be.false;
        });

        it('reports the encoder error only once when submission also fails', async function () {
            const report = sinon.stub(console, 'error');
            const device = {
                wgpu: {
                    pushErrorScope() {},
                    popErrorScope: () => Promise.resolve({ message: 'invalid encoder' })
                }
            };
            WebgpuDebug.validate(device);
            await WebgpuDebug.endWithFallback(device, 'test', Promise.resolve({ message: 'invalid submission' }));
            expect(report.calledOnce).to.be.true;
            expect(report.firstCall.args[0]).to.include('invalid encoder');
        });
    });

    describe('#endShader', function () {
        it('resolves without logging when the device is lost', async function () {
            const consoleError = sinon.stub(console, 'error');
            const device = createLostDevice();
            const shaderModule = { getCompilationInfo: () => Promise.reject(lostError()) };
            WebgpuDebug.validate(device);
            await WebgpuDebug.endShader(device, shaderModule, 'source');
            expect(consoleError.called).to.be.false;
        });
    });
});
