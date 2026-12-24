import { expect } from 'chai';
import { stub } from 'sinon';

import { Debug } from '../../../src/core/debug.js';
import { Color } from '../../../src/core/math/color.js';
import { Mat4 } from '../../../src/core/math/mat4.js';
import { Vec2 } from '../../../src/core/math/vec2.js';
import { Vec3 } from '../../../src/core/math/vec3.js';
import { BoundingBox } from '../../../src/core/shape/bounding-box.js';
import { JsonStandardMaterialParser } from '../../../src/framework/parsers/material/json-standard-material.js';
import { CameraShaderParams } from '../../../src/scene/camera-shader-params.js';
import {
    AMBIENTSRC_AMBIENTSH, AMBIENTSRC_CONSTANT, AMBIENTSRC_SKY, CUBEPROJ_NONE, DETAILMODE_MUL, DITHER_NONE,
    REFLECTIONSRC_CUBEMAP, REFLECTIONSRC_NONE, REFLECTIONSRC_PLANAR, REFLECTIONSRC_SKY, SHADER_FORWARD,
    SPECOCC_AO
} from '../../../src/scene/constants.js';
import { LightList } from '../../../src/scene/lighting/light-list.js';
import { Material } from '../../../src/scene/materials/material.js';
import { glossReplacement } from '../../../src/scene/materials/standard-material-legacy-hints.js';
import { StandardMaterialOptions } from '../../../src/scene/materials/standard-material-options.js';
import { StandardMaterialValidator } from '../../../src/scene/materials/standard-material-validator.js';
import { StandardMaterial } from '../../../src/scene/materials/standard-material.js';
import { LegacySky } from '../../../src/scene/scene-legacy.js';
import { standard } from '../../../src/scene/shader-lib/programs/standard.js';
import { ShaderChunks } from '../../../src/scene/shader-lib/shader-chunks.js';
import { useLegacyMaterials } from '../../legacy-materials.mjs';

