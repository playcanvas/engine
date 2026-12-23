import { expect } from 'chai';

import { Color } from '../../../src/core/math/color.js';
import { Entity } from '../../../src/framework/entity.js';
import { SHADERLANGUAGE_GLSL, SHADERLANGUAGE_WGSL } from '../../../src/platform/graphics/constants.js';
import {
    AMBIENTSRC_CONSTANT, AMBIENTSRC_SKY, REFLECTIONSRC_NONE, REFLECTIONSRC_SKY, SKYTYPE_BOX
} from '../../../src/scene/constants.js';
import { LitMaterialOptionsBuilder } from '../../../src/scene/materials/lit-material-options-builder.js';
import { LitMaterial } from '../../../src/scene/materials/lit-material.js';
import { ShaderMaterial } from '../../../src/scene/materials/shader-material.js';
import { StandardMaterial } from '../../../src/scene/materials/standard-material.js';
import { LitShaderOptions } from '../../../src/scene/shader-lib/programs/lit-shader-options.js';
import { LitShader } from '../../../src/scene/shader-lib/programs/lit-shader.js';
import { ConstantSky } from '../../../src/scene/sky/constant-sky.js';
import { HemisphereSky } from '../../../src/scene/sky/hemisphere-sky.js';
import { ShSky } from '../../../src/scene/sky/sh-sky.js';
import { Sky } from '../../../src/scene/sky/sky.js';
import { createApp } from '../../app.mjs';
import { jsdomSetup, jsdomTeardown } from '../../jsdom.mjs';

