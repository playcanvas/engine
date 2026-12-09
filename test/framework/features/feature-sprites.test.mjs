import { expect } from 'chai';
import sinon from 'sinon';

import { Debug } from '../../../src/core/debug.js';
import { SpriteComponentSystem } from '../../../src/framework/components/sprite/system.js';
import { Entity } from '../../../src/framework/entity.js';
import { FEATURE_SPRITES, FEATURE_TEXTURE_ATLAS_ASSETS } from '../../../src/framework/features/constants.js';
import { featureSprites } from '../../../src/framework/features/feature-sprites.js';
import { featureTextureAtlasAssets } from '../../../src/framework/features/feature-texture-atlas-assets.js';
import { SpriteHandler } from '../../../src/framework/handlers/sprite.js';
import { TextureAtlasHandler } from '../../../src/framework/handlers/texture-atlas.js';
import { TextureHandler } from '../../../src/framework/handlers/texture.js';
import { Texture } from '../../../src/platform/graphics/texture.js';
import { hasFeature } from '../../../src/scene/features/constants.js';
import { Sprite } from '../../../src/scene/sprite.js';
import { TextureAtlas } from '../../../src/scene/texture-atlas.js';
import { createApp } from '../../app.mjs';
import { jsdomSetup, jsdomTeardown } from '../../jsdom.mjs';

describe('Sprite features', function () {

    let app;

    // an application with the given options only
    const recreateApp = (appOptions) => {
        app.destroy();
        app = createApp({ appOptions: { features: [], ...appOptions } });
    };

    // the messages of the failed asserts
    const failedAsserts = assert => assert.getCalls().filter(call => !call.args[0]).map(call => call.args[1]);

    beforeEach(function () {
        jsdomSetup();
        app = createApp();
    });

    afterEach(function () {
        sinon.restore();
        app.destroy();
        jsdomTeardown();
    });

    it('featureTextureAtlasAssets brings the handlers of texture atlas and sprite assets only', function () {
        recreateApp({ features: [featureTextureAtlasAssets] });

        expect(hasFeature(app.graphicsDevice, FEATURE_TEXTURE_ATLAS_ASSETS)).to.equal(true);
        expect(app.loader.getHandler('textureatlas')).to.be.an.instanceof(TextureAtlasHandler);
        expect(app.loader.getHandler('sprite')).to.be.an.instanceof(SpriteHandler);
        expect(app.systems.sprite).to.equal(undefined);
    });

    it('featureTextureAtlasAssets brings the texture handler and image parser the atlas image loads with', function () {
        recreateApp({ features: [featureTextureAtlasAssets] });

        const textureHandler = app.loader.getHandler('texture');
        expect(textureHandler).to.be.an.instanceof(TextureHandler);
        expect(textureHandler.imgParser).to.exist;
    });

    it('loads a texture atlas with featureTextureAtlasAssets alone', function (done) {
        recreateApp({ features: [featureTextureAtlasAssets] });

        app.assets.loadFromUrl('/test/assets/sprites/texturepacker-hash.json', 'textureatlas', (err, asset) => {
            if (err) {
                done(err);
                return;
            }
            expect(asset.resource).to.be.an.instanceof(TextureAtlas);
            expect(asset.resource.texture).to.be.an.instanceof(Texture);
            expect(Object.keys(asset.resource.frames)).to.have.lengthOf(3);
            done();
        });
    });

    it('featureSprites brings the sprite component system only', function () {
        recreateApp({ features: [featureSprites] });

        expect(hasFeature(app.graphicsDevice, FEATURE_SPRITES)).to.equal(true);
        expect(app.systems.sprite).to.be.an.instanceof(SpriteComponentSystem);
        expect(app.loader.getHandler('textureatlas')).to.equal(undefined);
    });

    it('draws a sprite created in code with featureSprites alone', function () {
        recreateApp({ features: [featureSprites] });

        const atlas = new TextureAtlas();
        atlas.texture = new Texture(app.graphicsDevice, { width: 4, height: 4 });
        atlas.frames = { 0: { rect: [0, 0, 4, 4], pivot: [0.5, 0.5], border: [0, 0, 0, 0] } };
        const sprite = new Sprite(app.graphicsDevice, { atlas, frameKeys: ['0'] });

        const entity = new Entity('Sprite', app);
        entity.addComponent('sprite', { type: 'simple', sprite });
        app.root.addChild(entity);

        expect(entity.sprite.sprite).to.equal(sprite);
        entity.destroy();
        sprite.destroy();
        atlas.texture.destroy();
    });

    it('names the features when a sprite component or a texture atlas is used without them', function () {
        recreateApp({});
        const error = sinon.stub(Debug, 'error');
        const errorOnce = sinon.stub(Debug, 'errorOnce');

        new Entity('Sprite').addComponent('sprite');
        app.loader.load('atlas.json', 'textureatlas', () => {});

        expect(error.calledWithMatch('Add featureSprites to AppOptions#features')).to.equal(true);
        expect(errorOnce.calledWithMatch('Add featureTextureAtlasAssets to AppOptions#features')).to.equal(true);
    });

    it('asserts when the sprite system or the handlers are listed instead', function () {
        app.destroy();
        const assert = sinon.stub(Debug, 'assert');

        app = createApp({ appOptions: { features: [], componentSystems: [SpriteComponentSystem], resourceHandlers: [TextureAtlasHandler, SpriteHandler] } });

        const failed = failedAsserts(assert);
        expect(failed).to.include('The sprite component system is installed by featureSprites. Add it to AppOptions#features instead of listing the system in AppOptions#componentSystems.');
        expect(failed).to.include('The texture atlas handler is installed by featureTextureAtlasAssets. Add it to AppOptions#features instead of listing the handler in AppOptions#resourceHandlers.');
        expect(failed).to.include('The sprite handler is installed by featureTextureAtlasAssets. Add it to AppOptions#features instead of listing the handler in AppOptions#resourceHandlers.');
    });
});
