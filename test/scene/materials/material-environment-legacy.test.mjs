import { expect } from 'chai';
import { stub } from 'sinon';

import { Debug } from '../../../src/core/debug.js';
import { Quat } from '../../../src/core/math/quat.js';
import { Vec3 } from '../../../src/core/math/vec3.js';
import { BoundingBox } from '../../../src/core/shape/bounding-box.js';
import { CameraShaderParams } from '../../../src/scene/camera-shader-params.js';
import {
    AMBIENTSRC_NONE, AMBIENTSRC_SKY, CUBEPROJ_BOX, CUBEPROJ_NONE, REFLECTIONSRC_NONE, REFLECTIONSRC_SKY,
    SHADER_FORWARD
} from '../../../src/scene/constants.js';
import { LightList } from '../../../src/scene/lighting/light-list.js';
import { LitMaterialOptionsBuilder } from '../../../src/scene/materials/lit-material-options-builder.js';
import { LitMaterial } from '../../../src/scene/materials/lit-material.js';
import { environmentReplacement, legacyEnvironmentProperties } from '../../../src/scene/materials/material-environment-legacy-hints.js';
import { StandardMaterialOptions } from '../../../src/scene/materials/standard-material-options.js';
import { StandardMaterial } from '../../../src/scene/materials/standard-material.js';
import { ConstantSky } from '../../../src/scene/sky/constant-sky.js';
import { Environment } from '../../../src/scene/sky/environment.js';
import { ImageSky } from '../../../src/scene/sky/image-sky.js';
import { useLegacyMaterials } from '../../legacy-materials.mjs';

