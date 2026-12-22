import { expect } from 'chai';
import { restore, spy, stub } from 'sinon';

import { Debug } from '../../src/core/debug.js';
import { app as currentApp } from '../../src/framework/app-base.js';
import { AssetRegistry } from '../../src/framework/asset/asset-registry.js';
import { Asset } from '../../src/framework/asset/asset.js';
import { ComponentSystemRegistry } from '../../src/framework/components/registry.js';
import { FILLMODE_KEEP_ASPECT, RESOLUTION_FIXED } from '../../src/framework/constants.js';
import { Entity } from '../../src/framework/entity.js';
import { getApplication } from '../../src/framework/globals.js';
import { ResourceLoader } from '../../src/framework/handlers/loader.js';
import { I18n } from '../../src/framework/i18n/i18n.js';
import { Lightmapper } from '../../src/framework/lightmapper/lightmapper.js';
import { SceneRegistry } from '../../src/framework/scene-registry.js';
import { ScriptRegistry } from '../../src/framework/script/script-registry.js';
import { XrManager } from '../../src/framework/xr/xr-manager.js';
import { PIXELFORMAT_RGBA8 } from '../../src/platform/graphics/constants.js';
import { GraphicsDevice } from '../../src/platform/graphics/graphics-device.js';
import { Texture } from '../../src/platform/graphics/texture.js';
import { BatchManager } from '../../src/scene/batching/batch-manager.js';
import { Mesh } from '../../src/scene/mesh.js';
import { Render } from '../../src/scene/render.js';
import { Scene } from '../../src/scene/scene.js';
import { ImageSky } from '../../src/scene/sky/image-sky.js';
import { createApp } from '../app.mjs';
import { jsdomSetup, jsdomTeardown } from '../jsdom.mjs';

