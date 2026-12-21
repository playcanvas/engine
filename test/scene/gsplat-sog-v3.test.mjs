import { expect } from 'chai';
import { restore, stub } from 'sinon';

import { Quat } from '../../src/core/math/quat.js';
import { Vec3 } from '../../src/core/math/vec3.js';
import { Vec4 } from '../../src/core/math/vec4.js';
import { PIXELFORMAT_R32U, PIXELFORMAT_RGBA32U, PIXELFORMAT_RGBA8, SHADERLANGUAGE_WGSL } from '../../src/platform/graphics/constants.js';
import { NullGraphicsDevice } from '../../src/platform/graphics/null/null-graphics-device.js';
import { blindAccessors, blindRangeParameters, blindTextureFormats, parseBlindFields } from '../../src/scene/gsplat/gsplat-sog-blind.js';
import { GSplatSogData } from '../../src/scene/gsplat/gsplat-sog-data.js';
import { GSplatSogResource } from '../../src/scene/gsplat/gsplat-sog-resource.js';
import { GSplatOctreeResource } from '../../src/scene/gsplat-unified/gsplat-octree.resource.js';
import { installGsplatChunks } from '../gsplat-chunks.mjs';

// A fake RGBA8 texture, with the pixels the iterator reads.
const tex = (rgba, width = rgba.length / 4) => ({ pixels: Uint8Array.from(rgba), width, height: 1 });

// The writer's mid-tread exp-map encode (splat-transform src/lib/utils/quat-expmap.ts).
const encodeExpMap = (w, x, y, z) => {
    const s = w < 0 ? -1 : 1;
    [w, x, y, z] = [w * s, x * s, y * s, z * s];
    const sv = Math.hypot(x, y, z);
    const k = sv > 1e-12 ? Math.atan2(sv, w) / sv / (Math.PI / 2) : 2 / Math.PI;
    return [x, y, z].map(v => Math.max(0, Math.min(255, Math.round(v * k * 127 + 128))));
};

const meta = (extra = {}) => ({
    version: 3,
    count: 1,
    means: { mins: [0, 0, 0], maxs: [1, 1, 1] },
    scales: { codebook: Array.from({ length: 256 }, (_, i) => i / 255) },
    sh0: { codebook: Array.from({ length: 256 }, (_, i) => i / 255 - 0.5) },
    opacity: { max: 1.6 },
    ...extra
});

// A device generating GLSL or WGSL, with the gsplat chunks the blind field template comes from.
const blindDevice = (wgsl) => {
    const device = new NullGraphicsDevice({ width: 1, height: 1 });
    if (wgsl) {
        device.shaderLanguage = SHADERLANGUAGE_WGSL;
    }
    installGsplatChunks(device);
    return device;
};

// Build one-gaussian v3 data with the given rotation bytes and sh0 alpha index.
const makeData = (rot, alphaIndex = 0, extraMeta = {}) => {
    const data = new GSplatSogData();
    data.meta = meta(extraMeta);
    data.numSplats = 1;
    data.means_l = tex([0, 0, 0, 255]);
    data.means_u = tex([0, 0, 0, 255]);
    data.scales = tex([0, 0, 0, 255]);
    data.quats = tex([...rot, 255]);
    data.sh0 = tex([128, 128, 128, alphaIndex]);
    return data;
};

// An iterator of the data, reading the pixels of its fake textures, as decompress provides them.
const createIter = (data, ...args) => {
    data._pixels = {};
    for (const name of ['means_l', 'means_u', 'quats', 'scales', 'sh0', 'sh_labels', 'sh_centroids']) {
        data._pixels[name] = data[name]?.pixels;
    }
    return data.createIter(...args);
};