describe('Environment properties of engine V2', function () {

    describe('without featureLegacyMaterials', function () {

        const errors = (use) => {
            Debug._loggedMessages.clear();
            const errorStub = stub(console, 'error');
            use();
            errorStub.restore();
            return errorStub.args.map(([message]) => message);
        };

        it('are ignored, and point at the replacement and at the feature', function () {
            const material = new StandardMaterial();
            const messages = errors(() => {
                material.envAtlas = { encoding: 'rgbp' };
                expect(material.cubeMap).to.equal(undefined);
            });
            expect(material.environment).to.equal(null);
            expect(messages).to.deep.equal([
                'StandardMaterial#envAtlas is deprecated and ignored. Assign an Environment with an ImageSky, with the texture as its envLighting, to the environment of the material instead. Or add featureLegacyMaterials to AppOptions#features to keep using the environment API.',
                'StandardMaterial#cubeMap is deprecated and ignored. Assign an Environment with an ImageSky, with the texture as its skyCubemap and its prefiltered lighting as its envLighting, to the environment of the material instead. Or add featureLegacyMaterials to AppOptions#features to keep using the environment API.'
            ]);
        });

        it('are ignored on a LitMaterial', function () {
            const material = new LitMaterial();
            const messages = errors(() => {
                material.useSkybox = false;
                material.ambientSH = new Float32Array(27);
            });
            expect(material.useEnvironment).to.equal(true);
            expect(messages).to.have.lengthOf(2);
            expect(messages[0]).to.equal('LitMaterial#useSkybox is deprecated and ignored. Use useEnvironment instead, which also turns off the environment of the material. Or add featureLegacyMaterials to AppOptions#features to keep using the environment API.');
        });

        it('have a replacement each', function () {
            for (const name of legacyEnvironmentProperties) {
                expect(environmentReplacement(name), name).to.match(/instead[.,]/);
            }
        });
    });

    describe('with featureLegacyMaterials', function () {

        useLegacyMaterials();

        const texture = (encoding = 'rgbm') => ({ encoding });
        const sceneSky = new ImageSky({ envLighting: texture() });
        const scene = { environment: new Environment(), physicalUnits: false };
        scene.environment.sky = sceneSky;

        const build = (material) => {
            const litOptions = {};
            LitMaterialOptionsBuilder.updateEnvOptions(litOptions, material, scene, {});
            return litOptions;
        };

        const value = (material, name) => material.getParameter(name)?.data;

        const box = (center = Vec3.ZERO) => new BoundingBox(center.clone(), new Vec3(1, 2, 4));

        let material;

        beforeEach(function () {
            Debug._loggedMessages.clear();
            stub(console, 'warn');
            material = new StandardMaterial();
        });

        afterEach(function () {
            console.warn.restore();
        });

        it('have the defaults of engine V2, and no environment', function () {
            for (const name of ['envAtlas', 'cubeMap', 'sphereMap', 'ambientSH', 'cubeMapProjectionBox']) {
                expect(material[name], name).to.equal(null);
            }
            expect(material.cubeMapProjection).to.equal(CUBEPROJ_NONE);
            expect(material.useSkybox).to.equal(true);
            expect(material.environment).to.equal(null);
        });

        it('report how to replace them, when they are not at their default', function () {
            material.sphereMap = null;
            material.useSkybox = true;
            expect(material.envAtlas).to.equal(null);
            expect(console.warn.called).to.equal(false);
            material.sphereMap = texture();
            expect(console.warn.firstCall.args[0]).to.contain('StandardMaterial#sphereMap is deprecated. Assign an Environment with a SphereMapSky');
        });

        it('set the environment of the material, and remove it with the last one', function () {
            const atlas = texture();
            const cubemap = texture();
            material.envAtlas = atlas;
            material.cubeMap = cubemap;
            const { environment } = material;
            expect(environment.sky.envLighting).to.equal(atlas);
            expect(environment.sky.skyCubemap).to.equal(cubemap);
            expect(material.envAtlas).to.equal(atlas);
            expect(material.cubeMap).to.equal(cubemap);

            // the brightness and the rotation are kept when a property changes
            environment.intensity = 3;
            environment.rotation = new Quat().setFromEulerAngles(0, 90, 0);
            material.envAtlas = null;
            expect(material.environment.intensity).to.equal(3);
            expect(material.environment.rotation.equals(environment.rotation)).to.equal(true);
            material.cubeMap = undefined;
            expect(material.environment).to.equal(null);
            expect(material.cubeMap).to.equal(null);
        });

        it('replace another environment of the material, and are replaced by it, whichever is set last', function () {
            const native = new Environment();
            native.sky = new ConstantSky();
            material.environment = native;

            // the defaults leave it alone
            for (const name of ['envAtlas', 'cubeMap', 'sphereMap', 'ambientSH', 'cubeMapProjectionBox']) {
                material[name] = null;
            }
            material.cubeMapProjection = CUBEPROJ_NONE;
            expect(material.environment).to.equal(native);

            material.envAtlas = texture();
            expect(material.environment).to.not.equal(native);
            material.environment = native;
            expect(material.envAtlas).to.equal(null);
            expect(build(material).ambientSky).to.equal(native.sky);
        });

        it('use the atlas and the cubemap before the sphere map', function () {
            const atlas = texture();
            const cubemap = texture();
            const sphere = texture();
            material.sphereMap = sphere;
            expect(build(material).reflectionSky.texture).to.equal(sphere);
            material.cubeMap = cubemap;
            expect(build(material).reflectionSky.skyCubemap).to.equal(cubemap);
            material.envAtlas = atlas;
            const lit = build(material);
            expect(lit.reflectionSky.envLighting).to.equal(atlas);
            expect(lit.ambientSky).to.equal(lit.reflectionSky);
        });

        it('turn off the scene environment with a cubemap or a sphere map, also for the ambient light', function () {
            for (const name of ['cubeMap', 'sphereMap']) {
                material = new StandardMaterial();
                material[name] = texture();
                const lit = build(material);
                expect(lit.reflectionSource, name).to.equal(REFLECTIONSRC_SKY);
                expect(lit.useSceneReflections, name).to.equal(false);
                expect(lit.ambientSource, name).to.equal(AMBIENTSRC_NONE);
            }
        });

        it('make the material specular with a cubemap or a sphere map', function () {
            const isSpecular = () => {
                const options = new StandardMaterialOptions();
                material.shaderOptBuilder.updateRef(options, scene, new CameraShaderParams(), material, 0, SHADER_FORWARD, new LightList());
                return options.litOptions.useSpecular;
            };
            for (const name of ['envAtlas', 'cubeMap', 'sphereMap']) {
                material = new StandardMaterial();
                material[name] = texture();
                expect(isSpecular(), name).to.equal(name !== 'envAtlas');
            }
        });

        it('replace only the ambient light with spherical harmonics', function () {
            const coefficients = new Float32Array(27);
            material.ambientSH = coefficients;
            let lit = build(material);
            expect(lit.ambientSky.coefficients).to.equal(coefficients);
            expect(lit.useSceneAmbient).to.equal(false);
            expect(lit.reflectionSky).to.equal(sceneSky);
            expect(lit.useSceneReflections).to.equal(true);

            // they are not reflected, unlike the ShSky of an environment
            scene.environment.sky = null;
            lit = build(material);
            expect(lit.reflectionSource).to.equal(REFLECTIONSRC_NONE);
            expect(lit.reflectionSky).to.equal(null);
            expect(lit.ambientSky.coefficients).to.equal(coefficients);
            scene.environment.sky = sceneSky;

            // next to an own atlas, both skies set their values
            const atlas = texture();
            material.envAtlas = atlas;
            lit = build(material);
            expect(lit.ambientSky.coefficients).to.equal(coefficients);
            expect(lit.reflectionSky.envLighting).to.equal(atlas);
            material.updateUniforms(null, scene);
            expect(value(material, 'material_envAtlas')).to.equal(atlas);
            expect(value(material, 'material_sh[0]') ?? value(material, 'material_sh')).to.not.equal(undefined);
        });

        it('keep the ambient color of the scene with a cubemap or a sphere map', function () {
            const ambientSky = new ConstantSky();
            scene.environment.sky = ambientSky;
            for (const name of ['cubeMap', 'sphereMap']) {
                material[name] = texture();
                const options = build(material);
                expect(options.ambientSky, name).to.equal(ambientSky);
                expect(options.useSceneAmbient, name).to.equal(true);
                expect(options.reflectionSky, name).to.equal(material.environment.sky);
                material[name] = null;
            }
            scene.environment.sky = sceneSky;
        });

        it('turn off only the scene environment with useSkybox', function () {
            material.useSkybox = false;
            expect(material.useSkybox).to.equal(false);
            expect(material.useEnvironment).to.equal(false);
            let lit = build(material);
            expect(lit.reflectionSource).to.equal(REFLECTIONSRC_NONE);
            expect(lit.ambientSource).to.equal(AMBIENTSRC_NONE);

            // the own environment is used, without what the scene would add
            material.ambientSH = new Float32Array(27);
            expect(material.useSkybox).to.equal(false);
            expect(material.useEnvironment).to.equal(true);
            lit = build(material);
            expect(lit.ambientSource).to.equal(AMBIENTSRC_SKY);
            expect(lit.useSceneReflections).to.equal(false);

            material.ambientSH = null;
            expect(material.useEnvironment).to.equal(false);
            material.useSkybox = true;
            expect(material.useEnvironment).to.equal(true);
            expect(build(material).reflectionSky).to.equal(sceneSky);
        });

        it('project the own reflections, and those of the scene', function () {
            material.cubeMapProjection = CUBEPROJ_BOX;
            expect(build(material).useEnvironmentBox, 'without a box').to.equal(false);

            const source = box(new Vec3(1, 0, 0));
            material.cubeMapProjectionBox = source;
            expect(material.cubeMapProjectionBox).to.not.equal(source);
            for (const atlas of [null, texture()]) {
                material.envAtlas = atlas;
                const lit = build(material);
                expect(lit.useSceneReflections).to.equal(!atlas);
                expect(lit.useEnvironmentBox).to.equal(true);
                expect(lit.useSceneBox).to.equal(false);
                material.updateUniforms(null, scene);
                expect(Array.from(value(material, 'material_environmentBoxCenter'))).to.deep.equal([1, 0, 0]);
            }

            // the box can be changed in place
            material.cubeMapProjectionBox.center.set(0, 5, 0);
            material.updateUniforms(null, scene);
            expect(Array.from(value(material, 'material_environmentBoxCenter'))).to.deep.equal([0, 5, 0]);

            // a sphere map is not projected
            material.envAtlas = null;
            material.sphereMap = texture();
            expect(build(material).useEnvironmentBox).to.equal(false);
        });

        it('rebuild the shaders only when they change', function () {
            const rebuilt = (change) => {
                material.update();
                material.variants.set(1, {});
                change();
                material.update();
                return material.variants.size === 0;
            };
            const set = (name, newValue) => rebuilt(() => {
                material[name] = newValue;
            });

            for (const name of ['envAtlas', 'cubeMap', 'sphereMap']) {
                expect(set(name, texture()), `${name} added`).to.equal(true);
                expect(set(name, texture()), `${name} replaced`).to.equal(false);
                expect(set(name, texture('rgbp')), `${name} with another encoding`).to.equal(true);
                expect(set(name, null), `${name} removed`).to.equal(true);
            }
            expect(set('ambientSH', new Float32Array(27)), 'harmonics added').to.equal(true);
            expect(set('ambientSH', new Float32Array(27)), 'harmonics replaced').to.equal(false);
            expect(set('ambientSH', null), 'harmonics removed').to.equal(true);
            expect(set('useSkybox', false), 'useSkybox').to.equal(true);
            expect(set('useSkybox', true), 'useSkybox').to.equal(true);

            material.cubeMapProjection = CUBEPROJ_BOX;
            expect(set('cubeMapProjectionBox', box()), 'box added').to.equal(true);
            expect(set('cubeMapProjectionBox', box(Vec3.ONE)), 'box replaced').to.equal(false);
        });

        it('are separate on the clones of a material', function () {
            const atlas = texture();
            material.envAtlas = atlas;
            material.cubeMapProjection = CUBEPROJ_BOX;
            material.cubeMapProjectionBox = box();
            material.useSkybox = false;

            // the environment is shared until one of them changes
            const clone = material.clone();
            expect(clone.environment).to.equal(material.environment);
            expect(clone.envAtlas).to.equal(atlas);
            expect(clone.useSkybox).to.equal(false);
            clone.envAtlas = null;
            clone.cubeMapProjectionBox = box(Vec3.ONE);
            clone.useSkybox = true;
            expect(material.envAtlas).to.equal(atlas);
            expect(material.cubeMapProjectionBox.equals(box())).to.equal(true);
            expect(material.useSkybox).to.equal(false);
        });

        it('light the material with physical units as they are', function () {
            material.envAtlas = texture();
            for (const physicalUnits of [false, true]) {
                scene.physicalUnits = physicalUnits;
                material.updateUniforms(null, scene);
                expect(value(material, 'material_environmentIntensity')).to.equal(1);
            }
            scene.physicalUnits = false;
        });

        it('are defined on a LitMaterial, those it had', function () {
            const lit = new LitMaterial();
            lit.useSkybox = false;
            expect(build(lit).reflectionSource).to.equal(REFLECTIONSRC_NONE);
            lit.ambientSH = new Float32Array(27);
            expect(build(lit).ambientSource).to.equal(AMBIENTSRC_SKY);
            expect(build(lit).reflectionSource).to.equal(REFLECTIONSRC_NONE);
            expect('cubeMap' in lit).to.equal(false);
        });
    });
});