describe('StandardMaterial', function () {

    function checkDefaultMaterial(material) {
        expect(material).to.be.an.instanceof(StandardMaterial);
        expect(material).to.be.an.instanceof(Material);
        expect(material.alphaFade).to.equal(1);
        expect(material.ambient).to.be.an.instanceof(Color);
        expect(material.ambient.r).to.equal(1);
        expect(material.ambient.g).to.equal(1);
        expect(material.ambient.b).to.equal(1);
        expect(material.anisotropyIntensity).to.equal(0);
        expect(material.anisotropyMap).to.be.null;
        expect(material.anisotropyMapOffset).to.be.an.instanceof(Vec2);
        expect(material.anisotropyMapOffset.x).to.equal(0);
        expect(material.anisotropyMapOffset.y).to.equal(0);
        expect(material.anisotropyMapRotation).to.equal(0);
        expect(material.anisotropyMapTiling).to.be.an.instanceof(Vec2);
        expect(material.anisotropyMapTiling.x).to.equal(1);
        expect(material.anisotropyMapTiling.y).to.equal(1);
        expect(material.anisotropyRotation).to.equal(0);
        expect(material.aoDetailMap).to.be.null;
        expect(material.aoDetailMapChannel).to.equal('g');
        expect(material.aoDetailMapOffset).to.be.an.instanceof(Vec2);
        expect(material.aoDetailMapOffset.x).to.equal(0);
        expect(material.aoDetailMapOffset.y).to.equal(0);
        expect(material.aoDetailMapRotation).to.equal(0);
        expect(material.aoDetailMapTiling).to.be.an.instanceof(Vec2);
        expect(material.aoDetailMapTiling.x).to.equal(1);
        expect(material.aoDetailMapTiling.y).to.equal(1);
        expect(material.aoDetailMapUv).to.equal(0);
        expect(material.aoDetailMode).to.equal(DETAILMODE_MUL);
        expect(material.aoMap).to.be.null;
        expect(material.aoMapChannel).to.equal('g');
        expect(material.aoMapOffset).to.be.an.instanceof(Vec2);
        expect(material.aoMapOffset.x).to.equal(0);
        expect(material.aoMapOffset.y).to.equal(0);
        expect(material.aoMapRotation).to.equal(0);
        expect(material.aoMapTiling).to.be.an.instanceof(Vec2);
        expect(material.aoMapTiling.x).to.equal(1);
        expect(material.aoMapTiling.y).to.equal(1);
        expect(material.aoMapUv).to.equal(0);
        expect(material.aoVertexColor).to.equal(false);
        expect(material.aoVertexColorChannel).to.equal('g');

        expect(material.bumpiness).to.equal(1);
        expect(material._shaderChunks).to.be.null;
        expect(material.shaderChunks).to.be.an.instanceof(ShaderChunks);

        expect(material.clearCoat).to.equal(0);
        expect(material.clearCoatBumpiness).to.equal(1);
        expect(material.clearCoatRoughnessMap).to.be.null;
        expect(material.clearCoatRoughnessMapChannel).to.equal('g');
        expect(material.clearCoatRoughnessMapOffset).to.be.an.instanceof(Vec2);
        expect(material.clearCoatRoughnessMapOffset.x).to.equal(0);
        expect(material.clearCoatRoughnessMapOffset.y).to.equal(0);
        expect(material.clearCoatRoughnessMapRotation).to.equal(0);
        expect(material.clearCoatRoughnessMapTiling).to.be.an.instanceof(Vec2);
        expect(material.clearCoatRoughnessMapTiling.x).to.equal(1);
        expect(material.clearCoatRoughnessMapTiling.y).to.equal(1);
        expect(material.clearCoatRoughnessMapUv).to.equal(0);
        expect(material.clearCoatRoughnessVertexColor).to.equal(false);
        expect(material.clearCoatRoughnessVertexColorChannel).to.equal('g');
        expect(material.clearCoatRoughness).to.equal(0);
        expect(material.clearCoatRoughnessFromGloss).to.equal(false);
        expect(material.clearCoatMap).to.be.null;
        expect(material.clearCoatMapChannel).to.equal('g');
        expect(material.clearCoatMapOffset).to.be.an.instanceof(Vec2);
        expect(material.clearCoatMapOffset.x).to.equal(0);
        expect(material.clearCoatMapOffset.y).to.equal(0);
        expect(material.clearCoatMapRotation).to.equal(0);
        expect(material.clearCoatMapTiling).to.be.an.instanceof(Vec2);
        expect(material.clearCoatMapTiling.x).to.equal(1);
        expect(material.clearCoatMapTiling.y).to.equal(1);
        expect(material.clearCoatMapUv).to.equal(0);
        expect(material.clearCoatNormalMap).to.be.null;
        expect(material.clearCoatNormalMapOffset).to.be.an.instanceof(Vec2);
        expect(material.clearCoatNormalMapOffset.x).to.equal(0);
        expect(material.clearCoatNormalMapOffset.y).to.equal(0);
        expect(material.clearCoatNormalMapRotation).to.equal(0);
        expect(material.clearCoatNormalMapTiling).to.be.an.instanceof(Vec2);
        expect(material.clearCoatNormalMapTiling.x).to.equal(1);
        expect(material.clearCoatNormalMapTiling.y).to.equal(1);
        expect(material.clearCoatNormalMapUv).to.equal(0);
        expect(material.clearCoatVertexColor).to.equal(false);
        expect(material.clearCoatVertexColorChannel).to.equal('g');

        expect(material.cubeMap).to.be.null;
        expect(material.cubeMapProjection).to.equal(CUBEPROJ_NONE);
        expect(material.cubeMapProjectionBox).to.be.null;

        expect(material.diffuse).to.be.an.instanceof(Color);
        expect(material.diffuse.r).to.equal(1);
        expect(material.diffuse.g).to.equal(1);
        expect(material.diffuse.b).to.equal(1);
        expect(material.diffuseDetailMap).to.be.null;
        expect(material.diffuseDetailMapChannel).to.equal('rgb');
        expect(material.diffuseDetailMapOffset).to.be.an.instanceof(Vec2);
        expect(material.diffuseDetailMapOffset.x).to.equal(0);
        expect(material.diffuseDetailMapOffset.y).to.equal(0);
        expect(material.diffuseDetailMapRotation).to.equal(0);
        expect(material.diffuseDetailMapTiling).to.be.an.instanceof(Vec2);
        expect(material.diffuseDetailMapTiling.x).to.equal(1);
        expect(material.diffuseDetailMapTiling.y).to.equal(1);
        expect(material.diffuseDetailMapUv).to.equal(0);
        expect(material.diffuseDetailMode).to.equal(DETAILMODE_MUL);
        expect(material.diffuseMap).to.be.null;
        expect(material.diffuseMapChannel).to.equal('rgb');
        expect(material.diffuseMapOffset).to.be.an.instanceof(Vec2);
        expect(material.diffuseMapOffset.x).to.equal(0);
        expect(material.diffuseMapOffset.y).to.equal(0);
        expect(material.diffuseMapRotation).to.equal(0);
        expect(material.diffuseMapTiling).to.be.an.instanceof(Vec2);
        expect(material.diffuseMapTiling.x).to.equal(1);
        expect(material.diffuseMapTiling.y).to.equal(1);
        expect(material.diffuseMapUv).to.equal(0);
        expect(material.diffuseTransmission).to.equal(0);
        expect(material.diffuseTransmissionColor).to.be.an.instanceof(Color);
        expect(material.diffuseTransmissionColor.r).to.equal(1);
        expect(material.diffuseTransmissionColor.g).to.equal(1);
        expect(material.diffuseTransmissionColor.b).to.equal(1);
        expect(material.diffuseTransmissionColorMap).to.be.null;
        expect(material.diffuseTransmissionColorMapChannel).to.equal('rgb');
        expect(material.diffuseTransmissionColorMapUv).to.equal(0);
        expect(material.diffuseTransmissionColorVertexColor).to.equal(false);
        expect(material.diffuseTransmissionMap).to.be.null;
        expect(material.diffuseTransmissionMapChannel).to.equal('g');
        expect(material.diffuseTransmissionMapUv).to.equal(0);
        expect(material.diffuseTransmissionVertexColor).to.equal(false);
        expect(material.diffuseVertexColor).to.equal(false);
        expect(material.diffuseVertexColorChannel).to.equal('rgb');

        expect(material.emissive).to.be.an.instanceof(Color);
        expect(material.emissive.r).to.equal(0);
        expect(material.emissive.g).to.equal(0);
        expect(material.emissive.b).to.equal(0);
        expect(material.emissiveIntensity).to.equal(1);
        expect(material.emissiveMap).to.be.null;
        expect(material.emissiveMapChannel).to.equal('rgb');
        expect(material.emissiveMapOffset).to.be.an.instanceof(Vec2);
        expect(material.emissiveMapOffset.x).to.equal(0);
        expect(material.emissiveMapOffset.y).to.equal(0);
        expect(material.emissiveMapRotation).to.equal(0);
        expect(material.emissiveMapTiling).to.be.an.instanceof(Vec2);
        expect(material.emissiveMapTiling.x).to.equal(1);
        expect(material.emissiveMapTiling.y).to.equal(1);
        expect(material.emissiveMapUv).to.equal(0);
        expect(material.emissiveVertexColor).to.equal(false);
        expect(material.emissiveVertexColorChannel).to.equal('rgb');

        expect(material.enableGGXSpecular).to.equal(false);
        expect(material.flatShading).to.equal(false);
        expect(material.roughness).to.equal(0.75);
        expect(material.roughnessFromGloss).to.equal(false);
        expect(material.roughnessMap).to.be.null;
        expect(material.roughnessMapChannel).to.equal('g');
        expect(material.roughnessMapOffset).to.be.an.instanceof(Vec2);
        expect(material.roughnessMapOffset.x).to.equal(0);
        expect(material.roughnessMapOffset.y).to.equal(0);
        expect(material.roughnessMapRotation).to.equal(0);
        expect(material.roughnessMapTiling).to.be.an.instanceof(Vec2);
        expect(material.roughnessMapTiling.x).to.equal(1);
        expect(material.roughnessMapTiling.y).to.equal(1);
        expect(material.roughnessMapUv).to.equal(0);
        expect(material.roughnessVertexColor).to.equal(false);
        expect(material.roughnessVertexColorChannel).to.equal('g');

        expect(material.heightMap).to.be.null;
        expect(material.heightMapChannel).to.equal('g');
        expect(material.heightMapFactor).to.equal(1);
        expect(material.heightMapOffset).to.be.an.instanceof(Vec2);
        expect(material.heightMapOffset.x).to.equal(0);
        expect(material.heightMapOffset.y).to.equal(0);
        expect(material.heightMapRotation).to.equal(0);
        expect(material.heightMapTiling).to.be.an.instanceof(Vec2);
        expect(material.heightMapTiling.x).to.equal(1);
        expect(material.heightMapTiling.y).to.equal(1);
        expect(material.heightMapUv).to.equal(0);

        expect(material.lightMap).to.be.null;
        expect(material.lightMapChannel).to.equal('rgb');
        expect(material.lightMapOffset).to.be.an.instanceof(Vec2);
        expect(material.lightMapOffset.x).to.equal(0);
        expect(material.lightMapOffset.y).to.equal(0);
        expect(material.lightMapRotation).to.equal(0);
        expect(material.lightMapTiling).to.be.an.instanceof(Vec2);
        expect(material.lightMapTiling.x).to.equal(1);
        expect(material.lightMapTiling.y).to.equal(1);
        expect(material.lightMapUv).to.equal(1);
        expect(material.lightVertexColor).to.equal(false);
        expect(material.lightVertexColorChannel).to.equal('rgb');

        expect(material.metalness).to.equal(1);
        expect(material.metalnessMap).to.be.null;
        expect(material.metalnessMapChannel).to.equal('g');
        expect(material.metalnessMapOffset).to.be.an.instanceof(Vec2);
        expect(material.metalnessMapOffset.x).to.equal(0);
        expect(material.metalnessMapOffset.y).to.equal(0);
        expect(material.metalnessMapRotation).to.equal(0);
        expect(material.metalnessMapTiling).to.be.an.instanceof(Vec2);
        expect(material.metalnessMapTiling.x).to.equal(1);
        expect(material.metalnessMapTiling.y).to.equal(1);
        expect(material.metalnessMapUv).to.equal(0);
        expect(material.metalnessVertexColor).to.equal(false);
        expect(material.metalnessVertexColorChannel).to.equal('g');

        expect(material.normalDetailMap).to.be.null;
        expect(material.normalDetailMapBumpiness).to.equal(1);
        expect(material.normalDetailMapOffset).to.be.an.instanceof(Vec2);
        expect(material.normalDetailMapOffset.x).to.equal(0);
        expect(material.normalDetailMapOffset.y).to.equal(0);
        expect(material.normalDetailMapRotation).to.equal(0);
        expect(material.normalDetailMapTiling).to.be.an.instanceof(Vec2);
        expect(material.normalDetailMapTiling.x).to.equal(1);
        expect(material.normalDetailMapTiling.y).to.equal(1);
        expect(material.normalDetailMapUv).to.equal(0);
        expect(material.normalMap).to.be.null;
        expect(material.normalMapOffset).to.be.an.instanceof(Vec2);
        expect(material.normalMapOffset.x).to.equal(0);
        expect(material.normalMapOffset.y).to.equal(0);
        expect(material.normalMapRotation).to.equal(0);
        expect(material.normalMapTiling).to.be.an.instanceof(Vec2);
        expect(material.normalMapTiling.x).to.equal(1);
        expect(material.normalMapTiling.y).to.equal(1);
        expect(material.normalMapUv).to.equal(0);

        expect(material.occludeDirect).to.equal(false);
        expect(material.occludeSpecular).to.equal(SPECOCC_AO);
        expect(material.occludeSpecularIntensity).to.equal(1);

        expect(material.onUpdateShader).to.be.undefined;

        expect(material.opacity).to.equal(1);
        expect(material.opacityFadesSpecular).to.equal(true);
        expect(material.opacityDither).to.equal(DITHER_NONE);
        expect(material.opacityShadowDither).to.equal(DITHER_NONE);
        expect(material.shadowCatcher).to.equal(false);
        expect(material.opacityMap).to.be.null;
        expect(material.opacityMapChannel).to.equal('a');
        expect(material.opacityMapOffset).to.be.an.instanceof(Vec2);
        expect(material.opacityMapOffset.x).to.equal(0);
        expect(material.opacityMapOffset.y).to.equal(0);
        expect(material.opacityMapRotation).to.equal(0);
        expect(material.opacityMapTiling).to.be.an.instanceof(Vec2);
        expect(material.opacityMapTiling.x).to.equal(1);
        expect(material.opacityMapTiling.y).to.equal(1);
        expect(material.opacityMapUv).to.equal(0);
        expect(material.opacityVertexColor).to.equal(false);
        expect(material.opacityVertexColorChannel).to.equal('a');

        expect(material.pixelSnap).to.equal(false);

        expect(material.reflectivity).to.equal(1);
        expect(material.refraction).to.equal(0);
        expect(material.refractionIndex).to.equal(1.0 / 1.5);
        expect(material.dispersion).to.equal(0);

        expect(material.specular).to.be.instanceof(Color);
        expect(material.specular.r).to.equal(0);
        expect(material.specular.g).to.equal(0);
        expect(material.specular.b).to.equal(0);
        expect(material.specularMap).to.be.null;
        expect(material.specularMapChannel).to.equal('rgb');
        expect(material.specularMapOffset).to.be.an.instanceof(Vec2);
        expect(material.specularMapOffset.x).to.equal(0);
        expect(material.specularMapOffset.y).to.equal(0);
        expect(material.specularMapRotation).to.equal(0);
        expect(material.specularMapTiling).to.be.an.instanceof(Vec2);
        expect(material.specularMapTiling.x).to.equal(1);
        expect(material.specularMapTiling.y).to.equal(1);
        expect(material.specularMapUv).to.equal(0);
        expect(material.specularVertexColor).to.equal(false);
        expect(material.specularVertexColorChannel).to.equal('rgb');

        expect(material.specularityFactor).to.be.equal(1);
        expect(material.specularityFactorMap).to.be.null;
        expect(material.specularityFactorMapChannel).to.equal('g');
        expect(material.specularityFactorMapOffset).to.be.an.instanceof(Vec2);
        expect(material.specularityFactorMapOffset.x).to.equal(0);
        expect(material.specularityFactorMapOffset.y).to.equal(0);
        expect(material.specularityFactorMapRotation).to.equal(0);
        expect(material.specularityFactorMapTiling).to.be.an.instanceof(Vec2);
        expect(material.specularityFactorMapTiling.x).to.equal(1);
        expect(material.specularityFactorMapTiling.y).to.equal(1);
        expect(material.specularityFactorMapUv).to.equal(0);
        expect(material.specularityFactorVertexColor).to.equal(false);
        expect(material.specularityFactorVertexColorChannel).to.equal('g');

        expect(material.sphereMap).to.be.null;
        expect(material.planarReflectionMap).to.be.null;
        expect(material.planarReflectionMatrix).to.be.an.instanceof(Mat4);
        expect(material.planarReflectionMatrix.equals(Mat4.IDENTITY)).to.equal(true);
        expect(material.twoSidedLighting).to.equal(false);

        expect(material.useFog).to.equal(true);
        expect(material.useTonemap).to.equal(true);
        expect(material.useLighting).to.equal(true);
        expect(material.useMetalness).to.equal(false);
        expect(material.useMetalnessSpecularColor).to.equal(false);
        expect(material.useSkybox).to.equal(true);
        expect(material.vertexColorGamma).to.equal(false);
    }

    describe('#constructor()', function () {

        it('should create a new instance', function () {
            const material = new StandardMaterial();
            checkDefaultMaterial(material);
        });

    });

    describe('#clone()', function () {

        it('should clone a material', function () {
            const material = new StandardMaterial();
            const clone = material.clone();
            checkDefaultMaterial(clone);
        });

    });

    describe('#copy()', function () {

        it('should copy a material', function () {
            const src = new StandardMaterial();
            const dst = new StandardMaterial();
            dst.copy(src);
            checkDefaultMaterial(dst);
        });

        it('copies all properties', function () {
            const material = new StandardMaterial();
            const propertyNames = Object.getOwnPropertyNames(StandardMaterial.prototype).filter((name) => {
                const descriptor = Object.getOwnPropertyDescriptor(StandardMaterial.prototype, name);
                return descriptor?.get && descriptor?.set && Object.hasOwn(material, `_${name}`);
            });

            const createValue = (name, value) => {
                if (value instanceof Color) {
                    return new Color(0.25, 0.5, 0.75, 0.125);
                }

                if (value instanceof Vec2) {
                    return new Vec2(0.25, 0.75);
                }

                if (Array.isArray(value)) {
                    return [{ name: 'copy-test' }];
                }

                if (name === 'alphaDither') {
                    return 0.375;
                }

                // the projection box is snapshotted by the setter, so it has to be a real box
                if (name === 'cubeMapProjectionBox') {
                    return new BoundingBox(new Vec3(1, 2, 3), new Vec3(4, 5, 6));
                }

                // the planar reflection matrix is copied by the setter, so it has to be a real matrix
                if (value instanceof Mat4) {
                    return new Mat4().setTranslate(1, 2, 3);
                }

                switch (typeof value) {
                    case 'boolean':
                        return !value;
                    case 'number':
                        return value + 1.25;
                    case 'string':
                        return `${value}-copy-test`;
                    case 'undefined':
                        return 'copy-test';
                    default:
                        return { name: 'copy-test' };
                }
            };

            propertyNames.forEach((name) => {
                const src = new StandardMaterial();
                const dst = new StandardMaterial();
                const value = createValue(name, src[`_${name}`]);
                src[name] = value;

                dst.copy(src);

                const sourceValue = src[name];
                const copiedValue = dst[name];
                if (sourceValue instanceof Color || sourceValue instanceof Vec2 || sourceValue instanceof BoundingBox ||
                    sourceValue instanceof Mat4) {
                    expect(copiedValue, name).to.not.equal(sourceValue);
                    expect(copiedValue.equals(sourceValue), name).to.equal(true);
                } else if (Array.isArray(sourceValue)) {
                    expect(copiedValue, name).to.not.equal(sourceValue);
                    expect(copiedValue, name).to.deep.equal(sourceValue);
                } else {
                    expect(copiedValue, name).to.equal(sourceValue);
                }
            });
        });

        it('does not mark source map transforms as mutable', function () {
            const src = new StandardMaterial();
            const dst = new StandardMaterial();

            expect(src._mapTransforms._mutable).to.equal(false);

            dst.copy(src);

            expect(src._mapTransforms._mutable).to.equal(false);
        });

        it('preserves the implicit alpha dither state', function () {
            const src = new StandardMaterial();
            const dst = new StandardMaterial();
            src.opacity = 0.25;

            dst.copy(src);

            expect(dst._alphaDither).to.equal(null);
            expect(dst.alphaDither).to.equal(0.25);
        });

    });

    describe('#update()', function () {

        const addVariant = (material) => {
            const variant = {};
            material.variants.set(1, variant);
            return variant;
        };

        it('invalidates shaders when alphaTest moves across 0, through the accessor of the subclass', function () {
            const material = new StandardMaterial();
            material.update();
            let variant = addVariant(material);

            // the base class stores the value in a backing field, no own property shadows the accessor
            expect(Object.getOwnPropertyDescriptor(material, 'alphaTest')).to.equal(undefined);
            material.alphaTest = 0.5;
            expect(material.alphaTest).to.equal(0.5);
            material.update();
            expect(material.variants.get(1)).to.equal(undefined);

            variant = addVariant(material);
            material.alphaTest = 0.7;
            material.update();
            expect(material.variants.get(1)).to.equal(variant);

            material.alphaTest = 0;
            material.update();
            expect(material.variants.get(1)).to.equal(undefined);

            // a negative value disables the test like 0 does, but keeps an opacity map in the shader
            variant = addVariant(material);
            material.alphaTest = -0.25;
            material.update();
            expect(material.variants.get(1)).to.equal(undefined);

            variant = addVariant(material);
            material.alphaTest = -0.5;
            material.update();
            expect(material.variants.get(1)).to.equal(variant);

            material.alphaTest = 0.5;
            material.update();
            expect(material.variants.get(1)).to.equal(undefined);
        });

        describe('maps sharing a texture', function () {

            // textures of one format and type, which differ only in their identity
            let nextId = 1;
            const texture = () => ({ id: nextId++, format: 7, type: 'default' });

            it('invalidates shaders when a map stops sharing the texture of another map', function () {
                const shared = texture();
                const material = new StandardMaterial();
                material.diffuseMap = shared;
                material.roughnessMap = shared;
                material.update();
                addVariant(material);

                // the shader samples the roughness from the sampler of the diffuse map
                material.roughnessMap = texture();
                material.update();
                expect(material.variants.get(1)).to.equal(undefined);
            });

            it('invalidates shaders when a map starts sharing the texture of another map', function () {
                const shared = texture();
                const material = new StandardMaterial();
                material.diffuseMap = shared;
                material.roughnessMap = texture();
                material.update();
                addVariant(material);

                material.roughnessMap = shared;
                material.update();
                expect(material.variants.get(1)).to.equal(undefined);
            });

            it('keeps shaders when maps are pointed at other textures without the sharing changing', function () {
                const shared = texture();
                const material = new StandardMaterial();
                material.diffuseMap = shared;
                material.roughnessMap = shared;
                material.metalnessMap = texture();
                material.update();
                const variant = addVariant(material);

                // the maps sharing a texture move to another one together
                const other = texture();
                material.diffuseMap = other;
                material.roughnessMap = other;
                material.metalnessMap = texture();
                material.update();
                expect(material.variants.get(1)).to.equal(variant);
            });
        });

        it('forwards the deprecated aoUvSet to aoMapUv', function () {
            const material = new StandardMaterial();
            material.aoUvSet = 1;
            expect(material.aoMapUv).to.equal(1);
            expect(material.aoUvSet).to.equal(1);
        });

        it('does not invalidate shaders when color properties are read', function () {
            const material = new StandardMaterial();
            material.update();
            const variant = addVariant(material);

            const colors = [
                material.ambient,
                material.diffuse,
                material.specular,
                material.emissive,
                material.sheen,
                material.attenuation
            ];
            material.update();

            expect(colors).to.have.length(6);
            expect(material.variants.get(1)).to.equal(variant);
        });

        it('does not invalidate shaders when uniform-only colors are assigned or mutated', function () {
            const material = new StandardMaterial();
            material.update();
            const variant = addVariant(material);

            material.diffuse = new Color(0.25, 0.5, 0.75);
            const emissive = material.emissive;
            emissive.set(0.75, 0.5, 0.25);
            material.update();

            expect(material.variants.get(1)).to.equal(variant);
        });

        it('does not invalidate shaders while updating color uniforms', function () {
            const material = new StandardMaterial();
            material.update();
            const variant = addVariant(material);

            // all colors live in the material uniform buffer, none is published as a parameter
            material.ambient.set(0.5, 0.25, 0.75);
            material.attenuation = new Color(0.1, 0.2, 0.3);
            material.update();

            expect(material.parameters.material_ambient).to.equal(undefined);
            expect(material.parameters.material_attenuation).to.equal(undefined);
            expect(material.variants.get(1)).to.equal(variant);
        });

        it('invalidates shaders when a number property moves between 0 and 1', function () {
            for (const [name, from, to] of [
                ['refraction', 0, 1],
                ['refraction', 1, 0],
                ['clearCoat', 0, 1],
                ['clearCoat', 0, 0.5]
            ]) {
                const material = new StandardMaterial();
                material[name] = from;
                material.update();
                addVariant(material);

                material[name] = to;
                material.update();
                expect(material.variants.size, `${name} ${from} -> ${to}`).to.equal(0);
            }
        });

        it('does not invalidate shaders when a number property changes between fractional values', function () {
            const material = new StandardMaterial();
            material.metalness = 0.3;
            material.clearCoat = 0.3;
            material.update();
            const variant = addVariant(material);

            material.metalness = 0.7;
            material.clearCoat = 0.7;
            material.update();
            expect(material.variants.get(1)).to.equal(variant);
        });

        it('does not invalidate shaders when metalness changes, to and from 0 and 1', function () {
            const material = new StandardMaterial();
            material.useMetalness = true;
            material.update();
            const variant = addVariant(material);

            for (const metalness of [0, 0.5, 1, 0.25, 1]) {
                material.metalness = metalness;
                material.update();
                expect(material.variants.get(1), `metalness ${metalness}`).to.equal(variant);
            }
        });

        it('invalidates shaders only when diffuseTransmission crosses 0', function () {
            const material = new StandardMaterial();
            material.update();
            addVariant(material);

            // enabling the transmission adds it to the shader
            material.diffuseTransmission = 0.25;
            material.update();
            expect(material.variants.size).to.equal(0);

            // a change of the fraction or of the color only changes uniforms, even at 1
            const variant = addVariant(material);
            material.diffuseTransmission = 1;
            material.diffuseTransmissionColor = new Color(1, 0, 0);
            material.diffuseTransmissionColor.set(0, 1, 0);
            material.update();
            expect(material.variants.get(1)).to.equal(variant);

            // disabling it removes it from the shader
            material.diffuseTransmission = 0;
            material.update();
            expect(material.variants.size).to.equal(0);
        });

        it('does not invalidate shaders when values always applied as uniforms change, to and from their neutral value', function () {
            const material = new StandardMaterial();
            material.update();
            const variant = addVariant(material);

            for (const [name, values] of [
                ['refractionIndex', [1.0 / 1.5 + 0.0002, 0.8, 1.0 / 1.5]],
                ['thickness', [1, 0.5, 0]],
                ['occludeSpecularIntensity', [0, 0.5, 1]],
                ['clearCoatRoughness', [1, 0.5, 0]]
            ]) {
                for (const value of values) {
                    material[name] = value;
                    material.update();
                    expect(material.variants.get(1), `${name} ${value}`).to.equal(variant);
                }
            }
        });

        it('invalidates shaders only when a value enabling a feature crosses 0', function () {
            for (const name of ['refraction', 'specularityFactor', 'dispersion', 'anisotropyIntensity', 'clearCoat', 'iridescence']) {
                // a metalness material, whose specular a specularity factor of 0 disables, with the
                // flags which enable iridescence and anisotropy
                const material = new StandardMaterial();
                material.useMetalness = true;
                material.useIridescence = true;
                material.enableGGXSpecular = true;
                material[name] = 0.5;
                material.update();
                const variant = addVariant(material);

                // the value of 1 only changes a uniform, as any other value above 0 does
                for (const value of [1, 0.99995, 0.25, 1]) {
                    material[name] = value;
                    material.update();
                    expect(material.variants.get(1), `${name} ${value}`).to.equal(variant);
                }

                material[name] = 0;
                material.update();
                expect(material.variants.size, `${name} 0`).to.equal(0);

                addVariant(material);
                material[name] = 1;
                material.update();
                expect(material.variants.size, `${name} 0 -> 1`).to.equal(0);
            }
        });

        it('does not invalidate shaders when iridescence or anisotropy cross 0 while it cannot change the shader', function () {
            const material = new StandardMaterial();
            material.update();
            const variant = addVariant(material);

            // without useIridescence and without GGX specular, the features are off
            for (const [name, value] of [['iridescence', 0.5], ['iridescence', 0], ['anisotropyIntensity', 0.5], ['anisotropyIntensity', 0]]) {
                material[name] = value;
                material.update();
                expect(material.variants.get(1), `${name} ${value} while off`).to.equal(variant);
            }

            // an anisotropy map enables the anisotropy whatever the intensity
            material.enableGGXSpecular = true;
            material.anisotropyMap = { id: 1, format: 7, type: 'default' };
            material.update();
            const mapVariant = addVariant(material);
            for (const value of [0.5, 0, 1]) {
                material.anisotropyIntensity = value;
                material.update();
                expect(material.variants.get(1), `anisotropyIntensity ${value} with a map`).to.equal(mapVariant);
            }

            // enabling the features invalidates the shaders, through their flags
            material.anisotropyMap = null;
            material.update();
            expect(material.variants.size, 'anisotropy map removed').to.equal(0);

            addVariant(material);
            material.useIridescence = true;
            material.update();
            expect(material.variants.size, 'useIridescence enabled').to.equal(0);
        });

        const envTexture = encoding => ({ encoding });

        it('invalidates shaders when an environment texture is added or removed', function () {
            for (const name of ['envAtlas', 'cubeMap', 'sphereMap', 'planarReflectionMap']) {
                const material = new StandardMaterial();
                material.update();

                addVariant(material);
                material[name] = envTexture('rgbm');
                material.update();
                expect(material.variants.size, `${name} added`).to.equal(0);

                addVariant(material);
                material[name] = null;
                material.update();
                expect(material.variants.size, `${name} removed`).to.equal(0);
            }
        });

        it('does not invalidate shaders when an environment texture is replaced with the same encoding', function () {
            for (const name of ['envAtlas', 'cubeMap', 'sphereMap', 'planarReflectionMap']) {
                const material = new StandardMaterial();
                material[name] = envTexture('rgbm');
                material.update();
                const variant = addVariant(material);

                material[name] = envTexture('rgbm');
                material.update();
                expect(material.variants.get(1), name).to.equal(variant);
            }
        });

        it('invalidates shaders when an environment texture is replaced with a different encoding', function () {
            for (const name of ['envAtlas', 'cubeMap', 'sphereMap', 'planarReflectionMap']) {
                const material = new StandardMaterial();
                material[name] = envTexture('rgbm');
                material.update();
                addVariant(material);

                material[name] = envTexture('rgbp');
                material.update();
                expect(material.variants.size, name).to.equal(0);
            }
        });

        it('invalidates shaders when ambient SH is added or removed but not when replaced', function () {
            const material = new StandardMaterial();
            material.update();
            addVariant(material);

            material.ambientSH = new Float32Array(27);
            material.update();
            expect(material.variants.size).to.equal(0);

            const variant = addVariant(material);
            material.ambientSH = new Float32Array(27);
            material.update();
            expect(material.variants.get(1)).to.equal(variant);

            material.ambientSH = null;
            material.update();
            expect(material.variants.size).to.equal(0);
        });

        it('does not invalidate shaders when the cube map projection box changes', function () {
            const material = new StandardMaterial();
            material.update();
            const variant = addVariant(material);

            material.cubeMapProjectionBox = new BoundingBox();
            material.update();
            material.cubeMapProjectionBox = new BoundingBox();
            material.update();
            material.cubeMapProjectionBox = null;
            material.update();

            expect(material.variants.get(1)).to.equal(variant);
        });

        it('invalidates shaders when an in-place specular change enables specular shading', function () {
            const material = new StandardMaterial();
            const specular = material.specular;
            material.update();
            addVariant(material);

            specular.set(0.25, 0.5, 0.75);
            material.update();

            expect(material.variants.size).to.equal(0);
        });

        it('does not invalidate shaders when specular remains non-black', function () {
            const material = new StandardMaterial();
            material.specular.set(0.25, 0.5, 0.75);
            material.update();
            const variant = addVariant(material);

            material.specular.set(0.75, 0.5, 0.25);
            material.update();

            expect(material.variants.get(1)).to.equal(variant);
        });

        it('does not invalidate shaders when the specular color becomes white', function () {
            const material = new StandardMaterial();
            material.specular.set(0.25, 0.5, 0.75);
            material.update();
            const variant = addVariant(material);

            material.specular.set(1, 1, 1);
            material.update();

            expect(material.variants.get(1)).to.equal(variant);
        });

        it('groups equal texture transforms', function () {
            const material = new StandardMaterial();
            material.diffuseMap = {};
            material.opacityMap = {};
            material.diffuseMapOffset.set(0.25, 0.5);
            material.opacityMapOffset.set(0.25, 0.5);

            material.update();

            const diffuseId = material._getMapTransformId('diffuse');
            expect(diffuseId).to.not.equal(0);
            expect(material._getMapTransformId('opacity')).to.equal(diffuseId);
        });

        it('keeps subpixel-distinct texture transforms separate', function () {
            const material = new StandardMaterial();
            material.diffuseMap = {};
            material.opacityMap = {};
            material.diffuseMapOffset.set(0.25, 0.5);
            material.opacityMapOffset.set(0.2501, 0.5);

            material.update();

            const diffuseId = material._getMapTransformId('diffuse');
            const opacityId = material._getMapTransformId('opacity');
            expect(diffuseId).to.not.equal(0);
            expect(opacityId).to.not.equal(0);
            expect(opacityId).to.not.equal(diffuseId);
        });

        it('does not invalidate shaders when shared texture transforms animate together', function () {
            const material = new StandardMaterial();
            material.diffuseMap = {};
            material.opacityMap = {};
            const diffuseOffset = material.diffuseMapOffset;
            const opacityOffset = material.opacityMapOffset;
            diffuseOffset.set(0.25, 0.5);
            opacityOffset.set(0.25, 0.5);
            material.update();
            const variant = addVariant(material);
            const transformId = material._getMapTransformId('diffuse');

            diffuseOffset.set(0.5, 0.25);
            opacityOffset.set(0.5, 0.25);
            material.update();

            expect(material._getMapTransformId('diffuse')).to.equal(transformId);
            expect(material._getMapTransformId('opacity')).to.equal(transformId);
            expect(material.variants.get(1)).to.equal(variant);
        });

        it('invalidates shaders when a shared texture transform separates', function () {
            const material = new StandardMaterial();
            material.diffuseMap = {};
            material.opacityMap = {};
            const opacityOffset = material.opacityMapOffset;
            material.diffuseMapOffset.set(0.25, 0.5);
            opacityOffset.set(0.25, 0.5);
            material.update();
            addVariant(material);

            opacityOffset.x += 0.0001;
            material.update();

            expect(material._getMapTransformId('opacity')).to.not.equal(material._getMapTransformId('diffuse'));
            expect(material.variants.size).to.equal(0);
        });

        it('invalidates shaders when a texture transform becomes non-identity', function () {
            const material = new StandardMaterial();
            material.diffuseMap = {};
            material.update();
            addVariant(material);

            expect(material._getMapTransformId('diffuse')).to.equal(0);

            material.diffuseMapTiling.set(2, 2);
            material.update();

            expect(material._getMapTransformId('diffuse')).to.not.equal(0);
            expect(material.variants.size).to.equal(0);
        });

        it('prepares texture transform groups without an explicit update', function () {
            const material = new StandardMaterial();
            material.diffuseMap = {};
            material.diffuseMapOffset.set(0.25, 0.5);

            material.updateUniforms();

            expect(material._getMapTransformId('diffuse')).to.not.equal(0);
        });

        it('clears variants when compatibility preparation changes transform grouping', function () {
            const material = new StandardMaterial();
            material.diffuseMap = {};
            material.update();
            addVariant(material);

            material.diffuseMapOffset.set(0.25, 0.5);
            material.updateUniforms();

            expect(material._getMapTransformId('diffuse')).to.not.equal(0);
            expect(material.variants.size).to.equal(0);
        });

    });

    describe('metalness constant', function () {
        const scene = { environment: { sky: null } };
        const cameraShaderParams = new CameraShaderParams();
        const noLights = new LightList();

        const metalnessTint = (material) => {
            const options = new StandardMaterialOptions();
            material.shaderOptBuilder.updateRef(options, scene, cameraShaderParams, material, 0, SHADER_FORWARD, noLights);
            return options.metalnessTint;
        };

        it('applies the metalness constant whatever the metalness, when metalness is used', function () {
            const material = new StandardMaterial();
            material.useMetalness = true;
            for (const metalness of [0, 0.5, 1]) {
                material.metalness = metalness;
                material.update();
                expect(metalnessTint(material), `metalness ${metalness}`).to.equal(true);
            }
        });

        it('does not apply the metalness constant when metalness is not used', function () {
            const material = new StandardMaterial();
            material.metalness = 0.5;
            material.update();
            expect(metalnessTint(material)).to.equal(false);
        });
    });

    describe('constants applied as uniforms', function () {
        const scene = { environment: { sky: null } };
        const cameraShaderParams = new CameraShaderParams();
        const noLights = new LightList();

        const shaderKey = (material) => {
            const options = new StandardMaterialOptions();
            material.shaderOptBuilder.updateRef(options, scene, cameraShaderParams, material, 0, SHADER_FORWARD, noLights);
            return standard.generateKey(options);
        };

        it('generates the same shader key for a neutral value and any other value', function () {
            for (const [name, neutral, other] of [
                ['refractionIndex', 1.0 / 1.5, 1.0 / 2.0],
                ['refraction', 1, 0.5],
                ['thickness', 1, 0.5],
                ['specularityFactor', 1, 0.5],
                ['occludeSpecularIntensity', 1, 0.5],
                ['clearCoatRoughness', 0, 0.5]
            ]) {
                // a metalness material with the specular color of KHR_materials_specular, dynamic
                // refraction and clear coat, so that every one of the values is used
                const material = new StandardMaterial();
                material.useMetalness = true;
                material.useMetalnessSpecularColor = true;
                material.useDynamicRefraction = true;
                material.refraction = 0.5;
                material.clearCoat = 0.5;

                material[name] = neutral;
                material.update();
                const key = shaderKey(material);

                material[name] = other;
                material.update();
                expect(shaderKey(material), name).to.equal(key);
            }
        });

        // these setters do not invalidate the shaders, which is only correct while no value of them
        // changes the shader
        it('generates the same shader key for any value of the numbers only applied as uniforms', function () {
            for (const name of [
                'sheenRoughness', 'roughness', 'aoIntensity', 'parallaxSamples', 'opacity', 'alphaFade', 'bumpiness',
                'normalDetailMapBumpiness', 'reflectivity', 'clearCoatBumpiness', 'iridescenceRefractionIndex',
                'iridescenceThicknessMin', 'iridescenceThicknessMax', 'anisotropyRotation',
                'attenuationDistance', 'heightMapFactor', 'heightMapBase'
            ]) {
                // a material with the features which use these values
                const material = new StandardMaterial();
                material.useMetalness = true;
                material.useSheen = true;
                material.useIridescence = true;
                material.iridescence = 0.5;
                material.enableGGXSpecular = true;
                material.anisotropyIntensity = 0.5;
                material.clearCoat = 0.5;
                material.useDynamicRefraction = true;
                material.refraction = 0.5;
                material.opacityFadesSpecular = false;

                const keys = new Set();
                for (const value of [0, 0.5, 1, 2]) {
                    material[name] = value;
                    material.update();
                    keys.add(shaderKey(material));
                }
                expect(keys.size, name).to.equal(1);
            }
        });
    });

    describe('environment textures', function () {
        const envTexture = name => ({ name, encoding: 'rgbm' });

        // the environment textures of the scene are those of its environment sky, here the sky of
        // featureLegacySky, whose cubemap is reflected when it has no atlas
        const environmentSky = new LegacySky({ envLighting: envTexture('sceneAtlas'), skyCubemap: envTexture('sceneSkybox') });
        const scene = {
            environment: { sky: environmentSky },
            set envAtlas(value) {
                environmentSky.envLighting = value;
            },
            get envAtlas() {
                return environmentSky.envLighting;
            },
            set skybox(value) {
                environmentSky.skyCubemap = value;
            },
            get skybox() {
                return environmentSky.skyCubemap;
            }
        };
        const cameraShaderParams = new CameraShaderParams();
        const noLights = new LightList();

        const resolveOptions = (material) => {
            const options = new StandardMaterialOptions();
            material.shaderOptBuilder.updateRef(options, scene, cameraShaderParams, material, 0, SHADER_FORWARD, noLights);
            return options;
        };

        const resolve = material => resolveOptions(material).litOptions;

        it('keeps aoMapUv as the uv set of the ambient occlusion map', function () {
            const material = new StandardMaterial();
            material.aoMap = { name: 'ao', encoding: 'linear' };
            material.aoMapUv = 1;
            material.update();
            const options = new StandardMaterialOptions();
            const vertexFormat = { hasUv: () => true, hasColor: false };
            material.shaderOptBuilder.updateRef(options, scene, cameraShaderParams, material, 0, SHADER_FORWARD, noLights, vertexFormat);
            expect(options.aoMapUv).to.equal(1);
        });

        it('publishes only the material environment textures, an atlas through the sky of the material', function () {
            const material = new StandardMaterial();
            material.update();
            material.updateUniforms(null, scene);
            expect(material.getParameter('material_envAtlas')).to.be.undefined;
            expect(material.getParameter('material_skybox')).to.be.undefined;
            expect(material.getParameter('texture_cubeMap')).to.be.undefined;

            const atlas = envTexture('materialAtlas');
            const cubemap = envTexture('materialCubemap');
            material.envAtlas = atlas;
            material.cubeMap = cubemap;
            material.update();
            material.updateUniforms(null, scene);
            expect(material.getParameter('material_envAtlas').data).to.equal(atlas);
            expect(material.getParameter('material_skybox').data).to.equal(cubemap);
            expect(material.getParameter('texture_cubeMap')).to.be.undefined;

            // a cubemap alone is reflected as one
            material.envAtlas = null;
            material.update();
            material.updateUniforms(null, scene);
            expect(material._atlasEnvironment, 'the environment of the removed atlas is dropped').to.equal(null);
            expect(material.getParameter('material_envAtlas')).to.be.undefined;
            expect(material.getParameter('material_skybox')).to.be.undefined;
            expect(material.getParameter('texture_cubeMap').data).to.equal(cubemap);

            material.cubeMap = null;
            material.update();
            material.updateUniforms(null, scene);
            expect(material.getParameter('texture_cubeMap')).to.be.undefined;
        });

        it('uses the scene environment only when the material has none, lit by its sky', function () {
            const material = new StandardMaterial();
            let lit = resolve(material);
            expect(lit.useSceneReflections).to.equal(true);
            expect(lit.useSceneAmbient).to.equal(true);
            expect(lit.reflectionSource).to.equal(REFLECTIONSRC_SKY);
            expect(lit.ambientSource).to.equal(AMBIENTSRC_SKY);
            expect(lit.reflectionSky).to.equal(environmentSky);
            expect(lit.ambientSky).to.equal(environmentSky);

            material.useSkybox = false;
            lit = resolve(material);
            expect(lit.useSceneReflections).to.equal(false);
            expect(lit.useSceneAmbient).to.equal(false);
            expect(lit.reflectionSource).to.equal(REFLECTIONSRC_NONE);
            expect(lit.ambientSource).to.equal(AMBIENTSRC_CONSTANT);
            expect(lit.reflectionSky).to.equal(null);
            expect(lit.ambientSky).to.equal(null);
        });

        it('reflects the scene skybox alone without an environment atlas, not through the sky', function () {
            const atlas = scene.envAtlas;
            scene.envAtlas = null;
            const lit = resolve(new StandardMaterial());
            expect(lit.reflectionSource).to.equal(REFLECTIONSRC_CUBEMAP);
            expect(lit.ambientSource).to.equal(AMBIENTSRC_CONSTANT);
            expect(lit.reflectionSky).to.equal(null);
            expect(lit.ambientSky).to.equal(null);
            expect(lit.useSceneReflections).to.equal(true);
            expect(lit.useSceneAmbient).to.equal(false);
            scene.envAtlas = atlas;
        });

        it('includes the shader of the scene environment sky in the shader key', function () {
            const material = new StandardMaterial();
            const key = standard.generateKey(resolveOptions(material));

            // without the skybox, the sky reflects the atlas alone
            const skybox = scene.skybox;
            scene.skybox = null;
            expect(standard.generateKey(resolveOptions(material))).to.not.equal(key);
            scene.skybox = skybox;
            expect(standard.generateKey(resolveOptions(material))).to.equal(key);
        });

        it('applies the scene environment to spherical harmonics when it is reflected', function () {
            const material = new StandardMaterial();
            material.ambientSH = new Float32Array(27);
            let lit = resolve(material);
            expect(lit.ambientSource).to.equal(AMBIENTSRC_AMBIENTSH);
            expect(lit.ambientSky).to.equal(null);
            expect(lit.reflectionSky).to.equal(environmentSky);
            expect(lit.useSceneAmbient).to.equal(true);

            material.cubeMap = envTexture('materialCubemap');
            lit = resolve(material);
            expect(lit.ambientSource).to.equal(AMBIENTSRC_AMBIENTSH);
            expect(lit.useSceneAmbient).to.equal(false);
            expect(lit.useSceneReflections).to.equal(false);
        });

        it('switches every role to the material when it has an environment texture', function () {
            const material = new StandardMaterial();
            material.cubeMap = envTexture('materialCubemap');
            let lit = resolve(material);
            expect(lit.useSceneReflections).to.equal(false);
            expect(lit.useSceneAmbient).to.equal(false);
            expect(lit.reflectionSource).to.equal(REFLECTIONSRC_CUBEMAP);
            expect(lit.ambientSource).to.equal(AMBIENTSRC_CONSTANT);

            // an atlas lights the material through its own sky, with the cubemap reflected sharp
            material.envAtlas = envTexture('materialAtlas');
            lit = resolve(material);
            expect(lit.reflectionSource).to.equal(REFLECTIONSRC_SKY);
            expect(lit.ambientSource).to.equal(AMBIENTSRC_SKY);
            expect(lit.useSceneReflections).to.equal(false);
            expect(lit.useSceneAmbient).to.equal(false);
            expect(lit.reflectionSky).to.equal(material._getEnvironment().sky);
            expect(lit.ambientSky).to.equal(lit.reflectionSky);
            expect(lit.reflectionSky).to.not.equal(environmentSky);
            expect(lit.reflectionSky.skyCubemap).to.equal(material.cubeMap);
        });

        it('includes the shader of the sky of the material in the shader key', function () {
            const material = new StandardMaterial();
            material.envAtlas = envTexture('materialAtlas');
            const key = standard.generateKey(resolveOptions(material));

            // the cubemap blended into the reflections changes the shader of the sky
            material.cubeMap = envTexture('materialCubemap');
            expect(standard.generateKey(resolveOptions(material))).to.not.equal(key);
            material.cubeMap = null;
            expect(standard.generateKey(resolveOptions(material))).to.equal(key);
        });

        it('publishes the planar reflection with its matrix', function () {
            const material = new StandardMaterial();
            const map = { name: 'planar', encoding: 'linear' };
            material.planarReflectionMap = map;
            material.planarReflectionMatrix = new Mat4().setTranslate(1, 2, 3);
            material.update();
            material.updateUniforms(null, scene);
            expect(material.getParameter('texture_planarReflectionMap').data).to.equal(map);
            expect(material.getParameter('planarReflectionMatrix').data).to.equal(material.planarReflectionMatrix.data);
            expect(material.planarReflectionMatrix.getTranslation().equals(new Vec3(1, 2, 3))).to.equal(true);

            material.planarReflectionMap = null;
            material.update();
            material.updateUniforms(null, scene);
            expect(material.getParameter('texture_planarReflectionMap')).to.be.undefined;
            expect(material.getParameter('planarReflectionMatrix')).to.be.undefined;
        });

        it('replaces only the reflections with a planar reflection', function () {
            const material = new StandardMaterial();
            material.planarReflectionMap = { name: 'planar', encoding: 'linear' };

            // the ambient lighting keeps using the scene environment
            let lit = resolve(material);
            expect(lit.reflectionSource).to.equal(REFLECTIONSRC_PLANAR);
            expect(lit.reflectionEncoding).to.equal('linear');
            expect(lit.ambientSource).to.equal(AMBIENTSRC_SKY);
            expect(lit.ambientSky).to.equal(environmentSky);
            expect(lit.reflectionSky).to.equal(null);
            expect(lit.useSceneAmbient).to.equal(true);
            expect(lit.useSceneReflections).to.equal(false);

            // or the environment of the material
            material.envAtlas = envTexture('materialAtlas');
            lit = resolve(material);
            expect(lit.reflectionSource).to.equal(REFLECTIONSRC_PLANAR);
            expect(lit.ambientSource).to.equal(AMBIENTSRC_SKY);
            expect(lit.ambientSky).to.equal(material._getEnvironment().sky);
            expect(lit.useSceneAmbient).to.equal(false);

            // or none at all
            material.envAtlas = null;
            material.useSkybox = false;
            lit = resolve(material);
            expect(lit.reflectionSource).to.equal(REFLECTIONSRC_PLANAR);
            expect(lit.ambientSource).to.equal(AMBIENTSRC_CONSTANT);
            expect(lit.useSceneAmbient).to.equal(false);
            expect(lit.useSpecular).to.equal(true);
        });

        it('refracts the scene color only with a planar reflection', function () {
            const material = new StandardMaterial();
            material.refraction = 0.5;
            expect(resolve(material).useRefraction).to.equal(true);

            material.planarReflectionMap = { name: 'planar', encoding: 'linear' };
            expect(resolve(material).useRefraction).to.equal(false);

            material.useDynamicRefraction = true;
            expect(resolve(material).useRefraction).to.equal(true);
        });

        it('includes the environment ownership in the shader key', function () {
            // of the reflections and of the ambient light, each on its own
            const keys = [[false, false], [true, false], [false, true], [true, true]].map(([reflections, ambient]) => {
                const options = new StandardMaterialOptions();
                options.litOptions.useSceneReflections = reflections;
                options.litOptions.useSceneAmbient = ambient;
                return standard.generateKey(options);
            });
            expect(new Set(keys).size).to.equal(4);
        });
    });

    describe('roughness', function () {

        it('recompiles the shader when the map starts to be read as gloss', function () {
            const material = new StandardMaterial();
            material.update();
            material._dirtyShader = false;
            material.roughnessFromGloss = true;
            expect(material._dirtyShader).to.equal(true);
        });

        describe('deprecated gloss without featureLegacyMaterials', function () {

            it('ignores the gloss, and points at the roughness and at the feature', function () {
                Debug._loggedMessages.clear();
                const errorStub = stub(console, 'error');
                const material = new StandardMaterial();
                material.gloss = 0.6;
                const gloss = material.sheenGlossInvert;
                errorStub.restore();

                expect(material.roughness).to.equal(0.75);
                expect(gloss).to.equal(undefined);
                expect(errorStub.callCount).to.equal(2);
                expect(errorStub.firstCall.args[0]).to.equal('StandardMaterial#gloss is deprecated and ignored. Use StandardMaterial#roughness instead, which is inverted: roughness = 1 - gloss, or 2 - gloss with roughnessFromGloss when a gloss map or vertex colors are used. Or add featureLegacyMaterials to AppOptions#features to keep using the gloss API.');
                expect(errorStub.secondCall.args[0]).to.equal('StandardMaterial#sheenGlossInvert is deprecated and ignored. A sheenRoughnessMap is read as roughness by default, as sheenGlossInvert = true did. Set StandardMaterial#sheenRoughnessFromGloss = true only for a map that holds gloss. Or add featureLegacyMaterials to AppOptions#features to keep using the gloss API.');
            });

            it('describes how to replace each gloss property', function () {
                expect(glossReplacement('shininess')).to.equal('Use StandardMaterial#roughness instead, which is inverted: roughness = 1 - shininess / 100.');
                expect(glossReplacement('clearCoatGlossiness')).to.contain('clearCoatRoughness = 1 - clearCoatGlossiness');
                expect(glossReplacement('glossMap')).to.equal('Use StandardMaterial#roughnessMap instead, with roughnessFromGloss = true if it holds gloss.');
                expect(glossReplacement('glossMapVertexColor')).to.equal('Use StandardMaterial#roughnessVertexColor instead, with roughnessFromGloss = true if it holds gloss.');
                expect(glossReplacement('sheenGlossMapTiling')).to.equal('Use StandardMaterial#sheenRoughnessMapTiling instead.');
            });
        });

        describe('deprecated gloss', function () {

            useLegacyMaterials();

            const map = () => ({ type: 0, format: 0 });

            it('reads the defaults as the old gloss defaults', function () {
                const material = new StandardMaterial();
                expect(material.gloss).to.equal(0.25);
                expect(material.clearCoatGloss).to.equal(1);
                expect(material.sheenGloss).to.equal(0);
                expect(material.glossInvert).to.equal(false);
            });

            it('converts a gloss without a map to roughness', function () {
                const material = new StandardMaterial();
                material.gloss = 0.6;
                expect(material.roughness).to.be.closeTo(0.4, 1e-6);
                expect(material.roughnessFromGloss).to.equal(false);
                expect(material.gloss).to.be.closeTo(0.6, 1e-6);
            });

            it('converts a gloss map to a roughness map read as gloss, in either order', function () {
                const texture = map();
                for (const mapFirst of [false, true]) {
                    const material = new StandardMaterial();
                    if (mapFirst) {
                        material.clearCoatGlossMap = texture;
                        material.clearCoatGloss = 0.6;
                    } else {
                        material.clearCoatGloss = 0.6;
                        material.clearCoatGlossMap = texture;
                    }
                    expect(material.clearCoatRoughnessMap).to.equal(texture);
                    expect(material.clearCoatRoughness, `map first ${mapFirst}`).to.be.closeTo(1.4, 1e-6);
                    expect(material.clearCoatRoughnessFromGloss).to.equal(true);
                    expect(material.clearCoatGloss).to.be.closeTo(0.6, 1e-6);
                }
            });

            it('converts gloss vertex colors like a gloss map', function () {
                const material = new StandardMaterial();
                material.sheenGloss = 0.5;
                material.sheenGlossVertexColor = true;
                expect(material.sheenRoughnessVertexColor).to.equal(true);
                expect(material.sheenRoughness).to.be.closeTo(1.5, 1e-6);
                expect(material.sheenRoughnessFromGloss).to.equal(true);
            });

            it('treats an inverted gloss as roughness', function () {
                const material = new StandardMaterial();
                material.glossInvert = true;
                material.gloss = 0.3;
                material.glossMap = map();
                expect(material.roughness).to.equal(0.3);
                expect(material.roughnessFromGloss).to.equal(false);
                expect(material.gloss).to.equal(0.3);
            });

            it('keeps the gloss value when the invert flag changes', function () {
                const material = new StandardMaterial();
                material.gloss = 0.3;
                material.glossInvert = true;
                expect(material.roughness).to.be.closeTo(0.3, 1e-6);
                material.glossInvert = false;
                expect(material.roughness).to.be.closeTo(0.7, 1e-6);
            });

            it('copies the invert flag', function () {
                const material = new StandardMaterial();
                material.sheenGlossInvert = true;
                const clone = material.clone();
                expect(clone.sheenGlossInvert).to.equal(true);
                expect(clone.glossInvert).to.equal(false);
            });

            it('renames the map settings', function () {
                const material = new StandardMaterial();
                material.glossMapChannel = 'a';
                material.glossMapUv = 1;
                material.glossVertexColorChannel = 'b';
                expect(material.roughnessMapChannel).to.equal('a');
                expect(material.roughnessMapUv).to.equal(1);
                expect(material.roughnessVertexColorChannel).to.equal('b');
            });

            it('converts the shininess', function () {
                const material = new StandardMaterial();
                material.shininess = 40;
                expect(material.roughness).to.be.closeTo(0.6, 1e-6);
                expect(material.shininess).to.be.closeTo(40, 1e-6);
            });

            it('converts the old gloss names', function () {
                const material = new StandardMaterial();
                material.clearCoatGlossiness = 0.8;
                material.sheenGlossiness = 0.2;
                material.glossMapVertexColor = true;
                expect(material.clearCoatRoughness).to.be.closeTo(0.2, 1e-6);
                expect(material.sheenRoughness).to.be.closeTo(0.8, 1e-6);
                expect(material.roughnessVertexColor).to.equal(true);
            });
        });
    });

    describe('shader generation', function () {

        it('includes dual-source blending usage in the shader key', function () {
            const options = new StandardMaterialOptions();
            const regularKey = standard.generateKey(options);

            options.useDualSourceBlending = true;
            const dualSourceKey = standard.generateKey(options);

            expect(dualSourceKey).to.not.equal(regularKey);
        });

        it('applies the specular constant only when specular color is used', function () {
            const options = new StandardMaterialOptions();
            options.useSpecularColor = true;
            options.litOptions.useSpecular = true;
            const defines = new Map();

            standard.prepareFragmentDefines(options, defines, { isForward: true });

            expect(defines.has('STD_SPECULAR_CONSTANT')).to.equal(true);
        });

        it('does not apply the specular constant to the reflection-only path', function () {
            const options = new StandardMaterialOptions();
            options.useSpecularColor = true;
            options.litOptions.useSpecular = false;
            const defines = new Map();

            standard.prepareFragmentDefines(options, defines, { isForward: true });

            expect(defines.has('STD_SPECULAR_CONSTANT')).to.equal(false);
        });

    });

    describe('material asset', function () {

        it('accepts the diffuse transmission and its maps', function () {
            // without the parameter registry entries the validator rejects the whole material
            const validator = new StandardMaterialValidator();
            const data = {
                diffuseTransmission: 0.5,
                diffuseTransmissionMapChannel: 'a',
                diffuseTransmissionColor: [1, 0.5, 0.25],
                diffuseTransmissionColorMapUv: 1
            };
            validator.validate(data);
            expect(validator.valid).to.equal(true);

            const material = new StandardMaterial();
            new JsonStandardMaterialParser().initialize(material, data);
            expect(material.diffuseTransmission).to.equal(0.5);
            expect(material.diffuseTransmissionMapChannel).to.equal('a');
            expect(material.diffuseTransmissionColor.equals(new Color(1, 0.5, 0.25))).to.equal(true);
            expect(material.diffuseTransmissionColorMapUv).to.equal(1);
        });

        describe('gloss data without featureLegacyMaterials', function () {

            it('keeps the gloss properties, and points at the roughness and at the feature', function () {
                Debug._loggedMessages.clear();
                const errorStub = stub(console, 'error');
                const data = new JsonStandardMaterialParser().migrate({ gloss: 0.6, glossMap: 12 });
                errorStub.restore();

                expect(data).to.deep.equal({ gloss: 0.6, glossMap: 12 });
                expect(errorStub.calledOnce).to.equal(true);
                expect(errorStub.firstCall.args[0]).to.equal('Material data has the deprecated gloss property gloss, which is ignored. Save the material with the roughness properties instead, or add featureLegacyMaterials to AppOptions#features to convert the gloss properties on load.');
            });
        });

        describe('gloss migration', function () {

            useLegacyMaterials();

            const migrate = data => new JsonStandardMaterialParser().migrate(data);

            it('converts a gloss without a map to roughness', function () {
                const data = migrate({ gloss: 0.6, glossMapChannel: 'r', glossMapTiling: [1, 1] });
                expect(data.roughness).to.be.closeTo(0.4, 1e-6);
                expect(data.roughnessFromGloss).to.equal(false);
                expect(data.roughnessMapChannel).to.equal('r');
                expect(data.roughnessMapTiling).to.deep.equal([1, 1]);
                expect(Object.keys(data).filter(key => key.startsWith('gloss'))).to.deep.equal([]);
            });

            it('converts a gloss map to a roughness map read as gloss', function () {
                const data = migrate({ gloss: 0.6, glossMap: 12, glossMapChannel: 'a', glossMapUv: 1 });
                expect(data.roughness).to.be.closeTo(1.4, 1e-6);
                expect(data.roughnessFromGloss).to.equal(true);
                expect(data.roughnessMap).to.equal(12);
                expect(data.roughnessMapChannel).to.equal('a');
                expect(data.roughnessMapUv).to.equal(1);
            });

            it('converts gloss vertex colors to roughness vertex colors read as gloss', function () {
                const data = migrate({ gloss: 1, glossVertexColor: true, glossVertexColorChannel: 'b' });
                expect(data.roughness).to.equal(1);
                expect(data.roughnessFromGloss).to.equal(true);
                expect(data.roughnessVertexColor).to.equal(true);
                expect(data.roughnessVertexColorChannel).to.equal('b');
            });

            it('keeps an inverted gloss, which holds roughness', function () {
                const data = migrate({ clearCoatGloss: 0.3, clearCoatGlossInvert: true, clearCoatGlossMap: 4 });
                expect(data.clearCoatRoughness).to.equal(0.3);
                expect(data.clearCoatRoughnessFromGloss).to.equal(false);
                expect(data.clearCoatRoughnessMap).to.equal(4);
            });

            it('uses the gloss default of each family when only its map settings were saved', function () {
                const data = migrate({ glossMapChannel: 'g', clearCoatGlossMapChannel: 'g', sheenGlossMapChannel: 'g' });
                expect(data.roughness).to.equal(0.75);
                expect(data.clearCoatRoughness).to.equal(0);
                expect(data.sheenRoughness).to.equal(1);
            });

            it('converts the shininess of old data', function () {
                const data = migrate({ shininess: 40 });
                expect(data.roughness).to.be.closeTo(0.6, 1e-6);
                expect(data).to.not.have.property('shininess');
            });

            it('converts the old gloss names', function () {
                const data = migrate({ clearCoatGlossiness: 0.8, sheenGlossiness: 0.2, glossMapVertexColor: true });
                expect(data.clearCoatRoughness).to.be.closeTo(0.2, 1e-6);
                expect(data.sheenRoughness).to.be.closeTo(0.8, 1e-6);
                expect(data.roughnessVertexColor).to.equal(true);
            });

            it('drops the gloss of data that has the roughness', function () {
                const data = migrate({ roughness: 0.2, gloss: 0.9, glossInvert: true });
                expect(data.roughness).to.equal(0.2);
                expect(data).to.not.have.property('gloss');
                expect(data).to.not.have.property('glossInvert');
            });

            it('initializes a material from migrated data', function () {
                const material = new JsonStandardMaterialParser().parse({ gloss: 0.6, sheenGloss: 0.25 });
                expect(material.roughness).to.be.closeTo(0.4, 1e-6);
                expect(material.sheenRoughness).to.equal(0.75);
            });
        });

    });

});
