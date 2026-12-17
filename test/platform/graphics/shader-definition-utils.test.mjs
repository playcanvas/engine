import { expect } from 'chai';

import { ShaderDefinitionUtils } from '../../../src/platform/graphics/shader-definition-utils.js';

describe('ShaderDefinitionUtils', function () {

    describe('#getWGSLEnables', function () {

        const stages = ['vertex', 'fragment', 'compute'];

        it('enables atomic_vec2u_min_max in every stage when the device supports it', function () {
            const device = { supportsAtomicVec2uMinMax: true };
            for (const stage of stages) {
                expect(ShaderDefinitionUtils.getWGSLEnables(device, stage)).to.contain('enable atomic_vec2u_min_max;\n');
            }
        });

        it('does not enable atomic_vec2u_min_max when the device does not support it', function () {
            const device = { supportsAtomicVec2uMinMax: false };
            for (const stage of stages) {
                expect(ShaderDefinitionUtils.getWGSLEnables(device, stage)).to.not.contain('atomic_vec2u_min_max');
            }
        });

    });

});
