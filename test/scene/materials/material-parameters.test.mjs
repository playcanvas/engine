import { expect } from 'chai';
import { restore, stub } from 'sinon';

import { Debug } from '../../../src/core/debug.js';
import {
    BINDGROUP_MATERIAL, TEXTUREDIMENSION_CUBE, UNIFORMTYPE_FLOAT, UNIFORMTYPE_INT, UNIFORMTYPE_IVEC2,
    UNIFORMTYPE_IVEC3, UNIFORMTYPE_IVEC4, UNIFORMTYPE_MAT3, UNIFORMTYPE_MAT4, UNIFORMTYPE_TEXTURE2D,
    UNIFORMTYPE_TEXTURECUBE, UNIFORMTYPE_UINT, UNIFORMTYPE_UVEC2, UNIFORMTYPE_UVEC3, UNIFORMTYPE_UVEC4,
    UNIFORMTYPE_VEC2, UNIFORMTYPE_VEC3, UNIFORMTYPE_VEC4, UNUSED_UNIFORM_NAME, uniformTypeToName
} from '../../../src/platform/graphics/constants.js';
import { ShaderProcessorOptions } from '../../../src/platform/graphics/shader-processor-options.js';
import { Texture } from '../../../src/platform/graphics/texture.js';
import { LitMaterial } from '../../../src/scene/materials/lit-material.js';
import { ShaderMaterial } from '../../../src/scene/materials/shader-material.js';
import { StandardMaterial } from '../../../src/scene/materials/standard-material.js';
import { MeshInstance } from '../../../src/scene/mesh-instance.js';
import { Mesh } from '../../../src/scene/mesh.js';
import { createApp } from '../../app.mjs';
import { jsdomSetup, jsdomTeardown } from '../../jsdom.mjs';

