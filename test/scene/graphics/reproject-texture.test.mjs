import { expect } from 'chai';
import sinon from 'sinon';

import { PIXELFORMAT_RGBA32F, TEXTUREPROJECTION_EQUIRECT } from '../../../src/platform/graphics/constants.js';
import { Texture } from '../../../src/platform/graphics/texture.js';
import { reprojectTexture } from '../../../src/scene/graphics/reproject-texture.js';
import { createApp } from '../../app.mjs';
import { jsdomSetup, jsdomTeardown } from '../../jsdom.mjs';

/**
 * @import { AppBase } from '../../../src/framework/app-base.js'
 */

describe('reprojectTexture', function () {
    /** @type {AppBase} */
    let app;

    beforeEach(function () {
        jsdomSetup();
        app = createApp();
    });

    afterEach(function () {
        app?.destroy();
        app = null;
        sinon.restore();
        jsdomTeardown();
    });

    // filters a texture, and returns the texture storing the samples, its data, and their count
    const filter = (options) => {
        const device = app.graphicsDevice;
        const source = new Texture(device, { width: 2048, height: 1024, projection: TEXTUREPROJECTION_EQUIRECT });
        const target = new Texture(device, { width: 32, height: 16, projection: TEXTUREPROJECTION_EQUIRECT, mipmaps: false });
        const writeLevels = sinon.spy(Texture.prototype, '_writeLevels');
        reprojectTexture(source, target, options);
        source.destroy();
        target.destroy();

        const texture = device.scope.resolve('samplesTex').value;
        const data = writeLevels.getCalls().find(call => call.thisValue === texture).args[0][0];
        writeLevels.restore();
        return {
            texture,
            data,
            count: device.scope.resolve('samplesCount').value
        };
    };

    it('stores one sample per texel, as unpacked floats', function () {
        const { texture, data, count } = filter({ numSamples: 1024, distribution: 'ggx', specularPower: 512 });
        expect(texture.format).to.equal(PIXELFORMAT_RGBA32F);
        expect(count).to.equal(1024);
        expect(texture.width * texture.height).to.equal(1024);

        let maxMipLevel = 0;
        for (let i = 0; i < count; i++) {
            const [x, y, z, mipLevel] = data.subarray(i * 4, i * 4 + 4);
            expect(Math.hypot(x, y, z)).to.be.closeTo(1, 1e-5);
            expect(z).to.be.above(0);
            maxMipLevel = Math.max(maxMipLevel, mipLevel);
        }

        // large sources need mip levels above 8
        expect(maxMipLevel).to.be.above(8);
    });

    it('does not count invalid GGX samples', function () {
        const { data, count } = filter({ numSamples: 1024, distribution: 'ggx', specularPower: 1 });
        expect(count).to.be.within(1, 1023);

        for (let i = 0; i < count; i++) {
            expect(data[i * 4 + 2]).to.be.above(0);
        }
    });

    it('uses all lambert and phong samples', function () {
        expect(filter({ numSamples: 2048, distribution: 'lambert' }).count).to.equal(2048);
        expect(filter({ numSamples: 100, distribution: 'phong', specularPower: 20 }).count).to.equal(100);
    });
});
