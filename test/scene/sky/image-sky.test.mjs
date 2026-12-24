import { expect } from 'chai';

import { SHADERLANGUAGE_GLSL } from '../../../src/platform/graphics/constants.js';
import { Texture } from '../../../src/platform/graphics/texture.js';
import { ShaderMaterial } from '../../../src/scene/materials/shader-material.js';
import { ImageSky } from '../../../src/scene/sky/image-sky.js';
import { ENVATLAS_LEVELS, Sky } from '../../../src/scene/sky/sky.js';
import { createApp } from '../../app.mjs';
import { jsdomSetup, jsdomTeardown } from '../../jsdom.mjs';

describe('ImageSky', function () {

    /** @type {import('../../../src/framework/app-base.js').AppBase} */
    let app;

    /** @type {Texture} */
    let envAtlas;

    /** @type {Texture} */
    let cubemap;

    beforeEach(function () {
        jsdomSetup();
        app = createApp();
        envAtlas = new Texture(app.graphicsDevice, { name: 'EnvAtlas', width: 4, height: 4 });
        cubemap = new Texture(app.graphicsDevice, { name: 'Skybox', cubemap: true, width: 4, height: 4 });
    });

    afterEach(function () {
        envAtlas.destroy();
        cubemap.destroy();
        app.destroy();
        jsdomTeardown();
    });

    it('is a sky with the levels of the environment lighting atlas', function () {
        const sky = new ImageSky();
        expect(sky).to.be.an.instanceof(Sky);
        expect(sky.blurLevels).to.equal(ENVATLAS_LEVELS);
        expect(sky.fallbackReflections).to.equal(false);
    });

    it('is visible while it has a texture', function () {
        const sky = new ImageSky();
        expect(sky.visible).to.equal(false);
        sky.skyCubemap = cubemap;
        expect(sky.visible).to.equal(true);
        sky.skyCubemap = null;
        expect(sky.visible).to.equal(false);
        sky.envLighting = envAtlas;
        expect(sky.visible).to.equal(true);
    });

    it('provides ambient light and reflections only with environment lighting', function () {
        const sky = new ImageSky({ skyCubemap: cubemap });
        expect(sky.providesAmbient).to.equal(false);
        expect(sky.providesReflections).to.equal(false);

        sky.envLighting = envAtlas;
        expect(sky.providesAmbient).to.equal(true);
        expect(sky.providesReflections).to.equal(true);
    });

    it('changes its shader key with the textures it has and their encodings, not the textures', function () {
        const sky = new ImageSky({ envLighting: envAtlas });
        const key = sky.shaderKey;

        const other = new Texture(app.graphicsDevice, { name: 'Other', width: 4, height: 4 });
        sky.envLighting = other;
        expect(sky.shaderKey).to.equal(key);

        sky.skyCubemap = cubemap;
        expect(sky.shaderKey).to.not.equal(key);
        other.destroy();
    });

    it('supplies its chunk, with the radiance and the lighting of the sky', function () {
        const chunk = new ImageSky().getChunk(app.graphicsDevice, SHADERLANGUAGE_GLSL);
        expect(chunk).to.contain('skyRadiance');
        expect(chunk).to.contain('skyAmbient');
        expect(chunk).to.contain('skyReflection');
    });

    it('defines the textures it has and their decoding, updated with its shader key', function () {
        const sky = new ImageSky({ envLighting: envAtlas });
        expect(sky.defines.get('IMAGESKY_ENVATLAS')).to.equal(true);
        expect(sky.defines.get('{envAtlasDecode}')).to.be.a('string');
        expect(sky.defines.has('IMAGESKY_CUBEMAP')).to.equal(false);

        sky.skyCubemap = cubemap;
        expect(sky.defines.get('IMAGESKY_CUBEMAP')).to.equal(true);
        expect(sky.defines.get('{skyCubemapDecode}')).to.be.a('string');
    });

    it('sets the textures it has, named with the given prefix', function () {
        const sky = new ImageSky({ envLighting: envAtlas });
        const material = new ShaderMaterial();
        sky.setParameters(material, 'sky');
        expect(material.getParameter('sky_envAtlas').data).to.equal(envAtlas);
        expect(material.getParameter('sky_skybox')).to.equal(undefined);

        sky.skyCubemap = cubemap;
        sky.setParameters(material, 'other');
        expect(material.getParameter('other_skybox').data).to.equal(cubemap);
        expect(material.getParameter('other_envAtlas').data).to.equal(envAtlas);
    });
});
