import { expect } from 'chai';

import { Color } from '../../../src/core/math/color.js';
import { Mat4 } from '../../../src/core/math/mat4.js';
import { Quat } from '../../../src/core/math/quat.js';
import { Vec3 } from '../../../src/core/math/vec3.js';
import { BoundingBox } from '../../../src/core/shape/bounding-box.js';
import { OrientedBox } from '../../../src/core/shape/oriented-box.js';
import { Texture } from '../../../src/platform/graphics/texture.js';
import {
    AMBIENTSRC_AMBIENTSH, AMBIENTSRC_CONSTANT, AMBIENTSRC_SKY, CUBEPROJ_BOX, CUBEPROJ_NONE,
    REFLECTIONSRC_CUBEMAP, REFLECTIONSRC_NONE, REFLECTIONSRC_PLANAR, REFLECTIONSRC_SKY, SKYTYPE_BOX
} from '../../../src/scene/constants.js';
import { LitMaterialOptionsBuilder } from '../../../src/scene/materials/lit-material-options-builder.js';
import { LitMaterial } from '../../../src/scene/materials/lit-material.js';
import { StandardMaterial } from '../../../src/scene/materials/standard-material.js';
import { LegacySky } from '../../../src/scene/scene-legacy.js';
import { ConstantSky } from '../../../src/scene/sky/constant-sky.js';
import { Environment } from '../../../src/scene/sky/environment.js';
import { HemisphereSky } from '../../../src/scene/sky/hemisphere-sky.js';
import { ImageSky } from '../../../src/scene/sky/image-sky.js';
import { ShSky } from '../../../src/scene/sky/sh-sky.js';
import { SphereMapSky } from '../../../src/scene/sky/sphere-map-sky.js';
import { createApp } from '../../app.mjs';
import { jsdomSetup, jsdomTeardown } from '../../jsdom.mjs';

