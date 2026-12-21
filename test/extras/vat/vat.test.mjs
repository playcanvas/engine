import { expect } from 'chai';
import sinon from 'sinon';

import { Debug } from '../../../src/core/debug.js';
import { Quat } from '../../../src/core/math/quat.js';
import { Vec3 } from '../../../src/core/math/vec3.js';
import { vatInstanceAttributes, vatTextureSize, VAT_BLEND_DEFINE, VAT_VERSION } from '../../../src/extras/vat/constants.js';
import { readVatContainer, writeVatContainer } from '../../../src/extras/vat/vat-container.js';
import { setupVatMaterial } from '../../../src/extras/vat/vat-material.js';
import { VatRenderer } from '../../../src/extras/vat/vat-renderer.js';
import { VatResource } from '../../../src/extras/vat/vat-resource.js';
import {
    SEMANTIC_ATTR11, SEMANTIC_COLOR, SHADERLANGUAGE_GLSL, SHADERLANGUAGE_WGSL, TYPE_UINT8
} from '../../../src/platform/graphics/constants.js';
import { SHADERDEF_VCOLOR } from '../../../src/scene/constants.js';
import { StandardMaterial } from '../../../src/scene/materials/standard-material.js';
import { ShaderChunks } from '../../../src/scene/shader-lib/shader-chunks.js';
import { createApp } from '../../app.mjs';
import { jsdomSetup, jsdomTeardown } from '../../jsdom.mjs';

// the animations of the test container: 'Walk' of 4 frames over 1 second, and 'Hold' of a single
// frame - each animation stores one extra frame, a copy of its first
const ANIMATIONS = [
    { name: 'Walk', frameStart: 0, frameCount: 4, duration: 1 },
    { name: 'Hold', frameStart: 5, frameCount: 1, duration: 0.1 }
];
const FRAME_COUNT = 7;

/**
 * Builds a small VAT container of a single triangle.
 *
 * @returns {ArrayBuffer} The container.
 */
const createContainer = () => {
    const vertexCount = 3;
    const { width, height } = vatTextureSize(vertexCount, FRAME_COUNT);
    const vat = new Uint16Array(width * height * 4);
    for (let i = 0; i < vat.length; i++) {
        vat[i] = (i * 997) & 0xffff;
    }
    const indices = new Uint16Array([0, 1, 2, 0]);
    const uvs = new Float32Array([0, 0, 1, 0, 0, 1]);

    const parts = [vat, indices, uvs].map(array => new Uint8Array(array.buffer));
    let byteLength = 0;
    const offsets = parts.map((part) => {
        const offset = byteLength;
        byteLength += (part.byteLength + 3) & ~3;
        return offset;
    });
    const bin = new Uint8Array(byteLength);
    parts.forEach((part, i) => bin.set(part, offsets[i]));

    return writeVatContainer({
        version: VAT_VERSION,
        fps: 4,
        vertexCount,
        frameCount: FRAME_COUNT,
        texture: { width, height, format: 'rgba16u', layout: 'quant16' },
        bounds: { min: [-0.5, 0, -0.5], max: [0.5, 1, 0.5] },
        animations: ANIMATIONS,
        binary: { byteLength },
        vat: { byteOffset: offsets[0], byteLength: vat.byteLength },
        indices: { byteOffset: offsets[1], byteLength: 6, type: 'uint16', count: 3 },
        uvs: { byteOffset: offsets[2], byteLength: uvs.byteLength }
    }, bin);
};

