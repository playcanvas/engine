import { expect } from 'chai';

import { NullGraphicsDevice } from '../../../../src/platform/graphics/null/null-graphics-device.js';
import { WebgpuGraphicsDevice } from '../../../../src/platform/graphics/webgpu/webgpu-graphics-device.js';

describe('WebgpuGraphicsDevice features', function () {

    let device;

    beforeEach(function () {
        device = new WebgpuGraphicsDevice({ width: 1, height: 1 });
    });

    afterEach(function () {
        device.destroy();
    });

    describe('atomic-vec2u-min-max', function () {

        it('requests the feature and sets the capability when the adapter supports it', function () {
            const requested = device._applyFeatures(new Set(['atomic-vec2u-min-max']));
            expect(requested).to.deep.equal(['atomic-vec2u-min-max']);
            expect(device.supportsAtomicVec2uMinMax).to.equal(true);

            device.initCapsDefines();
            expect(device.capsDefines.has('CAPS_ATOMIC_VEC2U_MIN_MAX')).to.equal(true);
        });

        it('does not request the feature or set the capability when the adapter lacks it', function () {
            const requested = device._applyFeatures(new Set());
            expect(requested).to.not.include('atomic-vec2u-min-max');
            expect(device.supportsAtomicVec2uMinMax).to.equal(false);

            device.initCapsDefines();
            expect(device.capsDefines.has('CAPS_ATOMIC_VEC2U_MIN_MAX')).to.equal(false);
        });

        it('is not supported by other devices', function () {
            const nullDevice = new NullGraphicsDevice({ id: 'mock' });
            expect(nullDevice.supportsAtomicVec2uMinMax).to.equal(false);
            nullDevice.destroy();
        });

    });

});