describe('GSplatSogData v3', function () {
    it('recognizes the 4-band palette width', function () {
        expect(GSplatSogData.calcBands(1536)).to.equal(4);
        expect(GSplatSogData.calcBands(960)).to.equal(3);
    });

    it('decodes the identity rotation exactly', function () {
        const r = new Quat();
        createIter(makeData([128, 128, 128]), null, r).read(0);
        expect([r.x, r.y, r.z, r.w]).to.deep.equal([0, 0, 0, 1]);
    });

    it('decodes exp-map rotations within quantization error', function () {
        const cases = [
            new Quat().setFromEulerAngles(0, 0, 90),
            new Quat().setFromEulerAngles(30, -60, 10),
            new Quat().setFromEulerAngles(170, 5, -120),
            new Quat().setFromEulerAngles(-89, 45, 179)
        ];
        for (const q of cases) {
            const r = new Quat();
            createIter(makeData(encodeExpMap(q.w, q.x, q.y, q.z)), null, r).read(0);
            const dot = Math.abs(q.x * r.x + q.y * r.y + q.z * r.z + q.w * r.w);
            const degrees = 2 * Math.acos(Math.min(1, dot)) * 180 / Math.PI;
            expect(degrees).to.be.below(1.25);
            expect(Math.hypot(r.x, r.y, r.z, r.w)).to.be.closeTo(1, 1e-6);
        }
    });

    it('decodes the opacity byte as (b / 204)^2, exact at 0 and 1, up to 1.5625', function () {
        const c = new Vec4();
        const read = (b) => {
            createIter(makeData([128, 128, 128], b), null, null, null, c).read(0);
            return c.w;
        };
        expect(read(0)).to.equal(0);
        expect(read(102)).to.be.closeTo(0.25, 1e-12);
        expect(read(204)).to.equal(1);
        expect(read(255)).to.be.closeTo(1.5625, 1e-12);
        expect(read(230)).to.be.closeTo((230 / 204) ** 2, 1e-12);
    });

    it('decompresses opacity above 1 to the true opacity in opacity_linear', async function () {
        // two gaussians, alpha bytes 230 (A = (230 / 204)^2 > 1) and 102 (A = 0.25); the textures read back as stored
        const readable = rgba => ({ ...tex(rgba), device: { isNull: false }, read: () => Promise.resolve(Uint8Array.from(rgba)) });
        const data = new GSplatSogData();
        data.meta = { ...meta(), count: 2 };
        data.numSplats = 2;
        data.means_l = readable([0, 0, 0, 255, 0, 0, 0, 255]);
        data.means_u = readable([0, 0, 0, 255, 0, 0, 0, 255]);
        data.scales = readable([0, 0, 0, 255, 0, 0, 0, 255]);
        data.quats = readable([128, 128, 128, 255, 128, 128, 128, 255]);
        data.sh0 = readable([128, 128, 128, 230, 128, 128, 128, 102]);
        const result = await data.decompress();
        const linear = result.getProp('opacity_linear');
        expect(linear[0]).to.be.closeTo((230 / 204) ** 2, 1e-6);
        expect(linear[1]).to.be.closeTo(0.25, 1e-6);
        // the logit holds the opacity clamped to 1, for readers that ignore opacity_linear
        expect(result.getProp('opacity')[0]).to.equal(40);
        expect(1 / (1 + Math.exp(-result.getProp('opacity')[1]))).to.be.closeTo(0.25, 1e-6);
    });

    it('decompresses without opacity_linear when no opacity exceeds 1', async function () {
        const readable = rgba => ({ ...tex(rgba), device: { isNull: false }, read: () => Promise.resolve(Uint8Array.from(rgba)) });
        const data = new GSplatSogData();
        data.meta = meta({ opacity: undefined });
        data.numSplats = 1;
        data.means_l = readable([0, 0, 0, 255]);
        data.means_u = readable([0, 0, 0, 255]);
        data.scales = readable([0, 0, 0, 255]);
        data.quats = readable([128, 128, 128, 255]);
        data.sh0 = readable([128, 128, 128, 102]);
        const result = await data.decompress();
        expect(result.getProp('opacity_linear')).to.equal(undefined);
    });

    it('reads 24 coefficients per channel for 4 bands', function () {
        const data = makeData([128, 128, 128], 0, {
            shN: { count: 1, bands: 4, codebook: Array.from({ length: 256 }, (_, i) => i) }
        });
        data.shBands = 4;
        data.sh_labels = tex([0, 0, 0, 255]);
        // palette entry 0: coefficient k of channel j is index j * 24 + k
        const centroids = [];
        for (let k = 0; k < 24; k++) centroids.push(k, 24 + k, 48 + k, 255);
        data.sh_centroids = tex(centroids, 64 * 24);
        const sh = new Float32Array(72);
        createIter(data, null, null, null, null, sh).read(0);
        expect(Array.from(sh)).to.deep.equal(Array.from({ length: 72 }, (_, i) => i));
    });

    it('keeps v2 rotations on the smallest-three path', function () {
        const data = makeData([0, 0, 0]);
        data.meta.version = 2;
        // mode 0 (w omitted), components 0 -> identity
        data.quats = tex([128, 128, 128, 252]);
        const r = new Quat();
        createIter(data, new Vec3(), r).read(0);
        expect(r.w).to.be.closeTo(1, 1e-3);
    });

    it('exposes extras from meta.json and lod-meta.json', function () {
        const extras = { scene: 'a', ids: [1, 2] };
        const sog = Object.assign(Object.create(GSplatSogResource.prototype), { gsplatData: { meta: { version: 3, extras } } });
        expect(sog.extras).to.equal(extras);
        const lod = Object.assign(Object.create(GSplatOctreeResource.prototype), { data: { extras } });
        expect(lod.extras).to.equal(extras);
        const none = Object.assign(Object.create(GSplatSogResource.prototype), { gsplatData: { meta: { version: 2 } } });
        expect(none.extras).to.equal(undefined);
    });
});

