import { expect } from 'chai';

import { Color } from '../../src/core/math/color.js';
import { Texture } from '../../src/platform/graphics/texture.js';
import { ConstantSky } from '../../src/scene/sky/constant-sky.js';
import { setSkyboxTextures } from '../../src/scene/sky/skybox-sky.js';
import { createApp } from '../app.mjs';
import { jsdomSetup, jsdomTeardown } from '../jsdom.mjs';
import { createLegacySkyApp, useLegacySky } from '../legacy-sky.mjs';

// the ambient color of the scene settings, stored as global_ambient and ambientLuminance
describe('Scene ambient settings', function () {

    /** @type {import('../../src/framework/app-base.js').AppBase} */
    let app;

    // the settings the scene requires, with the given render settings
    const settings = render => ({
        physics: { gravity: [0, -9.8, 0] },
        render: {
            global_ambient: [0, 0, 0],
            fog: 'none',
            fog_color: [0, 0, 0],
            fog_start: 1,
            fog_end: 1000,
            fog_density: 0.01,
            lightmapSizeMultiplier: 1,
            lightmapMaxResolution: 1024,
            lightmapMode: 1,
            exposure: 1,
            skybox: null,
            ...render
        }
    });

    beforeEach(function () {
        jsdomSetup();
    });

    afterEach(function () {
        app.destroy();
        app = null;
        jsdomTeardown();
    });

    describe('without the legacy sky', function () {

        beforeEach(function () {
            app = createApp();
        });

        it('light the scene by a constant sky, which is not drawn', function () {
            const { scene } = app;
            const { environment } = scene;
            scene.applySettings(settings({ global_ambient: [0.1, 0.2, 0.3], ambientLuminance: 300, skyboxIntensity: 5 }));
            const { sky } = environment;
            expect(sky).to.be.an.instanceof(ConstantSky);
            expect(sky.color.equals(new Color(0.1, 0.2, 0.3))).to.equal(true);
            expect(scene.background.sky).to.equal(null);

            // the brightness of the skybox does not apply
            expect(environment.intensity).to.equal(1);
            expect(environment.luminance).to.equal(300);

            // replaced by the settings of another scene
            scene.applySettings(settings({ global_ambient: [1, 0, 0] }));
            expect(environment.sky.color.equals(new Color(1, 0, 0))).to.equal(true);
            expect(environment.luminance).to.equal(0);
        });

        it('leave the scene without a sky for a black color', function () {
            const { scene } = app;
            scene.applySettings(settings({}));
            expect(scene.environment.sky).to.equal(null);

            scene.applySettings(settings({ global_ambient: [1, 0, 0] }));
            scene.applySettings(settings({}));
            expect(scene.environment.sky).to.equal(null);
        });

        it('are not used with a skybox', function () {
            const { scene } = app;
            scene.applySettings(settings({ global_ambient: [1, 0, 0], skybox: 10, skyboxIntensity: 5 }));
            expect(scene.environment.sky).to.equal(null);
            expect(scene.environment.intensity).to.equal(5);
        });

        it('replace the skybox of the previous settings', function () {
            const { scene } = app;
            const texture = new Texture(app.graphicsDevice, { width: 4, height: 4, mipmaps: false });
            setSkyboxTextures(scene, [null, texture]);

            // as AppBase does, the skybox is removed after the settings are applied
            scene.applySettings(settings({ global_ambient: [1, 0, 0] }));
            setSkyboxTextures(scene, null);
            expect(scene.environment.sky).to.be.an.instanceof(ConstantSky);
            expect(scene.background.sky).to.equal(null);
            texture.destroy();
        });
    });

    describe('with the legacy sky', function () {

        useLegacySky();

        it('set the ambient light, which lights the scene while there is no skybox', function () {
            app = createLegacySkyApp();
            const { scene } = app;
            scene.applySettings(settings({ global_ambient: [0.1, 0.2, 0.3], ambientLuminance: 300 }));
            expect(scene.ambientLight.equals(new Color(0.1, 0.2, 0.3))).to.equal(true);
            expect(scene.ambientLuminance).to.equal(300);
            const { sky } = scene.environment;
            expect(sky).to.be.an.instanceof(ConstantSky);
            expect(sky.color).to.equal(scene.ambientLight);

            // kept for when the skybox is removed
            const texture = new Texture(app.graphicsDevice, { width: 4, height: 4, mipmaps: false });
            scene.applySettings(settings({ global_ambient: [1, 0, 0], skybox: 10 }));
            setSkyboxTextures(scene, [null, texture]);
            expect(scene.environment.sky).to.not.equal(sky);
            setSkyboxTextures(scene, null);
            expect(scene.environment.sky).to.equal(sky);
            expect(sky.color.equals(new Color(1, 0, 0))).to.equal(true);
            texture.destroy();
        });
    });
});