describe('Material typed parameters', function () {

    let app;
    let device;

    const prepare = material => material.prepareForRender(device, app.scene);

    // the floats of a uniform in a buffer
    const stored = (uniformBuffer, name, length, storage = 'storageFloat32') => {
        const { offset } = uniformBuffer.format.get(name);
        return Array.from(uniformBuffer[storage].subarray(offset, offset + length));
    };

    const slots = material => material.uniformBufferBindGroup.format.textureFormats.map(format => format.name);

    const createTexture = (options) => {
        const texture = new Texture(device, { width: 4, height: 4, ...options });
        texture.impl ??= {};
        return texture;
    };

    // records the values a material applies to the scope
    const scopeValue = name => device.scope.resolve(name).value;

    beforeEach(function () {
        jsdomSetup();
        app = createApp();
        device = app.graphicsDevice;
    });

    afterEach(function () {
        restore();
        app.destroy();
        jsdomTeardown();
    });

    describe('uniforms', function () {

        it('uses no buffer without a type, and applies the value through the scope', function () {
            const material = new ShaderMaterial();
            material.setParameter('uColor', [1, 2, 3]);
            prepare(material);
            expect(material.uniformBuffer).to.equal(null);
            expect(material.uniformBufferBindGroup).to.equal(null);

            material.setParameters(device);
            expect(scopeValue('uColor')).to.deep.equal([1, 2, 3]);
        });

        it('stores values with a type in the buffer, and not on the scope', function () {
            const material = new ShaderMaterial();
            material.setParameter('uColor', [1, 2, 3], UNIFORMTYPE_VEC3);
            material.setParameter('uScale', 0.5, UNIFORMTYPE_FLOAT);
            material.setParameter('uSize', [4, -5], UNIFORMTYPE_IVEC2);
            material.setParameter('uCount', 7, UNIFORMTYPE_INT);
            prepare(material);

            const { uniformBuffer } = material;
            expect(stored(uniformBuffer, 'uColor', 3)).to.deep.equal([1, 2, 3]);
            expect(stored(uniformBuffer, 'uScale', 1)).to.deep.equal([0.5]);
            expect(stored(uniformBuffer, 'uSize', 2, 'storageInt32')).to.deep.equal([4, -5]);
            expect(stored(uniformBuffer, 'uCount', 1, 'storageInt32')).to.deep.equal([7]);

            material.setParameters(device);
            expect(scopeValue('uColor')).to.not.exist;
        });

        it('stores arrays and matrices with the padding of the buffer', function () {
            const material = new ShaderMaterial();
            material.setParameter('uWeights[0]', [1, 2, 3], UNIFORMTYPE_FLOAT);
            material.setParameter('uColors[0]', new Float32Array([1, 2, 3, 4, 5, 6]), UNIFORMTYPE_VEC3);
            material.setParameter('uMatrix', [1, 2, 3, 4, 5, 6, 7, 8, 9], UNIFORMTYPE_MAT3);
            prepare(material);

            const { uniformBuffer } = material;
            expect(uniformBuffer.format.get('uWeights').count).to.equal(3);
            expect(stored(uniformBuffer, 'uWeights', 9).filter((_, i) => i % 4 === 0)).to.deep.equal([1, 2, 3]);
            expect(uniformBuffer.format.get('uColors[0]').count).to.equal(2);
            expect(stored(uniformBuffer, 'uColors', 7).filter((_, i) => i % 4 !== 3)).to.deep.equal([1, 2, 3, 4, 5, 6]);
            expect(stored(uniformBuffer, 'uMatrix', 11).filter((_, i) => i % 4 !== 3)).to.deep.equal([1, 2, 3, 4, 5, 6, 7, 8, 9]);
        });

        // the type, the number of components in a row, the number of rows, and the storage
        [
            [UNIFORMTYPE_FLOAT, 1, 1, 'storageFloat32'],
            [UNIFORMTYPE_VEC2, 2, 1, 'storageFloat32'],
            [UNIFORMTYPE_VEC3, 3, 1, 'storageFloat32'],
            [UNIFORMTYPE_VEC4, 4, 1, 'storageFloat32'],
            [UNIFORMTYPE_INT, 1, 1, 'storageInt32'],
            [UNIFORMTYPE_IVEC2, 2, 1, 'storageInt32'],
            [UNIFORMTYPE_IVEC3, 3, 1, 'storageInt32'],
            [UNIFORMTYPE_IVEC4, 4, 1, 'storageInt32'],
            [UNIFORMTYPE_UINT, 1, 1, 'storageUint32'],
            [UNIFORMTYPE_UVEC2, 2, 1, 'storageUint32'],
            [UNIFORMTYPE_UVEC3, 3, 1, 'storageUint32'],
            [UNIFORMTYPE_UVEC4, 4, 1, 'storageUint32'],
            [UNIFORMTYPE_MAT3, 3, 3, 'storageFloat32'],
            [UNIFORMTYPE_MAT4, 4, 4, 'storageFloat32']
        ].forEach(([type, rowSize, rows, storage]) => {

            it(`stores a ${uniformTypeToName[type]} and an array of them`, function () {
                const error = stub(Debug, 'error');
                const size = rowSize * rows;

                [0, 3].forEach((count) => {
                    const values = Array.from({ length: size * (count || 1) }, (_, i) => i + 1);
                    const material = new ShaderMaterial();
                    material.setParameter(count ? 'uValue[0]' : 'uValue', values.length > 1 ? values : values[0], type);
                    prepare(material);

                    // rows of matrices and elements of arrays start at a multiple of 4
                    const read = stored(material.uniformBuffer, 'uValue', rows * (count || 1) * 4, storage);
                    expect(read.filter((_, i) => i % 4 < rowSize).slice(0, values.length)).to.deep.equal(values);
                });
                expect(error.callCount).to.equal(0);
            });
        });

        it('remembers the type, and applies a change without a call of update', function () {
            const material = new ShaderMaterial();
            material.setParameter('uColor', [1, 2, 3], UNIFORMTYPE_VEC3);
            prepare(material);
            const { uniformBuffer } = material;

            material.setParameter('uColor', [4, 5, 6]);
            expect(material.getParameter('uColor').type).to.equal(UNIFORMTYPE_VEC3);
            prepare(material);
            expect(material.uniformBuffer).to.equal(uniformBuffer);
            expect(stored(uniformBuffer, 'uColor', 3)).to.deep.equal([4, 5, 6]);
        });

        it('uploads only when a value changed', function () {
            const material = new ShaderMaterial();
            material.setParameter('uColor', [1, 2, 3], UNIFORMTYPE_VEC3);
            prepare(material);
            const upload = stub(material.uniformBuffer, 'upload');

            prepare(material);
            material.setParameter('uColor', [1, 2, 3]);
            prepare(material);
            expect(upload.callCount).to.equal(0);

            material.setParameter('uColor', [1, 2, 4]);
            prepare(material);
            prepare(material);
            expect(upload.callCount).to.equal(1);
        });

        it('copies the value', function () {
            const material = new ShaderMaterial();
            const color = [1, 2, 3];
            material.setParameter('uColor', color, UNIFORMTYPE_VEC3);
            color[0] = 9;
            prepare(material);
            expect(stored(material.uniformBuffer, 'uColor', 3)).to.deep.equal([1, 2, 3]);
        });

        it('shares the layout between materials, whatever the order the parameters were set in', function () {
            const a = new ShaderMaterial();
            a.setParameter('uColor', [1, 2, 3], UNIFORMTYPE_VEC3);
            a.setParameter('uScale', 1, UNIFORMTYPE_FLOAT);
            const b = new ShaderMaterial();
            b.setParameter('uScale', 2, UNIFORMTYPE_FLOAT);
            b.setParameter('uColor', [4, 5, 6], UNIFORMTYPE_VEC3);
            prepare(a);
            prepare(b);
            expect(b.uniformBuffer.format).to.equal(a.uniformBuffer.format);
        });

        it('ignores an unset value', function () {
            stub(Debug, 'warnOnce');
            const material = new ShaderMaterial();
            material.setParameter('uColor', null, UNIFORMTYPE_VEC3);
            expect(material.getParameter('uColor')).to.not.exist;
            material.setParameter('uColor', [1, 2, 3], UNIFORMTYPE_VEC3);
            material.setParameter('uColor', undefined);
            prepare(material);
            expect(stored(material.uniformBuffer, 'uColor', 3)).to.deep.equal([1, 2, 3]);
        });
    });

    describe('changes of the layout', function () {

        it('moves the values to a new buffer and drops the shaders when a type is added', function () {
            const material = new ShaderMaterial();
            material.setParameter('uColor', [1, 2, 3], UNIFORMTYPE_VEC3);
            prepare(material);
            material.variants.set(1, {});

            // the value alone keeps them
            material.setParameter('uColor', [4, 5, 6]);
            material.setParameter('uOther', 1);
            expect(material.variants.size).to.equal(1);

            const { layoutVersion } = material;
            material.setParameter('uScale', 2, UNIFORMTYPE_FLOAT);
            expect(material.variants.size).to.equal(0);
            prepare(material);
            expect(material.layoutVersion).to.equal(layoutVersion + 1);
            expect(stored(material.uniformBuffer, 'uColor', 3)).to.deep.equal([4, 5, 6]);
            expect(stored(material.uniformBuffer, 'uScale', 1)).to.deep.equal([2]);
        });

        it('replaces the uniform when its type or array size changes', function () {
            const material = new ShaderMaterial();
            material.setParameter('uColor', [1, 2, 3], UNIFORMTYPE_VEC3);
            material.setParameter('uWeights[0]', [1, 2], UNIFORMTYPE_FLOAT);
            prepare(material);

            material.setParameter('uColor', [1, 2, 3, 4], UNIFORMTYPE_VEC4);
            material.setParameter('uWeights[0]', [1, 2, 3]);
            prepare(material);
            expect(stored(material.uniformBuffer, 'uColor', 4)).to.deep.equal([1, 2, 3, 4]);
            expect(material.uniformBuffer.format.get('uWeights').count).to.equal(3);
        });

        it('turns a parameter set without a type into one with it', function () {
            const material = new ShaderMaterial();
            material.setParameter('uScale', 1);
            prepare(material);
            material.setParameter('uScale', 2, UNIFORMTYPE_FLOAT);
            prepare(material);
            expect(stored(material.uniformBuffer, 'uScale', 1)).to.deep.equal([2]);
        });

        it('removes a deleted parameter, and the buffer with the last one', function () {
            const material = new ShaderMaterial();
            material.setParameter('uColor', [1, 2, 3], UNIFORMTYPE_VEC3);
            material.setParameter('uScale', 1, UNIFORMTYPE_FLOAT);
            prepare(material);

            material.deleteParameter('uScale');
            prepare(material);
            expect(material.uniformBuffer.format.get('uScale')).to.not.exist;
            expect(stored(material.uniformBuffer, 'uColor', 3)).to.deep.equal([1, 2, 3]);

            const { layoutVersion } = material;
            material.deleteParameter('uColor');
            prepare(material);
            expect(material.uniformBuffer).to.equal(null);
            expect(material.uniformBufferBindGroup).to.equal(null);
            expect(material.layoutVersion).to.equal(layoutVersion + 1);

            // the type went with it
            material.setParameter('uColor', [1, 2, 3]);
            expect(material.getParameter('uColor').type).to.equal(undefined);
        });

        it('writes a parameter deleted and set again before the next render', function () {
            const material = new ShaderMaterial();
            material.setParameter('uColor', [1, 2, 3], UNIFORMTYPE_VEC3);
            prepare(material);
            material.deleteParameter('uColor');
            material.setParameter('uColor', [4, 5, 6], UNIFORMTYPE_VEC3);
            prepare(material);
            expect(stored(material.uniformBuffer, 'uColor', 3)).to.deep.equal([4, 5, 6]);
        });

        it('removes them all with clearParameters', function () {
            const material = new ShaderMaterial();
            material.setParameter('uColor', [1, 2, 3], UNIFORMTYPE_VEC3);
            prepare(material);
            material.clearParameters();
            prepare(material);
            expect(material.uniformBuffer).to.equal(null);
        });
    });

    describe('textures', function () {

        it('gives a texture a slot in the bind group on a device with bind groups', function () {
            device.usesMeshBindGroups = true;
            const material = new ShaderMaterial();
            const map = createTexture();
            const sky = createTexture({ cubemap: true });
            material.setParameter('uSky', sky, UNIFORMTYPE_TEXTURECUBE);
            material.setParameter('uMap', map, UNIFORMTYPE_TEXTURE2D);
            prepare(material);

            expect(slots(material)).to.deep.equal(['uMap', 'uSky']);
            const { format, textures } = material.uniformBufferBindGroup;
            expect(textures).to.deep.equal([map, sky]);
            expect(format.getTexture('uSky').textureDimension).to.equal(TEXTUREDIMENSION_CUBE);
            expect(format.getTexture('uSky').samplerName).to.equal('uSkySampler');

            // a buffer cannot be empty
            expect(material.uniformBuffer.format.get(UNUSED_UNIFORM_NAME)).to.exist;

            material.setParameters(device);
            expect(scopeValue('uMap')).to.not.exist;
        });

        it('replaces a texture without changing the layout', function () {
            device.usesMeshBindGroups = true;
            const material = new ShaderMaterial();
            material.setParameter('uMap', createTexture(), UNIFORMTYPE_TEXTURE2D);
            prepare(material);
            const bindGroup = material.uniformBufferBindGroup;

            const map = createTexture();
            material.setParameter('uMap', map);
            prepare(material);
            expect(material.uniformBufferBindGroup).to.equal(bindGroup);
            expect(bindGroup.textures[0]).to.equal(map);
        });

        it('stays on the scope on a device without bind groups', function () {
            device.usesMeshBindGroups = false;
            const material = new ShaderMaterial();
            const map = createTexture();
            material.setParameter('uMap', map, UNIFORMTYPE_TEXTURE2D);
            prepare(material);
            expect(material.uniformBuffer).to.equal(null);
            material.setParameters(device);
            expect(scopeValue('uMap')).to.equal(map);
        });
    });

    describe('copy', function () {

        it('copies the types and the values', function () {
            const material = new ShaderMaterial();
            material.setParameter('uColor', [1, 2, 3], UNIFORMTYPE_VEC3);
            material.setParameter('uOther', 5);
            const clone = material.clone();
            clone.setParameter('uColor', [4, 5, 6]);
            prepare(material);
            prepare(clone);

            expect(stored(material.uniformBuffer, 'uColor', 3)).to.deep.equal([1, 2, 3]);
            expect(stored(clone.uniformBuffer, 'uColor', 3)).to.deep.equal([4, 5, 6]);
            expect(clone.getParameter('uOther').data).to.equal(5);
        });
    });

    describe('mesh instances', function () {

        it('override a uniform through a copy of the buffer', function () {
            const material = new ShaderMaterial();
            material.setParameter('uColor', [1, 2, 3], UNIFORMTYPE_VEC3);
            material.setParameter('uScale', 2, UNIFORMTYPE_FLOAT);
            const meshInstance = new MeshInstance(new Mesh(device), material);
            meshInstance.setParameter('uColor', [7, 8, 9]);
            prepare(material);
            meshInstance.getMaterialBindGroup(device);

            const copy = meshInstance._materialUniformBuffer;
            expect(stored(copy, 'uColor', 3)).to.deep.equal([7, 8, 9]);
            expect(stored(copy, 'uScale', 1)).to.deep.equal([2]);
            expect(meshInstance._scopeParameters).to.have.lengthOf(0);

            // the copy follows the material
            material.setParameter('uScale', 3);
            prepare(material);
            meshInstance.getMaterialBindGroup(device);
            expect(stored(copy, 'uScale', 1)).to.deep.equal([3]);
        });

        it('move an override between the scope and the buffer when the material changes its type', function () {
            const material = new ShaderMaterial();
            material.setParameter('uColor', [1, 2, 3]);
            const meshInstance = new MeshInstance(new Mesh(device), material);
            meshInstance.setParameter('uColor', [7, 8, 9]);
            prepare(material);
            expect(meshInstance.getMaterialBindGroup(device)).to.equal(null);
            expect(meshInstance._scopeParameters).to.have.lengthOf(1);

            material.setParameter('uColor', [1, 2, 3], UNIFORMTYPE_VEC3);
            prepare(material);
            expect(meshInstance.getMaterialBindGroup(device)).to.exist;
            expect(meshInstance._scopeParameters).to.have.lengthOf(0);

            material.deleteParameter('uColor');
            prepare(material);
            expect(meshInstance.getMaterialBindGroup(device)).to.equal(null);
            expect(meshInstance._scopeParameters).to.have.lengthOf(1);
        });
    });

    describe('StandardMaterial and LitMaterial', function () {

        it('adds the parameters to the layout of the properties', function () {
            const material = new StandardMaterial();
            material.setParameter('uColor', [1, 2, 3], UNIFORMTYPE_VEC3);
            material.update();
            prepare(material);
            expect(stored(material.uniformBuffer, 'uColor', 3)).to.deep.equal([1, 2, 3]);
            expect(stored(material.uniformBuffer, 'material_opacity', 1)).to.deep.equal([1]);
        });

        it('keeps the value of a property over a parameter of its name', function () {
            const warnOnce = stub(Debug, 'warnOnce');
            const material = new StandardMaterial();
            material.setParameter('material_opacity', 0.25, UNIFORMTYPE_FLOAT);
            material.update();
            prepare(material);
            expect(stored(material.uniformBuffer, 'material_opacity', 1)).to.deep.equal([1]);
            expect(warnOnce.args.some(([message]) => message.includes('typed material property'))).to.equal(true);
        });

        it('stores the ambient spherical harmonics in the buffer', function () {
            [StandardMaterial, LitMaterial].forEach((MaterialType) => {
                const material = new MaterialType();
                material.ambientSH = new Float32Array(27).fill(0.5);
                material.update();
                prepare(material);
                expect(material.uniformBuffer.format.get('ambientSH').count).to.equal(9);
                expect(stored(material.uniformBuffer, 'ambientSH', 3)).to.deep.equal([0.5, 0.5, 0.5]);

                material.ambientSH = null;
                material.update();
                prepare(material);
                expect(material.uniformBuffer.format.get('ambientSH')).to.not.exist;
            });
        });

        it('stores the settings of a LitMaterial in the buffer', function () {
            const material = new LitMaterial();
            material.occludeDirect = true;
            prepare(material);
            expect(stored(material.uniformBuffer, 'material_occludeDirect', 1)).to.deep.equal([1]);
            expect(stored(material.uniformBuffer, 'material_twoSidedLighting', 1)).to.deep.equal([0]);
        });
    });

    describe('shader processing', function () {

        it('supplies the layout to the shader, and only when there is one', function () {
            const material = new ShaderMaterial();
            const without = new ShaderProcessorOptions();
            material._setLayoutFormats(device, without);
            expect(without.uniformFormats[BINDGROUP_MATERIAL]).to.not.exist;

            material.setParameter('uColor', [1, 2, 3], UNIFORMTYPE_VEC3);
            const options = new ShaderProcessorOptions();
            material._setLayoutFormats(device, options);
            prepare(material);
            expect(options.getUniformBindGroup('uColor')).to.equal(BINDGROUP_MATERIAL);
            expect(options.uniformFormats[BINDGROUP_MATERIAL]).to.equal(material.uniformBuffer.format);
        });

        it('reports a declaration not matching the type', function () {
            const error = stub(Debug, 'error');
            const material = new ShaderMaterial();
            material.setParameter('uWeights[0]', [1, 2, 3], UNIFORMTYPE_FLOAT);
            const options = new ShaderProcessorOptions();
            material._setLayoutFormats(device, options);

            const check = (size, name) => {
                options.debugCheckMaterialUniform('uWeights', size, type => uniformTypeToName[type] === name, 'line', null);
            };
            check(3, 'float');
            expect(error.callCount).to.equal(0);
            check(4, 'float');
            check(3, 'int');
            expect(error.callCount).to.equal(2);
        });
    });
});
