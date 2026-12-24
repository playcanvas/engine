import { expect } from 'chai';

import { Entity } from '../../../src/framework/entity.js';
import {
    SHADERLANGUAGE_GLSL, SHADERLANGUAGE_WGSL, UNIFORMTYPE_TEXTURE2D
} from '../../../src/platform/graphics/constants.js';
import { Texture } from '../../../src/platform/graphics/texture.js';
import { AMBIENTSRC_CONSTANT, REFLECTIONSRC_NONE, REFLECTIONSRC_SKY } from '../../../src/scene/constants.js';
import { LitMaterialOptionsBuilder } from '../../../src/scene/materials/lit-material-options-builder.js';
import { StandardMaterial } from '../../../src/scene/materials/standard-material.js';
import { Sky } from '../../../src/scene/sky/sky.js';
import { SphereMapSky } from '../../../src/scene/sky/sphere-map-sky.js';
import { createApp } from '../../app.mjs';
import { jsdomSetup, jsdomTeardown } from '../../jsdom.mjs';

describe('SphereMapSky', function () {

    /** @type {import('../../../src/framework/app-base.js').AppBase} */
    let app;
    let texture;

    // the values a sky sets, as name, value and type
    const values = (sky, prefix = 'sky') => {
        const result = [];
        sky.setParameters({ setParameter: (...args) => result.push(args) }, prefix);
        return result;
    };

    beforeEach(function () {
        jsdomSetup();
        app = createApp();
        const camera = new Entity('Camera');
        camera.addComponent('camera');
        app.root.addChild(camera);
        texture = new Texture(app.graphicsDevice, { width: 4, height: 4, mipmaps: false });
    });

    afterEach(function () {
        texture.destroy();
        app.destroy();
        jsdomTeardown();
    });

    it('is a sky that is drawn, and provides reflections only', function () {
        const sky = new SphereMapSky(texture);
        expect(sky).to.be.an.instanceof(Sky);
        expect(sky.texture).to.equal(texture);
        expect(sky.visible).to.equal(true);
        expect(sky.providesReflections).to.equal(true);
        expect(sky.providesAmbient).to.equal(false);
        expect(sky.fallbackReflections).to.equal(false);
        expect(sky.getDisplayedTexture(0)).to.equal(texture);
    });

    it('provides nothing without a texture', function () {
        const sky = new SphereMapSky();
        expect(sky.texture).to.equal(null);
        expect(sky.visible).to.equal(false);
        expect(sky.providesReflections).to.equal(false);
        expect(sky.getDisplayedTexture(0)).to.equal(null);
        expect(values(sky)).to.deep.equal([]);
    });

    it('supplies a chunk in both languages, with the functions it provides', function () {
        const sky = new SphereMapSky(texture);
        for (const language of [SHADERLANGUAGE_GLSL, SHADERLANGUAGE_WGSL]) {
            const chunk = sky.getChunk(app.graphicsDevice, language);
            expect(chunk).to.contain('skyRadiance(');
            expect(chunk).to.contain('skyReflection(');
            expect(chunk).to.not.contain('skyAmbient(');
            expect(chunk).to.contain('{SKY}_sphereMap');
        }
        expect(sky.getChunk(app.graphicsDevice, SHADERLANGUAGE_WGSL)).to.contain('fn skyRadiance');
    });

    it('turns with the camera when reflected, but not when drawn', function () {
        const sky = new SphereMapSky(texture);
        for (const language of [SHADERLANGUAGE_GLSL, SHADERLANGUAGE_WGSL]) {
            const [drawn, reflected] = sky.getChunk(app.graphicsDevice, language).split('#ifdef SKY_LIGHTING');
            expect(drawn).to.contain('skyRadiance(').and.not.contain('matrix_view');
            expect(reflected).to.contain('skyReflection(').and.contain('matrix_view');
        }
    });

    it('sets its texture with the given prefix and its type', function () {
        const sky = new SphereMapSky(texture);
        expect(values(sky, 'a')).to.deep.equal([['a_sphereMap', texture, UNIFORMTYPE_TEXTURE2D]]);
        expect(values(sky, 'b')).to.deep.equal([['b_sphereMap', texture, UNIFORMTYPE_TEXTURE2D]]);
    });

    it('has a shader for each encoding of its texture', function () {
        const sky = new SphereMapSky(/** @type {any} */ ({ encoding: 'srgb' }));
        const key = sky.shaderKey;
        expect(sky.defines.get('{sphereMapDecode}')).to.equal('decodeGamma');

        sky.texture = /** @type {any} */ ({ encoding: 'srgb' });
        expect(sky.shaderKey).to.equal(key);

        sky.texture = /** @type {any} */ ({ encoding: 'rgbm' });
        expect(sky.shaderKey).to.not.equal(key);
        expect(sky.defines.get('{sphereMapDecode}')).to.equal('decodeRGBM');
    });

    it('is drawn, and reflected by the materials without lighting them, in the scene', function () {
        const { scene } = app;
        const sky = new SphereMapSky(texture);
        scene.environment.sky = sky;
        scene.background.sky = sky;
        app.render();
        const { material } = app.renderer.backgroundRenderer.skyMesh.meshInstance;
        expect(material.getParameter('sky_sphereMap').data).to.equal(texture);

        const build = () => {
            const litOptions = {};
            LitMaterialOptionsBuilder.updateEnvOptions(litOptions, new StandardMaterial(), scene, {});
            return litOptions;
        };
        let lit = build();
        expect(lit.reflectionSource).to.equal(REFLECTIONSRC_SKY);
        expect(lit.reflectionSky).to.equal(sky);
        expect(lit.ambientSource).to.equal(AMBIENTSRC_CONSTANT);
        expect(lit.ambientSky).to.equal(null);

        sky.texture = null;
        lit = build();
        expect(lit.reflectionSource).to.equal(REFLECTIONSRC_NONE);
    });
});