describe('Material environment', function () {

    const texture = { encoding: 'srgb' };
    const cameraShaderParams = { sceneTextures: [] };

    const createEnvironment = (sky) => {
        const environment = new Environment();
        environment.sky = sky;
        return environment;
    };

    const createImageSky = () => new ImageSky({ envLighting: { encoding: 'srgb' } });

    const createScene = sky => ({ environment: createEnvironment(sky), physicalUnits: false });

    const value = (material, name) => material.getParameter(name)?.data;

    // the materials with an environment, and how the options of their shaders are built
    const materials = {
        StandardMaterial: {
            create: () => new StandardMaterial(),
            build: (material, scene) => {
                const options = { litOptions: {}, defines: new Map() };
                material.shaderOptBuilder._updateEnvOptions(options, material, scene, cameraShaderParams);
                return options.litOptions;
            }
        },
        LitMaterial: {
            create: () => new LitMaterial(),
            build: (material, scene) => {
                const litOptions = {};
                LitMaterialOptionsBuilder.updateEnvOptions(litOptions, material, scene, cameraShaderParams);
                return litOptions;
            }
        }
    };

    Object.entries(materials).forEach(([name, { create, build }]) => {
        describe(name, function () {

            let material;
            let scene;
            let sceneSky;

            beforeEach(function () {
                material = create();
                sceneSky = new HemisphereSky();
                scene = createScene(sceneSky);
            });

            it('is lit by the scene without an environment, or one without a sky', function () {
                expect(material.environment).to.equal(null);
                for (const environment of [null, new Environment()]) {
                    material.environment = environment;
                    const lit = build(material, scene);
                    expect(lit.reflectionSky).to.equal(sceneSky);
                    expect(lit.ambientSky).to.equal(sceneSky);
                    expect(lit.useSceneReflections).to.equal(true);
                    expect(lit.useSceneAmbient).to.equal(true);
                }
            });

            it('is lit by its environment alone when that provides everything', function () {
                const sky = createImageSky();
                material.environment = createEnvironment(sky);
                const lit = build(material, scene);
                expect(lit.reflectionSource).to.equal(REFLECTIONSRC_SKY);
                expect(lit.ambientSource).to.equal(AMBIENTSRC_SKY);
                expect(lit.reflectionSky).to.equal(sky);
                expect(lit.ambientSky).to.equal(sky);
                expect(lit.useSceneReflections).to.equal(false);
                expect(lit.useSceneAmbient).to.equal(false);
            });

            it('takes from the scene what its environment does not provide', function () {
                const sky = new ShSky(new Float32Array(27));
                material.environment = createEnvironment(sky);
                const lit = build(material, scene);
                expect(lit.ambientSky).to.equal(sky);
                expect(lit.useSceneAmbient).to.equal(false);
                expect(lit.reflectionSky).to.equal(sceneSky);
                expect(lit.useSceneReflections).to.equal(true);
            });

            it('takes the ambient light from the scene when its sky only provides reflections', function () {
                const sky = new SphereMapSky(texture);
                material.environment = createEnvironment(sky);
                const lit = build(material, scene);
                expect(lit.reflectionSky).to.equal(sky);
                expect(lit.useSceneReflections).to.equal(false);
                expect(lit.ambientSky).to.equal(sceneSky);
                expect(lit.useSceneAmbient).to.equal(true);
            });

            it('takes nothing from the scene when it does not use it', function () {
                material.useSkybox = false;
                const sky = new ShSky(new Float32Array(27));
                material.environment = createEnvironment(sky);
                let lit = build(material, scene);
                expect(lit.ambientSky).to.equal(sky);
                expect(lit.reflectionSky).to.equal(sky);
                expect(lit.useSceneAmbient).to.equal(false);
                expect(lit.useSceneReflections).to.equal(false);

                material.environment = null;
                lit = build(material, scene);
                expect(lit.ambientSource).to.equal(AMBIENTSRC_CONSTANT);
                expect(lit.reflectionSource).to.equal(REFLECTIONSRC_NONE);
            });

            it('reflects its own sky without detail only when the scene provides no reflections', function () {
                const simple = [new ConstantSky(), new HemisphereSky(), new ShSky(new Float32Array(27))];
                const image = createImageSky();
                for (const own of simple) {
                    material.environment = createEnvironment(own);

                    // the sky of the scene is reflected, with or without detail
                    for (const sky of [image, ...simple]) {
                        const lit = build(material, createScene(sky));
                        expect(lit.ambientSky).to.equal(own);
                        expect(lit.useSceneAmbient).to.equal(false);
                        expect(lit.reflectionSky).to.equal(sky);
                        expect(lit.useSceneReflections).to.equal(true);
                    }

                    // so is the skybox of the V2 API without an atlas
                    const legacySky = new LegacySky({ skyCubemap: { encoding: 'srgb' } });
                    let lit = build(material, createScene(legacySky));
                    expect(lit.reflectionSource).to.equal(REFLECTIONSRC_CUBEMAP);
                    expect(lit.useSceneReflections).to.equal(true);
                    expect(lit.ambientSky).to.equal(own);

                    // a scene without a sky, or with one which only draws, provides none
                    for (const sky of [null, new ImageSky({ skyCubemap: { encoding: 'srgb' } })]) {
                        lit = build(material, createScene(sky));
                        expect(lit.reflectionSky).to.equal(own);
                        expect(lit.ambientSky).to.equal(own);
                        expect(lit.useSceneReflections).to.equal(false);
                    }
                }

                // one with detail is always reflected
                material.environment = createEnvironment(image);
                for (const sky of [createImageSky(), ...simple, null]) {
                    expect(build(material, createScene(sky)).reflectionSky).to.equal(image);
                }
            });

            it('projects the reflections by the environment they come from', function () {
                const environment = createEnvironment(createImageSky());
                material.environment = environment;

                // the box of the scene is not used for the reflections of the material
                scene.environment.projection = SKYTYPE_BOX;
                expect(build(material, scene).useEnvironmentBox).to.equal(false);

                scene.environment.projection = 'infinite';
                environment.projection = SKYTYPE_BOX;
                expect(build(material, scene).useEnvironmentBox).to.equal(true);

                // nor the box of the material for those of the scene
                environment.sky = new ShSky(new Float32Array(27));
                expect(build(material, scene).useEnvironmentBox).to.equal(false);
            });

            it('sets the values of its environment, and removes them with it', function () {
                const environment = createEnvironment(new ConstantSky(new Color(1, 1, 1)));
                environment.intensity = 0.5;
                environment.luminance = 700;
                environment.rotation = new Quat().setFromEulerAngles(0, 90, 0);
                material.environment = environment;

                material.updateUniforms(null, scene);
                expect(value(material, 'material_environmentIntensity')).to.equal(0.5);
                expect(Array.from(value(material, 'material_environmentRotation'))).to.deep.equal(Array.from(environment.rotationMatrix.data));
                expect(value(material, 'material_constant')[0]).to.be.closeTo(1, 1e-6);
                expect(value(material, 'material_environmentBoxMatrix')).to.equal(undefined);

                scene.physicalUnits = true;
                environment.projection = SKYTYPE_BOX;
                environment.projectionBox = new OrientedBox(new Mat4().setTranslate(1, 2, 3), new Vec3(2, 4, 8));
                environment.center = new Vec3(0, -0.5, 0);
                material.updateUniforms(null, scene);
                expect(value(material, 'material_environmentIntensity')).to.equal(700);
                const matrix = new Mat4();
                matrix.data.set(value(material, 'material_environmentBoxMatrix'));
                expect(matrix.transformPoint(new Vec3(3, 6, 11)).distance(Vec3.ONE)).to.be.closeTo(0, 1e-6);
                expect(Array.from(value(material, 'material_environmentBoxCenter'))).to.deep.equal([1, 0, 3]);

                material.environment = null;
                material.updateUniforms(null, scene);
                expect(Object.keys(material.parameters).filter(key => /^material_(?:environment|constant)/.test(key))).to.deep.equal([]);
            });

            it('creates its helper only when it has an environment', function () {
                material.update();
                material.updateUniforms(null, scene);
                expect(material._environmentUpdater).to.equal(null);

                // also without a call of update
                material.environment = createEnvironment(new ConstantSky());
                material.updateUniforms(null, scene);
                expect(material._environmentUpdater).to.not.equal(null);
                expect(value(material, 'material_environmentIntensity')).to.equal(1);
            });

            it('rebuilds the shaders on update only when the environment needs different code', function () {
                let rebuilds = 0;
                material.update();
                material.clearVariants = () => {
                    rebuilds++;
                };
                const rebuilt = () => {
                    rebuilds = 0;
                    material.update();
                    return rebuilds > 0;
                };

                const environment = createEnvironment(new ConstantSky());
                material.environment = environment;
                expect(rebuilt(), 'assigned').to.equal(true);
                expect(rebuilt(), 'unchanged').to.equal(false);

                environment.intensity = 2;
                environment.rotation = new Quat().setFromEulerAngles(0, 90, 0);
                environment.sky.color = new Color(1, 0, 0);
                environment.sky = new ConstantSky();
                expect(rebuilt(), 'values').to.equal(false);

                material.environment = createEnvironment(new ConstantSky());
                expect(rebuilt(), 'replaced by an alike one').to.equal(false);

                material.environment.projection = SKYTYPE_BOX;
                expect(rebuilt(), 'projection').to.equal(true);

                material.environment.sky = new HemisphereSky();
                expect(rebuilt(), 'type of the sky').to.equal(true);

                material.environment = null;
                expect(rebuilt(), 'removed').to.equal(true);
            });
        });
    });

    Object.entries(materials).forEach(([name, { create }]) => {
        describe(`Storage of the values, ${name}`, function () {

            let app;
            let device;
            let material;

            const prepare = () => material.prepareForRender(device, app.scene);

            const createTexture = (options) => {
                const result = new Texture(device, { width: 4, height: 4, ...options });
                result.impl ??= {};
                return result;
            };

            // the first floats of a uniform in the buffer of the material
            const stored = (uniform, length) => {
                const { format, storageFloat32 } = material.uniformBuffer;
                const { offset } = format.get(uniform);
                return Array.from(storageFloat32.subarray(offset, offset + length));
            };

            // the parameters of the environment set for each draw, rather than stored in the material
            const drawParameters = () => Object.keys(material.parameters).filter((key) => {
                return key.startsWith('material_') && material.getParameter(key).type === undefined;
            });

            beforeEach(function () {
                jsdomSetup();
                app = createApp();
                device = app.graphicsDevice;
                device.usesMeshBindGroups = true;
                material = create();
            });

            afterEach(function () {
                app.destroy();
                jsdomTeardown();
            });

            it('stores the values of the environment and its sky in the uniform buffer', function () {
                const environment = createEnvironment(new ConstantSky(new Color(1, 0, 0)));
                environment.intensity = 0.5;
                environment.projection = SKYTYPE_BOX;
                environment.projectionBox = new OrientedBox(new Mat4().setTranslate(1, 2, 3), new Vec3(2, 4, 8));
                material.environment = environment;
                material.update();
                prepare();

                expect(stored('material_environmentIntensity', 1)).to.deep.equal([0.5]);
                expect(stored('material_environmentRotation', 11).filter((_, i) => i % 4 !== 3)).to.deep.equal([1, 0, 0, 0, 1, 0, 0, 0, 1]);
                expect(stored('material_environmentBoxMatrix', 16)).to.deep.equal(Array.from(value(material, 'material_environmentBoxMatrix')));
                expect(stored('material_environmentBoxCenter', 3)).to.deep.equal([1, 2, 3]);
                expect(stored('material_constant', 3)).to.deep.equal([1, 0, 0]);
                expect(drawParameters()).to.deep.equal([]);

                environment.sky = new HemisphereSky({ up: new Color(0, 1, 0), down: new Color(0, 0, 1) });
                material.update();
                prepare();
                expect(stored('material_hemisphereUp', 3)).to.deep.equal([0, 1, 0]);
                expect(stored('material_hemisphereDown', 3)).to.deep.equal([0, 0, 1]);
                expect(material.uniformBuffer.format.get('material_constant')).to.equal(undefined);

                environment.sky = new ShSky(Float32Array.from({ length: 27 }, (_, i) => i));
                material.update();
                prepare();
                expect(stored('material_sh', 35).filter((_, i) => i % 4 !== 3)).to.deep.equal(Array.from({ length: 27 }, (_, i) => i));
                expect(drawParameters()).to.deep.equal([]);
            });

            it('stores the textures of its sky in the bind group', function () {
                const sky = new ImageSky({ envLighting: createTexture(), skyCubemap: createTexture({ cubemap: true }) });
                material.environment = createEnvironment(sky);
                material.update();
                prepare();

                const { format, textures } = material.uniformBufferBindGroup;
                const slot = uniform => textures[format.textureFormats.findIndex(texture => texture.name === uniform)];
                expect(slot('material_envAtlas')).to.equal(sky.envLighting);
                expect(slot('material_skybox')).to.equal(sky.skyCubemap);
                expect(drawParameters()).to.deep.equal([]);

                // another texture needs no other layout
                const { layoutVersion } = material;
                sky.envLighting = createTexture();
                material.update();
                prepare();
                expect(slot('material_envAtlas')).to.equal(sky.envLighting);
                expect(material.layoutVersion).to.equal(layoutVersion);
            });

            it('applies changes made in place on update only, in the same buffer', function () {
                const sky = new ShSky(new Float32Array(27));
                const environment = createEnvironment(sky);
                material.environment = environment;
                material.update();
                prepare();
                const { uniformBuffer } = material;
                material.variants.set(1, {});

                sky.coefficients[0] = 5;
                environment.intensity = 3;
                environment.rotation = new Quat().setFromEulerAngles(0, 180, 0);
                prepare();
                expect(stored('material_sh', 1)).to.deep.equal([0]);
                expect(stored('material_environmentIntensity', 1)).to.deep.equal([1]);
                expect(stored('material_environmentRotation', 1)).to.deep.equal([1]);

                material.update();
                prepare();
                expect(stored('material_sh', 1)).to.deep.equal([5]);
                expect(stored('material_environmentIntensity', 1)).to.deep.equal([3]);
                expect(stored('material_environmentRotation', 1)[0]).to.be.closeTo(-1, 1e-6);
                expect(material.uniformBuffer).to.equal(uniformBuffer);
                expect(material.variants.size).to.equal(1);
            });

            it('changes the layout only when the shaders change', function () {
                // records if the shaders were dropped by the update, before the layout is prepared
                const prepareNext = () => {
                    material.variants.set(1, {});
                    const { layoutVersion } = material;
                    material.update();
                    const rebuilt = material.variants.size === 0;
                    prepare();
                    return { rebuilt, layout: material.layoutVersion !== layoutVersion };
                };
                prepareNext();

                const environment = createEnvironment(new ConstantSky());
                const image = new ImageSky({ envLighting: createTexture() });
                [
                    () => {
                        material.environment = environment;
                    },
                    () => {
                        environment.intensity = 2;
                    },
                    () => {
                        environment.projection = SKYTYPE_BOX;
                    },
                    () => {
                        environment.sky = new HemisphereSky();
                    },
                    () => {
                        environment.sky = image;
                    },
                    () => {
                        image.skyCubemap = createTexture({ cubemap: true });
                    },
                    () => {
                        environment.projection = 'infinite';
                    },
                    () => {
                        material.environment = null;
                    }
                ].forEach((change, i) => {
                    change();
                    const { rebuilt, layout } = prepareNext();
                    expect(layout, `change ${i}`).to.equal(rebuilt);
                    expect(rebuilt, `change ${i}`).to.equal(i !== 1);
                });
            });
        });
    });

    describe('StandardMaterial with environment textures', function () {

        const { build } = materials.StandardMaterial;

        it('does not use its environment textures', function () {
            const material = new StandardMaterial();
            const sceneSky = new HemisphereSky();
            const scene = createScene(sceneSky);
            const sky = new ShSky(new Float32Array(27));
            material.cubeMap = texture;
            material.sphereMap = texture;
            material.ambientSH = new Float32Array(27);
            material.cubeMapProjection = CUBEPROJ_BOX;
            material.cubeMapProjectionBox = new BoundingBox();

            let lit = build(material, scene);
            expect(lit.reflectionSource).to.equal(REFLECTIONSRC_CUBEMAP);
            expect(lit.ambientSource).to.equal(AMBIENTSRC_AMBIENTSH);
            expect(lit.cubeMapProjection).to.equal(CUBEPROJ_BOX);

            material.envAtlas = texture;
            material.environment = createEnvironment(sky);
            lit = build(material, scene);
            expect(lit.ambientSky).to.equal(sky);
            expect(lit.reflectionSky).to.equal(sceneSky);
            expect(lit.useSceneReflections).to.equal(true);
            expect(lit.cubeMapProjection).to.equal(CUBEPROJ_NONE);

            material.updateUniforms(null, scene);
            expect(value(material, 'texture_cubeMap')).to.equal(undefined);
            expect(value(material, 'material_envAtlas')).to.equal(undefined);
            expect(value(material, 'material_sh[0]') ?? value(material, 'material_sh')).to.not.equal(undefined);
        });

        it('uses its atlas as it is with physical units', function () {
            const material = new StandardMaterial();
            const scene = createScene(null);
            material.envAtlas = texture;
            for (const physicalUnits of [false, true]) {
                scene.physicalUnits = physicalUnits;
                material.updateUniforms(null, scene);
                expect(value(material, 'material_environmentIntensity')).to.equal(1);
            }
        });

        it('keeps the ambient light of its environment with a planar reflection', function () {
            const material = new StandardMaterial();
            const sky = new ConstantSky();
            material.planarReflectionMap = texture;
            material.environment = createEnvironment(sky);
            const lit = build(material, createScene(new HemisphereSky()));
            expect(lit.reflectionSource).to.equal(REFLECTIONSRC_PLANAR);
            expect(lit.reflectionSky).to.equal(null);
            expect(lit.ambientSky).to.equal(sky);
        });

        it('shares its environment with its clones', function () {
            const material = new StandardMaterial();
            material.environment = createEnvironment(new ConstantSky());
            expect(material.clone().environment).to.equal(material.environment);
            material.reset();
            expect(material.environment).to.equal(null);
        });
    });
});