describe('SOG v3 blind data', function () {
    let glslDevice, wgslDevice;

    before(function () {
        glslDevice = blindDevice(false);
        wgslDevice = blindDevice(true);
    });

    after(function () {
        glslDevice.destroy();
        wgslDevice.destroy();
    });

    const blindMeta = {
        blind: [
            { files: ['blind_0.webp'], fields: [{ name: 'weight', type: 'f16' }, { name: 'seg-id', type: 'u16' }] },
            { files: ['blind_1.webp'], fields: [{ name: 'depth', type: 'unorm8', range: [0.5, 2] }] },
            { files: ['blind_2.webp'], fields: [{ name: 'f', type: 'f32' }] }
        ]
    };

    it('packs fields in order with sanitized identifiers', function () {
        const fields = parseBlindFields(blindMeta);
        expect(fields.map(f => [f.texture, f.name, f.id, f.offset, f.bytes, f.min, f.max])).to.deep.equal([
            [0, 'weight', 'weight', 0, 2, 0, 1],
            [0, 'seg-id', 'seg_id', 2, 2, 0, 1],
            [1, 'depth', 'depth', 0, 1, 0.5, 2],
            [2, 'f', 'f', 0, 4, 0, 1]
        ]);
        expect(parseBlindFields({ blind: [{ files: ['a'], fields: [{ name: '_a', type: 'u8' }, { name: '-b-c-', type: 'u8' }] }] }).map(f => f.id)).to.deep.equal(['a', 'b_c']);
        expect(parseBlindFields({})).to.deep.equal([]);
    });

    it('reports invalid fields in debug builds', function () {
        const error = stub(console, 'error');
        parseBlindFields({
            blind: [{ files: ['a'], fields: [{ name: 'a', type: 'u9' }, { name: 'a', type: 'u32' }, { name: '_', type: 'u8' }] }]
        });
        const messages = error.args.map(args => args.join(' '));
        restore();
        expect(messages.some(m => m.includes('unknown type u9'))).to.equal(true);
        expect(messages.some(m => m.includes('does not fit'))).to.equal(true);
        expect(messages.some(m => m.includes('repeated shader identifier \'a\''))).to.equal(true);
        expect(messages.some(m => m.includes('repeated shader identifier \'\''))).to.equal(true);
    });

    it('generates accessors from the field template', function () {
        const fields = parseBlindFields(blindMeta);
        const glsl = blindAccessors(fields, glslDevice);
        expect(glsl).to.contain('#include "gsplatSogBlindVS"');
        expect(glsl).to.contain('float getBlind_weight() { uint bits = sogBlindBits(loadBlind0(), 0u, 2u); return sogBlindF16(bits); }');
        expect(glsl).to.contain('uint getBlind_seg_id() { uint bits = sogBlindBits(loadBlind0(), 2u, 2u); return bits; }');
        expect(glsl).to.contain('uniform vec2 blindRange_depth;');
        expect(glsl).to.contain('float getBlind_depth() { uint bits = sogBlindBits(loadBlind1(), 0u, 1u); return sogBlindUnorm(bits, 255.0, blindRange_depth); }');
        expect(glsl).to.contain('float getBlind_f() { uint bits = sogBlindBits(loadBlind2(), 0u, 4u); return sogBlindF32(bits); }');
        const wgsl = blindAccessors(fields, wgslDevice);
        expect(wgsl).to.contain('fn getBlind_seg_id() -> u32 { let bits = sogBlindBits(loadBlind0(), 2u, 2u); return bits; }');
        expect(wgsl).to.contain('uniform blindRange_depth: vec2f;');
        expect(wgsl).to.contain('fn getBlind_depth() -> f32 { let bits = sogBlindBits(loadBlind1(), 0u, 1u); return sogBlindUnorm(bits, 255.0, uniform.blindRange_depth); }');
        expect(blindAccessors([], glslDevice)).to.equal('');
    });

    it('passes unorm ranges as uniforms, so files that differ only in ranges share a shader', function () {
        expect(blindRangeParameters(parseBlindFields(blindMeta))).to.deep.equal([['blindRange_depth', [0.5, 2]]]);
        const other = { blind: blindMeta.blind.map(t => ({ ...t, fields: t.fields.map(f => (f.range ? { ...f, range: [-1, 7] } : f)) })) };
        expect(blindAccessors(parseBlindFields(other), glslDevice)).to.equal(blindAccessors(parseBlindFields(blindMeta), glslDevice));
    });
});