describe('AppBase', function () {

    let app;

    beforeEach(function () {
        jsdomSetup();
        app = createApp();
    });

    afterEach(function () {
        restore();
        app?.destroy();
        app = null;
        jsdomTeardown();
    });

    describe('#constructor', function () {

        it('support no options', function () {
            expect(app.assets).to.be.instanceOf(AssetRegistry);
            expect(app.autoRender).to.be.true;
            expect(app.batcher).to.be.instanceOf(BatchManager);
            expect(app.elementInput).to.be.null;
            expect(app.fillMode).to.equal(FILLMODE_KEEP_ASPECT);
            expect(app.gamepads).to.be.null;
            expect(app.graphicsDevice).to.be.instanceOf(GraphicsDevice);
            expect(app.i18n).to.be.instanceOf(I18n);
            expect(app.keyboard).to.be.null;
            expect(app.lightmapper).to.be.instanceOf(Lightmapper);
            expect(app.loader).to.be.instanceof(ResourceLoader);
            expect(app.maxDeltaTime).to.equal(0.1);
            expect(app.mouse).to.be.null;
            expect(app.renderNextFrame).to.be.false;
            expect(app.resolutionMode).to.equal(RESOLUTION_FIXED);
            expect(app.root).to.be.instanceOf(Entity);
            expect(app.scene).to.be.instanceof(Scene);
            expect(app.scenes).to.be.instanceof(SceneRegistry);
            expect(app.scripts).to.be.instanceof(ScriptRegistry);
            expect(app.systems).to.be.instanceof(ComponentSystemRegistry);
            expect(app.timeScale).to.equal(1);
            expect(app.touch).to.be.null;
            expect(app.xr).to.be.instanceof(XrManager);
        });

    });

    describe('#stats', function () {

        it('returns stats for the owning application when multiple applications exist', function () {
            const app2 = createApp();

            try {
                expect(app.stats.scene).to.equal(app.scene._stats);
                expect(app.stats.lightmapper).to.equal(app.lightmapper.stats);
                expect(app.stats.batcher).to.equal(app.batcher._stats);
            } finally {
                app2.destroy();
            }
        });

    });

    describe('#destroy', function () {

        it('destroys the application', function () {
            app.destroy();

            expect(app.assets).to.be.null;
            expect(app.batcher).to.be.null;
            expect(app.elementInput).to.be.null;
            expect(app.gamepads).to.be.null;
            expect(app.graphicsDevice).to.be.null;
            expect(app.i18n).to.be.null;
            expect(app.keyboard).to.be.null;
            expect(app.lightmapper).to.be.null;
            expect(app.loader).to.be.null;
            expect(app.mouse).to.be.null;
            expect(app.root).to.be.null;
            expect(app.scene).to.be.null;
            expect(app.scenes).to.be.null;
            expect(app.scripts).to.be.null;
            expect(app.systems).to.be.null;
            expect(app.touch).to.be.null;
            // expect(app.xr).to.be.null;

            app = null;
        });

        it('clears the references to the application', function () {
            const loader = app.loader;

            expect(currentApp).to.equal(app);
            expect(getApplication()).to.equal(app);

            app.destroy();

            // the destroyed application must not be reachable from module scope or from objects
            // which may outlive it
            expect(currentApp).to.be.null;
            expect(getApplication()).to.be.null;
            expect(loader._app).to.be.null;

            app = null;
        });

        it('clears the registry reference of assets that outlive the application', function () {
            const asset = new Asset('Asset', 'text', {
                url: 'fake/one/file.txt'
            });
            app.assets.add(asset);

            app.destroy();

            // an asset held on to by user code must not keep the registry, and through it the
            // application, alive
            expect(asset.registry).to.be.null;

            app = null;
        });

    });

    describe('#preload', function () {

        function createContainer() {
            const render = new Render();
            render.meshes = [new Mesh(app.graphicsDevice)];
            const asset = new Asset('container', 'container', { url: 'fake/container.glb' });
            asset.resource = { renders: [{ resource: render }] };
            asset.loaded = true;
            return asset;
        }

        function createRender(container) {
            const asset = new Asset('render', 'render', null, {
                containerAsset: container.id,
                renderIndex: 0
            });
            asset.preload = true;
            return asset;
        }

        it('completes without warning when a render asset is registered before its container', function () {
            const warn = stub(Debug, 'warnOnce');
            const container = createContainer();
            const render = createRender(container);
            const done = spy();

            // the Editor launch page registers assets in an arbitrary order before preloading
            app.assets.add(render);
            app.assets.add(container);
            app.preload(done);

            expect(done.calledOnce).to.equal(true);
            expect(render.resource.meshes).to.equal(container.resource.renders[0].resource.meshes);
            expect(warn.called).to.equal(false);
        });

        it('warns about a preloaded render asset whose container is not registered', function () {
            const warn = stub(Debug, 'warnOnce');
            const container = createContainer();
            const render = createRender(container);
            const done = spy();

            app.assets.add(render);
            app.preload(done);

            expect(done.called).to.equal(false);
            expect(warn.calledOnce).to.equal(true);
            expect(warn.firstCall.args[0]).to.include(`'${render.name}' (${render.id})`);
            expect(warn.firstCall.args[0]).to.include(`container asset ${container.id}, which is not registered`);

            app.assets.add(container);
            expect(done.calledOnce).to.equal(true);
        });

    });

    describe('#setSkybox', function () {

        const faceUrls = ['posx.png', 'negx.png', 'posy.png', 'negy.png', 'posz.png', 'negz.png'];

        beforeEach(function () {
            // images can't be decoded here, so the image parser skips the decode and creates the
            // texture it would create for a PNG image
            const imgParser = app.loader.getHandler('texture').imgParser;
            imgParser.load = (url, callback) => callback(null, {});
            imgParser.open = (url, data, device, textureOptions) => new Texture(device, {
                width: 4,
                height: 4,
                format: PIXELFORMAT_RGBA8,
                ...textureOptions
            });
        });

        // a skybox asset with a prefiltered env atlas and the faces of the cubemap
        const createSkyboxAsset = () => {
            const asset = new Asset('sky', 'cubemap', { url: 'atlas.png', filename: 'atlas.png' }, { textures: faceUrls });
            app.assets.add(asset);
            return asset;
        };

        const loaded = asset => new Promise((resolve) => {
            asset.ready(resolve);
        });
        const changed = asset => new Promise((resolve) => {
            asset.once('change', resolve);
        });

        it('loads the faces once the background draws the skybox sharp', async function () {
            const { scene } = app;
            scene.background.setBlurLevel(2);
            const asset = createSkyboxAsset();
            app.setSkybox(asset);
            await loaded(asset);
            app.render();
            expect(asset.loadFaces).to.not.equal(true);
            expect(scene.environment.sky).to.equal(scene.background.sky);
            expect(scene.environment.sky.envLighting).to.not.equal(null);
            expect(scene.environment.sky.skyCubemap).to.equal(null);
            expect(scene.skybox).to.equal(null);
            expect(scene.envAtlas).to.not.equal(null);

            const facesLoaded = changed(asset);
            scene.background.blur = 0;
            app.render();
            expect(asset.loadFaces).to.equal(true);
            await facesLoaded;
            expect(scene.background.sky.skyCubemap.cubemap).to.equal(true);
            expect(scene.skybox).to.equal(scene.background.sky.skyCubemap);

            app.setSkybox(null);
            expect(scene.environment.sky).to.equal(null);
            expect(scene.background.sky).to.equal(null);
        });

        it('loads the faces for the reflections while the background draws another sky, and keeps it', async function () {
            const { scene } = app;
            scene.background.setBlurLevel(2);
            const asset = createSkyboxAsset();
            app.setSkybox(asset);
            await loaded(asset);

            const sky = new ImageSky();
            scene.background.sky = sky;
            app.render();
            expect(asset.loadFaces).to.not.equal(true);

            const facesLoaded = changed(asset);
            scene.background.blur = 0;
            app.render();
            await facesLoaded;
            expect(scene.environment.sky.skyCubemap.cubemap).to.equal(true);
            expect(scene.background.sky).to.equal(sky);

            // nor does removing the asset remove the other sky
            app.setSkybox(null);
            expect(scene.environment.sky).to.equal(null);
            expect(scene.background.sky).to.equal(sky);

            // setting an asset again assigns its sky to both
            app.setSkybox(asset);
            expect(scene.environment.sky).to.not.equal(null);
            expect(scene.background.sky).to.equal(scene.environment.sky);
        });

        it('loads the faces when the background becomes sharp after the load chose its textures', async function () {
            const { scene } = app;

            // the images load later, so that the mip level changes while the asset loads
            const requested = [];
            let onRequest;
            const firstRequest = new Promise((resolve) => {
                onRequest = resolve;
            });
            app.loader.getHandler('texture').imgParser.load = (url, callback) => {
                requested.push(url);
                onRequest();
                setTimeout(() => callback(null, {}), 10);
            };

            scene.skyboxMip = 2;
            const asset = createSkyboxAsset();
            app.setSkybox(asset);

            // change the mip level once the load has chosen its textures: the atlas, not the faces
            await firstRequest;
            expect(requested).to.have.lengthOf(1);
            expect(asset.loading).to.equal(true);
            scene.skyboxMip = 0;
            app.render();

            await loaded(asset);
            expect(asset.loadFaces).to.equal(true);
            await changed(asset);
            expect(scene.skybox.cubemap).to.equal(true);
            expect(requested).to.have.lengthOf(7);
        });

        it('stops following the blur of the background once the skybox is removed', async function () {
            const { scene } = app;
            scene.skyboxMip = 2;
            const asset = createSkyboxAsset();
            app.setSkybox(asset);
            await loaded(asset);

            app.setSkybox(null);
            scene.skyboxMip = 0;
            app.render();
            expect(asset.loadFaces).to.not.equal(true);
        });
    });

});