describe('VAT', function () {

    describe('container', function () {

        it('reads back what was written', function () {
            const data = readVatContainer(createContainer());
            expect(data.vertexCount).to.equal(3);
            expect(data.frameCount).to.equal(FRAME_COUNT);
            expect(data.width).to.equal(32);
            expect(data.height).to.equal(1);
            expect(data.animations).to.deep.equal(ANIMATIONS);
            expect(data.bounds.getMax().y).to.equal(1);
            expect(Array.from(data.indices)).to.deep.equal([0, 1, 2]);
            expect(data.vat[5]).to.equal((5 * 997) & 0xffff);
            expect(data.albedo).to.equal(null);
        });

        it('rejects data that is not a VAT container', function () {
            expect(() => readVatContainer(new ArrayBuffer(64))).to.throw('magic number');
        });
    });

    describe('with an application', function () {

        let app;
        let resource;

        beforeEach(async function () {
            jsdomSetup();
            app = createApp();
            resource = await VatResource.fromArrayBuffer(app.graphicsDevice, createContainer());
        });

        afterEach(function () {
            resource.destroy();
            app.destroy();
            jsdomTeardown();
        });

        /**
         * Creates a renderer with a new StandardMaterial.
         *
         * @param {object} [options] - Further renderer options.
         * @returns {VatRenderer} The renderer.
         */
        const createRenderer = (options = {}) => {
            return new VatRenderer(app, resource, { material: new StandardMaterial(), ...options });
        };

        /**
         * Returns the per instance floats of a character.
         *
         * @param {VatRenderer} renderer - The renderer.
         * @param {number} index - The index of the character.
         * @returns {Float32Array} The floats.
         */
        const instanceFloats = (renderer, index) => {
            const stride = renderer._format.size / 4;
            return renderer._instanceFloats.subarray(index * stride, (index + 1) * stride);
        };

        describe('VatResource', function () {

            it('describes the animations and owns the GPU resources', function () {
                expect(resource.animations.map(animation => animation.name)).to.deep.equal(['Walk', 'Hold']);
                expect(resource.getAnimationIndex('Hold')).to.equal(1);
                expect(resource.getAnimationIndex('Run')).to.equal(-1);
                expect(resource.vatTexture.width).to.equal(32);
                expect(resource.albedoTexture).to.equal(null);
                expect(resource.mesh.vertexBuffer.numVertices).to.equal(3);
            });

            it('keeps its mesh alive when a renderer using it is destroyed', function () {
                const renderer = createRenderer();
                renderer.destroy();
                expect(resource.mesh.refCount).to.equal(1);
                expect(resource.mesh.vertexBuffer).to.not.equal(null);
            });
        });

        describe('setupVatMaterial', function () {

            it('registers the VAT chunks and overrides the transform of the material', function () {
                const material = new StandardMaterial();
                setupVatMaterial(material, resource, { blending: true });

                for (const language of [SHADERLANGUAGE_GLSL, SHADERLANGUAGE_WGSL]) {
                    expect(ShaderChunks.get(app.graphicsDevice, language).has('vatCoreVS')).to.equal(true);
                    expect(material.getShaderChunks(language).get('transformCoreVS')).to.contain('vatTransformCoreVS');
                }
                expect(material.defines.has(VAT_BLEND_DEFINE)).to.equal(true);
                expect(material.userAttributes.get(vatInstanceAttributes.vatFrame)).to.equal('vatFrame');
                expect(material.getParameter('vatFrameCount').data).to.equal(FRAME_COUNT);
                expect(material.getParameter('vatTextureShift').data).to.equal(5);
            });
        });

        describe('VatRenderer', function () {

            it('creates an entity rendering all characters in one mesh instance', function () {
                const renderer = createRenderer({ capacity: 10 });
                app.root.addChild(renderer.entity);
                renderer.count = 3;
                renderer.update(0);

                expect(renderer.entity.render.meshInstances).to.deep.equal([renderer.meshInstance]);
                expect(renderer.meshInstance.instancingCount).to.equal(3);
                expect(renderer.capacity).to.equal(256);
                renderer.destroy();
            });

            it('grows its capacity in steps and keeps the characters', function () {
                const renderer = createRenderer();
                renderer.count = 2;
                renderer.setPosition(1, new Vec3(1, 2, 3));
                renderer.count = 300;
                expect(renderer.capacity).to.equal(512);
                expect(Array.from(renderer.positions.subarray(3, 6))).to.deep.equal([1, 2, 3]);
                expect(renderer.scales[299]).to.equal(1);
                renderer.destroy();
            });

            it('writes the transform and the frame of each character', function () {
                const renderer = createRenderer();
                renderer.count = 1;
                renderer.setTransform(0, new Vec3(1, 2, 3), new Quat(), 2);
                renderer.setAnimation(0, 'Walk');
                renderer.update(0.5);

                const floats = instanceFloats(renderer, 0);
                expect(Array.from(floats.subarray(0, 12))).to.deep.equal([2, 0, 0, 1, 0, 2, 0, 2, 0, 0, 2, 3]);
                expect(floats[12]).to.be.closeTo(2, 1e-5);
                renderer.destroy();
            });

            it('wraps looping animations and holds the end of the others', function () {
                const renderer = createRenderer();
                renderer.count = 2;
                renderer.setAnimation(0, 'Walk', 1, true);
                renderer.setAnimation(1, 'Walk', 1, false);
                renderer.update(1.25);

                expect(renderer.getTime(0)).to.be.closeTo(0.25, 1e-5);
                expect(renderer.isFinished(0)).to.equal(false);
                expect(renderer.getTime(1)).to.equal(1);
                expect(renderer.isFinished(1)).to.equal(true);

                // stays short of the duplicated first frame stored after the last one
                expect(instanceFloats(renderer, 1)[12]).to.be.below(4);
                renderer.destroy();
            });

            it('round trips the playback state through its getters', function () {
                const renderer = createRenderer();
                renderer.count = 1;
                renderer.setAnimation(0, 1, 0.5, false, 0.25);
                expect(renderer.getAnimation(0)).to.equal(1);
                expect(renderer.getSpeed(0)).to.equal(0.5);
                expect(renderer.getLoop(0)).to.equal(false);
                expect(renderer.getTime(0)).to.equal(0.25);
                renderer.destroy();
            });

            it('removes a character by moving the last one into its place', function () {
                const renderer = createRenderer({
                    instanceFields: [{ name: 'tint', semantic: SEMANTIC_COLOR, components: 4, type: TYPE_UINT8, normalize: true }]
                });
                renderer.count = 3;
                renderer.setPosition(2, new Vec3(7, 8, 9));
                renderer.setAnimation(2, 'Hold', 2);
                renderer.getInstanceArray('tint').set([10, 20, 30, 40], 8);

                expect(renderer.removeAt(0)).to.equal(2);
                expect(renderer.count).to.equal(2);
                expect(Array.from(renderer.positions.subarray(0, 3))).to.deep.equal([7, 8, 9]);
                expect(renderer.getAnimation(0)).to.equal(1);
                expect(renderer.getSpeed(0)).to.equal(2);
                expect(Array.from(renderer.getInstanceArray('tint').subarray(0, 4))).to.deep.equal([10, 20, 30, 40]);

                expect(renderer.removeAt(1)).to.equal(-1);
                expect(renderer.count).to.equal(1);
                renderer.destroy();
            });

            it('copies custom instance fields into the per instance data', function () {
                const renderer = createRenderer({
                    instanceFields: [{ name: 'tint', semantic: SEMANTIC_COLOR, components: 4, type: TYPE_UINT8, normalize: true }]
                });
                renderer.count = 2;
                const tint = renderer.getInstanceArray('tint');
                expect(tint).to.be.an.instanceof(Uint8Array);
                tint.set([1, 2, 3, 4, 5, 6, 7, 8]);
                renderer.markInstanceDataDirty();
                renderer.update(0);

                // 13 floats of transform and frame, then the four bytes of the color
                const stride = renderer._format.size;
                expect(stride).to.equal(56);
                expect(Array.from(renderer._instanceBytes.subarray(52, 56))).to.deep.equal([1, 2, 3, 4]);
                expect(Array.from(renderer._instanceBytes.subarray(stride + 52, stride + 56))).to.deep.equal([5, 6, 7, 8]);

                // per instance colors enable the vertex colors of the material
                expect(renderer.meshInstance._shaderDefs & SHADERDEF_VCOLOR).to.not.equal(0);
                expect(renderer.getInstanceArray('missing')).to.equal(null);
                renderer.destroy();
            });

            it('copies custom instance fields after the capacity grows', function () {
                const renderer = createRenderer({
                    instanceFields: [{ name: 'weight', semantic: SEMANTIC_COLOR, components: 1 }]
                });
                renderer.count = 300;
                renderer.getInstanceArray('weight')[299] = 0.5;
                renderer.markInstanceDataDirty();
                renderer.update(0);

                const stride = renderer._format.size;
                const floats = new Float32Array(renderer._instanceBytes.buffer, 299 * stride + 52, 1);
                expect(floats[0]).to.equal(0.5);
                renderer.destroy();
            });

            it('culls the crowd against bounds covering all characters', function () {
                const renderer = createRenderer();
                app.root.addChild(renderer.entity);
                renderer.count = 2;
                renderer.setTransform(0, new Vec3(-10, 0, 0), new Quat(), 1);
                renderer.setTransform(1, new Vec3(10, 0, 5), new Quat(), -2);
                renderer.update(0);

                expect(renderer.meshInstance.cull).to.equal(true);
                const aabb = renderer.meshInstance.aabb;
                expect(aabb.getMin().x).to.be.below(-10);
                expect(aabb.getMax().x).to.be.above(10);
                expect(aabb.getMax().z).to.be.above(5);
                renderer.destroy();
            });

            it('exposes the semantics of the per instance data', function () {
                expect(VatRenderer.instanceAttributes.vatRow0).to.equal(SEMANTIC_ATTR11);
                expect(Object.isFrozen(VatRenderer.instanceAttributes)).to.equal(true);
            });

            describe('blending', function () {

                it('cross fades from one animation to another', function () {
                    const renderer = createRenderer({ blending: true });
                    renderer.count = 1;
                    renderer.setAnimation(0, 'Walk');
                    renderer.update(0.25);

                    renderer.crossFade(0, 'Hold', 0.5, 1, true);
                    expect(renderer.getAnimation(0)).to.equal(1);
                    expect(renderer.getFadeWeight(0)).to.equal(0);

                    renderer.update(0.25);
                    expect(renderer.getFadeWeight(0)).to.be.closeTo(0.5, 1e-5);
                    const floats = instanceFloats(renderer, 0);
                    expect(floats[12]).to.be.closeTo(2, 1e-4);              // Walk, half way
                    expect(floats[13]).to.be.within(5, 6);                  // Hold
                    expect(floats[14]).to.be.closeTo(0.5, 1e-5);            // the weight

                    renderer.update(0.3);
                    expect(renderer.getFadeWeight(0)).to.equal(0);
                    expect(renderer.getAnimation(0)).to.equal(1);
                    expect(floats[12]).to.be.within(5, 6);
                    expect(floats[14]).to.equal(0);
                    renderer.destroy();
                });

                it('cancels a fade when an animation is set', function () {
                    const renderer = createRenderer({ blending: true });
                    renderer.count = 1;
                    renderer.crossFade(0, 'Hold', 1);
                    renderer.update(0.1);
                    renderer.setAnimation(0, 'Walk');
                    expect(renderer.getFadeWeight(0)).to.equal(0);
                    expect(renderer.getAnimation(0)).to.equal(0);
                    renderer.destroy();
                });

                it('switches immediately without blending, and warns in debug builds', function () {
                    const warnOnce = sinon.stub(Debug, 'warnOnce');
                    const renderer = createRenderer();
                    renderer.count = 1;
                    renderer.crossFade(0, 'Hold', 1);
                    expect(renderer.getAnimation(0)).to.equal(1);
                    expect(renderer.getFadeWeight(0)).to.equal(0);
                    expect(warnOnce.calledWithMatch('blending')).to.equal(true);
                    warnOnce.restore();
                    renderer.destroy();
                });

                it('sizes the frame of the per instance data by the blending option', function () {
                    const plain = createRenderer();
                    const blended = createRenderer({ blending: true });
                    expect(plain._format.size).to.equal(13 * 4);
                    expect(blended._format.size).to.equal(16 * 4);
                    plain.destroy();
                    blended.destroy();
                });
            });
        });
    });
});
