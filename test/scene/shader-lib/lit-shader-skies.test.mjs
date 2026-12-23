import { expect } from 'chai';

import { SHADERLANGUAGE_GLSL, SHADERLANGUAGE_WGSL } from '../../../src/platform/graphics/constants.js';
import { AMBIENTSRC_SKY, REFLECTIONSRC_SKY } from '../../../src/scene/constants.js';
import { LitOptionsUtils } from '../../../src/scene/shader-lib/programs/lit-options-utils.js';
import { LitShaderOptions } from '../../../src/scene/shader-lib/programs/lit-shader-options.js';
import { LitShader } from '../../../src/scene/shader-lib/programs/lit-shader.js';
import { HemisphereSky } from '../../../src/scene/sky/hemisphere-sky.js';
import { ShSky } from '../../../src/scene/sky/sh-sky.js';
import { Sky } from '../../../src/scene/sky/sky.js';
import { createApp } from '../../app.mjs';
import { jsdomSetup, jsdomTeardown } from '../../jsdom.mjs';

describe('LitShader skies', function () {

    let app;

    const shSky = new ShSky(new Float32Array(27));
    const hemisphereSky = new HemisphereSky();

    beforeEach(function () {
        jsdomSetup();
        app = createApp();
    });

    afterEach(function () {
        app.destroy();
        jsdomTeardown();
    });

    const createOptions = ({ reflectionSky = null, ambientSky = null, sceneReflections = false, sceneAmbient = false }) => {
        const options = new LitShaderOptions();
        options.clusteredLightingEnabled = false;
        options.lights = [];
        options.reflectionSky = reflectionSky;
        options.ambientSky = ambientSky;
        options.useSceneReflections = sceneReflections;
        options.useSceneAmbient = sceneAmbient;
        if (reflectionSky) options.reflectionSource = REFLECTIONSRC_SKY;
        if (ambientSky) options.ambientSource = AMBIENTSRC_SKY;
        return options;
    };

    const setup = (settings, language = SHADERLANGUAGE_GLSL) => {
        const shader = new LitShader(app.graphicsDevice, createOptions(settings));
        shader.shaderLanguage = language;
        shader._setupSkies();
        return {
            first: shader.chunks.get('environmentSkyPS'),
            second: shader.chunks.get('ambientSkyPS'),
            defines: shader.fDefines
        };
    };

    it('adds nothing without a sky', function () {
        const { first, second, defines } = setup({});
        expect(first).to.equal(undefined);
        expect(second).to.equal(undefined);
        expect(defines.has('LIT_ENVIRONMENT_SKY')).to.equal(false);
        expect(defines.has('LIT_AMBIENT_SKY')).to.equal(false);
    });

    it('includes a sky providing both once, named by its environment', function () {
        for (const [scene, prefix] of [[true, 'scene'], [false, 'material']]) {
            const { first, second, defines } = setup({
                reflectionSky: hemisphereSky, ambientSky: hemisphereSky, sceneReflections: scene, sceneAmbient: scene
            });
            expect(first).to.equal(hemisphereSky.getChunk(app.graphicsDevice, SHADERLANGUAGE_GLSL));
            expect(second).to.equal(undefined);
            expect(defines.has('LIT_AMBIENT_SKY')).to.equal(false);
            expect(defines.get('{SKY}')).to.equal(prefix);
            expect(defines.get('{skyAmbient}')).to.equal('skyAmbient');
        }
    });

    it('includes a sky providing the ambient light alone once', function () {
        const { first, second, defines } = setup({ ambientSky: shSky, sceneAmbient: true });
        expect(first).to.equal(shSky.getChunk(app.graphicsDevice, SHADERLANGUAGE_GLSL));
        expect(second).to.equal(undefined);
        expect(defines.get('{SKY}')).to.equal('scene');
        expect(defines.get('{skyAmbient}')).to.equal('skyAmbient');
    });

    [SHADERLANGUAGE_GLSL, SHADERLANGUAGE_WGSL].forEach((language) => {
        it(`includes two skies under different names in ${language}`, function () {
            for (const sceneAmbient of [true, false]) {
                const { first, second, defines } = setup({
                    reflectionSky: hemisphereSky, ambientSky: shSky, sceneReflections: !sceneAmbient, sceneAmbient
                }, language);
                const [ambientPrefix, reflectionPrefix] = sceneAmbient ? ['scene', 'material'] : ['material', 'scene'];

                // the sky providing the reflections is included as when it is the only one
                expect(first).to.equal(hemisphereSky.getChunk(app.graphicsDevice, language));
                expect(defines.get('{SKY}')).to.equal(reflectionPrefix);

                // the functions and the values of the other one do not clash with it
                expect(defines.has('LIT_AMBIENT_SKY')).to.equal(true);
                expect(defines.get('{skyAmbient}')).to.equal(`${ambientPrefix}SkyAmbient`);
                expect(second).to.contain(`${ambientPrefix}SkyAmbient(`);
                expect(second).to.contain(`${ambientPrefix}SkyRadiance(`);
                expect(second).to.contain(`${ambientPrefix}_sh`);
                expect(second).to.not.contain('{SKY}');
                expect(second).to.not.match(/\bsky(?:Radiance|Ambient|Reflection)\b/);
            }
        });
    });

    it('adds the defines of both skies', function () {
        class DefinesSky extends Sky {
            constructor(name) {
                super();
                this._defines = new Map([[name, true]]);
            }

            get defines() {
                return this._defines;
            }

            getChunk() {
                return '';
            }
        }
        const { defines } = setup({
            reflectionSky: new DefinesSky('FIRST'), ambientSky: new DefinesSky('SECOND'), sceneReflections: true
        });
        expect(defines.get('FIRST')).to.equal(true);
        expect(defines.get('SECOND')).to.equal(true);
    });

    it('has a key which tells apart the skies and what they provide', function () {
        const keys = [
            { reflectionSky: hemisphereSky, ambientSky: hemisphereSky, sceneReflections: true, sceneAmbient: true },
            { reflectionSky: hemisphereSky, ambientSky: hemisphereSky, sceneReflections: true, sceneAmbient: false },
            { reflectionSky: hemisphereSky, ambientSky: shSky, sceneReflections: true, sceneAmbient: false },
            { reflectionSky: hemisphereSky, sceneReflections: true },
            { ambientSky: hemisphereSky, sceneAmbient: true }
        ].map(settings => LitOptionsUtils.generateKey(createOptions(settings)));
        expect(new Set(keys).size).to.equal(keys.length);
    });
});