describe('SOG v3 integer blind data', function () {
    let glslDevice, wgslDevice;

    before(function () {
        glslDevice = blindDevice(false);
        wgslDevice = blindDevice(true);
    });

    after(function () {
        glslDevice.destroy();
        wgslDevice.destroy();
    });

    const intMeta = {
        blind: [
            { files: ['blind_0.webp'], fields: [{ name: 'id', type: 'u8' }] },
            {
                format: 'rgba32u',
                compression: 'zstd',
                files: ['motion.bin.zst'],
                fields: [
                    { name: 't0', type: 'unorm', bits: 16, channel: 'R', range: [0, 2] },
                    { name: 'ln-sigma', type: 'unorm', bits: 10, channel: 'R', range: [-4, 1] },
                    { name: 'bone_0', type: 'uint', bits: 11, channel: 'G' },
                    { name: 'bone_1', type: 'uint', bits: 11, channel: 'G' },
                    { name: 'velX', type: 'unorm', bits: 12, channel: 'A', range: [-3, 3] }
                ]
            },
            { format: 'r32u', compression: 'none', files: ['w.bin'], fields: [{ name: 'all', type: 'uint', bits: 32, channel: 'R' }] }
        ]
    };

    it('reports the texture formats', function () {
        expect(blindTextureFormats(intMeta)).to.deep.equal([PIXELFORMAT_RGBA8, PIXELFORMAT_RGBA32U, PIXELFORMAT_R32U]);
    });

    it('packs each channel from bit 0, in order', function () {
        const fields = parseBlindFields(intMeta);
        expect(fields.map(f => [f.texture, f.id, f.integer, f.channel, f.offset, f.bits])).to.deep.equal([
            [0, 'id', false, 0, 0, 0],
            [1, 't0', true, 0, 0, 16],
            [1, 'ln_sigma', true, 0, 16, 10],
            [1, 'bone_0', true, 1, 0, 11],
            [1, 'bone_1', true, 1, 11, 11],
            [1, 'velX', true, 3, 0, 12],
            [2, 'all', true, 0, 0, 32]
        ]);
    });

    it('generates integer accessors with range uniforms', function () {
        const fields = parseBlindFields(intMeta);
        const glsl = blindAccessors(fields, glslDevice);
        expect(glsl).to.contain('float getBlind_t0() { uint bits = sogBlindField32(loadBlind1().x, 0u, 16u); return sogBlindUnorm(bits, 65535.0, blindRange_t0); }');
        expect(glsl).to.contain('float getBlind_ln_sigma() { uint bits = sogBlindField32(loadBlind1().x, 16u, 10u); return sogBlindUnorm(bits, 1023.0, blindRange_ln_sigma); }');
        expect(glsl).to.contain('uint getBlind_bone_1() { uint bits = sogBlindField32(loadBlind1().y, 11u, 11u); return bits; }');
        expect(glsl).to.contain('float getBlind_velX() { uint bits = sogBlindField32(loadBlind1().w, 0u, 12u); return sogBlindUnorm(bits, 4095.0, blindRange_velX); }');
        expect(glsl).to.contain('uint getBlind_all() { uint bits = sogBlindField32(loadBlind2().x, 0u, 32u); return bits; }');
        expect(glsl).to.contain('uniform vec2 blindRange_velX;');
        const wgsl = blindAccessors(fields, wgslDevice);
        expect(wgsl).to.contain('fn getBlind_velX() -> f32 { let bits = sogBlindField32(loadBlind1().w, 0u, 12u); return sogBlindUnorm(bits, 4095.0, uniform.blindRange_velX); }');
        expect(wgsl).to.contain('fn getBlind_bone_0() -> u32 { let bits = sogBlindField32(loadBlind1().y, 0u, 11u); return bits; }');
        expect(blindRangeParameters(fields).map(p => p[0])).to.deep.equal(['blindRange_t0', 'blindRange_ln_sigma', 'blindRange_velX']);
    });

    it('reports invalid integer fields in debug builds', function () {
        const error = stub(console, 'error');
        parseBlindFields({
            blind: [{
                format: 'rg32u',
                files: ['a'],
                fields: [
                    { name: 'a', type: 'uint', bits: 20, channel: 'R' },
                    { name: 'b', type: 'uint', bits: 20, channel: 'R' },
                    { name: 'c', type: 'uint', bits: 4, channel: 'B' },
                    { name: 'd', type: 'float', bits: 4, channel: 'G' }
                ]
            }, { format: 'rgb32u', files: ['b'], fields: [] }]
        });
        const messages = error.args.map(args => args.join(' '));
        restore();
        expect(messages.some(m => m.includes('b does not fit in its channel'))).to.equal(true);
        expect(messages.some(m => m.includes('c names a channel'))).to.equal(true);
        expect(messages.some(m => m.includes('d has unknown type float'))).to.equal(true);
        expect(messages.some(m => m.includes('unknown format rgb32u'))).to.equal(true);
    });
});