describe('Analytic skies', function () {

    /** @type {import('../../../src/framework/app-base.js').AppBase} */
    let app;

    const coefficients = Array.from({ length: 27 }, (_, i) => i / 27);

    const skies = {
        ConstantSky: { create: () => new ConstantSky(new Color(0.5, 0, 1)), reflections: true },
        HemisphereSky: { create: () => new HemisphereSky({ up: new Color(0, 0, 1) }), reflections: true },
        ShSky: { create: () => new ShSky(coefficients), reflections: false }
    };

    // the values a sky sets
    const values = (sky, prefix = 'sky') => {
        const result = {};
        sky.setParameters({
            setParameter: (name, value) => {
                result[name] = Array.from(value);
            }
        }, prefix);
        return result;
    };

    const expectColor = (value, color) => {
        const { r, g, b } = new Color().linear(color);
        expect(value).to.have.lengthOf(3);
        [r, g, b].forEach((c, i) => expect(value[i]).to.be.closeTo(c, 1e-6));
    };

    const standardOptions = (setup) => {
        const options = { litOptions: {} };
        const material = new StandardMaterial();
        setup?.(material);
        material.shaderOptBuilder._updateEnvOptions(options, material, app.scene, {});
        return options.litOptions;
    };

    const litMaterialOptions = (setup) => {
        const options = {};
        const material = new LitMaterial();
        setup?.(material);
        LitMaterialOptionsBuilder.updateEnvOptions(options, material, app.scene, {});
        return options;
    };

    beforeEach(function () {
        jsdomSetup();
        app = createApp();
        const camera = new Entity('Camera');
        camera.addComponent('camera');
        app.root.addChild(camera);
    });

    afterEach(function () {
        app.destroy();
        jsdomTeardown();
    });

    Object.entries(skies).forEach(([name, { create, reflections }]) => {

        describe(name, function () {

            it('is a sky that is drawn at any blur, and lights the scene', function () {
                const sky = create();
                expect(sky).to.be.an.instanceof(Sky);
                expect(sky.providesRadiance).to.equal(true);
                expect(sky.providesBlur).to.equal(true);
                expect(sky.providesAmbient).to.equal(true);
                expect(sky.providesReflections).to.equal(reflections);
            });

            it('supplies a chunk in both languages, with the functions it provides', function () {
                const sky = create();
                for (const language of [SHADERLANGUAGE_GLSL, SHADERLANGUAGE_WGSL]) {
                    const chunk = sky.getChunk(app.graphicsDevice, language);
                    expect(chunk).to.contain('skyRadiance(');
                    expect(chunk).to.contain('skyAmbient(');
                    expect(chunk.includes('skyReflection(')).to.equal(reflections);

                    // each value it sets is declared
                    Object.keys(values(sky, '{SKY}')).forEach((uniform) => {
                        expect(chunk).to.contain(uniform.replace('[0]', ''));
                    });
                }
                expect(sky.getChunk(app.graphicsDevice, SHADERLANGUAGE_WGSL)).to.contain('fn skyRadiance');
            });

            it('sets its values with the given prefix, on a material', function () {
                const material = new ShaderMaterial();
                const sky = create();
                sky.setParameters(material, 'other');
                Object.keys(values(sky, 'other')).forEach((uniform) => {
                    expect(uniform.startsWith('other_')).to.equal(true);
                    expect(material.getParameter(uniform)).to.not.equal(undefined);
                });
            });

            it('lights the materials using the scene environment', function () {
                app.scene.environment.sky = create();
                app.scene.environment.projection = SKYTYPE_BOX;
                for (const options of [standardOptions(), litMaterialOptions()]) {
                    expect(options.ambientSource).to.equal(AMBIENTSRC_SKY);
                    expect(options.reflectionSource).to.equal(reflections ? REFLECTIONSRC_SKY : REFLECTIONSRC_NONE);
                    expect(options.ambientSky).to.equal(app.scene.environment.sky);
                    expect(options.reflectionSky).to.equal(reflections ? app.scene.environment.sky : null);

                    // with the brightness and the rotation of the scene environment
                    expect(options.useSceneAmbient).to.equal(true);
                    expect(options.useSceneReflections).to.equal(reflections);

                    // the box projects the reflections only
                    expect(options.useEnvironmentBox).to.equal(reflections);
                }

                const optOut = (material) => {
                    material.useSkybox = false;
                };
                for (const options of [standardOptions(optOut), litMaterialOptions(optOut)]) {
                    expect(options.ambientSource).to.equal(AMBIENTSRC_CONSTANT);
                    expect(options.reflectionSource).to.equal(REFLECTIONSRC_NONE);
                    expect(options.ambientSky).to.equal(null);
                    expect(options.reflectionSky).to.equal(null);
                    expect(options.useSceneAmbient).to.equal(false);
                    expect(options.useSceneReflections).to.equal(false);
                }
            });

            it('is drawn and lights the scene at the same time, rebuilding shaders only when set', function () {
                const { scene } = app;
                app.render();

                const sky = create();
                scene.environment.sky = sky;
                scene.background.sky = sky;
                app.render();

                const { skyMesh } = app.renderer.backgroundRenderer;
                const { material } = skyMesh.meshInstance;
                Object.entries(values(sky, 'scene')).forEach(([uniform, value]) => {
                    expect(Array.from(app.graphicsDevice.scope.resolve(uniform).value)).to.deep.equal(value);
                });
                Object.entries(values(sky)).forEach(([uniform, value]) => {
                    expect(Array.from(material.getParameter(uniform).data)).to.deep.equal(value);
                });

                // another sky of the class has the same shader
                const rebuilds = [];
                const beginFrame = app.renderer.beginFrame;
                app.renderer.beginFrame = function (...args) {
                    rebuilds.push(scene.updateShaders);
                    return beginFrame.apply(this, args);
                };
                scene.environment.sky = create();
                scene.background.sky = scene.environment.sky;
                app.render();
                expect(rebuilds).to.deep.equal([false]);
                expect(app.renderer.backgroundRenderer.skyMesh).to.equal(skyMesh);
            });
        });
    });

    it('have a shader each', function () {
        const keys = Object.values(skies).map(({ create }) => create().shaderKey);
        expect(new Set(keys).size).to.equal(3);
    });

    it('need the normal of a mesh lit by their ambient light alone', function () {
        const options = new LitShaderOptions();
        options.clusteredLightingEnabled = false;
        options.reflectionSource = REFLECTIONSRC_NONE;
        expect(new LitShader(app.graphicsDevice, options).needsNormal).to.equal(false);
        options.ambientSource = AMBIENTSRC_SKY;
        expect(new LitShader(app.graphicsDevice, options).needsNormal).to.equal(true);
    });

    describe('colors', function () {

        it('are copied, and set in linear space', function () {
            const color = new Color(0.5, 0.25, 1);
            const constant = new ConstantSky(color);
            const hemisphere = new HemisphereSky({ up: color, down: color });
            color.set(0, 0, 0);

            const expected = new Color(0.5, 0.25, 1);
            expectColor(values(constant).sky_constant, expected);
            expectColor(values(hemisphere).sky_hemisphereUp, expected);
            expectColor(values(hemisphere).sky_hemisphereDown, expected);
        });

        it('have defaults', function () {
            expectColor(values(new ConstantSky()).sky_constant, Color.WHITE);
            expectColor(values(new HemisphereSky()).sky_hemisphereUp, Color.WHITE);
            expectColor(values(new HemisphereSky()).sky_hemisphereDown, Color.BLACK);
        });

        it('are followed when replaced or changed in place', function () {
            const sky = new HemisphereSky();
            sky.up.set(1, 0, 0);
            sky.down = new Color(0, 1, 0);
            expectColor(values(sky).sky_hemisphereUp, new Color(1, 0, 0));
            expectColor(values(sky).sky_hemisphereDown, new Color(0, 1, 0));
        });
    });

    describe('coefficients', function () {

        it('are copied, and followed when changed in place', function () {
            const source = coefficients.slice();
            const sky = new ShSky(source);
            source[0] = 5;
            expect(sky.coefficients).to.be.an.instanceof(Float32Array);
            expect(values(sky)['sky_sh[0]'][0]).to.equal(0);

            sky.coefficients[0] = 2;
            expect(values(sky)['sky_sh[0]'][0]).to.equal(2);
        });
    });
});
