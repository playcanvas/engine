import { expect } from 'chai';

import { GSplatData } from '../../src/scene/gsplat/gsplat-data.js';
import { GSplatResource } from '../../src/scene/gsplat/gsplat-resource.js';
import { createGraphicsDevice } from '../device.mjs';

describe('GSplatResource SH packing', function () {
    let device;
    let resource;
    let packed;
    let scales;

    before(function () {
        const count = 5;
        const data = new GSplatData([{ name: 'vertex', count, properties: [] }]);
        for (const name of [
            'x', 'y', 'z', 'rot_1', 'rot_2', 'rot_3',
            'scale_0', 'scale_1', 'scale_2', 'f_dc_0', 'f_dc_1', 'f_dc_2', 'opacity'
        ]) {
            data.addProp(name, new Float32Array(count));
        }
        data.addProp('rot_0', new Float32Array(count).fill(1));

        // One SH band, stored in color-major order in the PLY data.
        for (let i = 0; i < 9; i++) {
            data.addProp(`f_rest_${i}`, new Float32Array(count));
        }
        data.getProp('f_rest_0').set([-0.6, -0.8, 0.6, 0, -0.4]);
        data.getProp('f_rest_3').set([0, 0.4, 0, 0, -0.8]);

        device = createGraphicsDevice({ width: 1, height: 1 });
        resource = new GSplatResource(device, data);
        const texture = resource.streams.getTexture('splatSH_1to3');
        packed = texture.lock().slice();
        texture.unlock();
        scales = new Float32Array(packed.buffer);
    });

    after(function () {
        resource?.destroy();
        device?.destroy();
    });

    it('preserves SH when the only nonzero coefficient is the first negative red coefficient', function () {
        expect(scales[0]).to.equal(Math.fround(0.6));
        expect(packed[1] >>> 21).to.equal(0);
    });

    it('normalizes smaller coefficients by the magnitude of the first negative coefficient', function () {
        expect(scales[4]).to.equal(Math.fround(0.8));
        expect(packed[5] >>> 21).to.equal(0);
        expect((packed[5] >>> 11) & 1023).to.equal(767);
    });

    it('preserves positive first coefficients', function () {
        expect(scales[8]).to.equal(Math.fround(0.6));
        expect(packed[9] >>> 21).to.equal(2047);
    });

    it('skips an all-zero SH splat', function () {
        expect(Array.from(packed.slice(12, 16))).to.deep.equal([0, 0, 0, 0]);
    });

    it('still uses a larger magnitude in a later coefficient', function () {
        expect(scales[16]).to.equal(Math.fround(0.8));
        expect(packed[17] >>> 21).to.equal(512);
        expect((packed[17] >>> 11) & 1023).to.equal(0);
    });
});
