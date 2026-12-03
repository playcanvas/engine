import { expect } from 'chai';

import { Vec2 } from '../../../../src/core/math/vec2.js';
import { Vec4 } from '../../../../src/core/math/vec4.js';
import { Asset } from '../../../../src/framework/asset/asset.js';
import { Entity } from '../../../../src/framework/entity.js';
import { Texture } from '../../../../src/platform/graphics/texture.js';
import { BLEND_NORMAL } from '../../../../src/scene/constants.js';
import { StandardMaterial } from '../../../../src/scene/materials/standard-material.js';
import { Sprite } from '../../../../src/scene/sprite.js';
import { TextureAtlas } from '../../../../src/scene/texture-atlas.js';
import { createApp } from '../../../app.mjs';
import { jsdomSetup, jsdomTeardown } from '../../../jsdom.mjs';

describe('ImageElement assets', function () {
    let app;

    // the assets the element asked the registry to load
    const requested = [];

    beforeEach(function () {
        jsdomSetup();
        app = createApp();

        // loading is completed by the tests, with finishLoad
        requested.length = 0;
        app.assets.load = (asset) => {
            requested.push(asset);
        };
    });

    afterEach(function () {
        app?.destroy();
        app = null;
        jsdomTeardown();
    });

    const createTexture = () => new Texture(app.graphicsDevice, { width: 4, height: 4 });

    const createAtlas = () => {
        const atlas = new TextureAtlas();
        atlas.texture = createTexture();
        atlas.frames = {
            0: { rect: new Vec4(0, 0, 4, 4), pivot: new Vec2(0.5, 0.5), border: new Vec4() }
        };
        return atlas;
    };

    const createSprite = (atlas = createAtlas()) => new Sprite(app.graphicsDevice, { atlas, frameKeys: ['0'] });

    // a material that blends, as the default UI layer has no opaque pass
    const createMaterial = () => {
        const material = new StandardMaterial();
        material.blendType = BLEND_NORMAL;
        return material;
    };

    // completes the load of an asset, as the registry does
    const finishLoad = (asset, resource) => {
        asset.resource = resource;
        asset.loaded = true;
        app.assets.fire('load', asset);
        app.assets.fire(`load:${asset.id}`, asset);
        asset.fire('load', asset);
    };

    const createAsset = (type, { id, add = true, resource, data } = {}) => {
        const asset = new Asset(type, type, null, data);
        if (id !== undefined) {
            asset.id = id;
        }
        if (resource) {
            asset.resource = resource;
            asset.loaded = true;
        }
        if (add) {
            app.assets.add(asset);
        }
        return asset;
    };

    const removeAsset = asset => app.assets.remove(asset);

    const createImage = (data, enabled = true) => {
        const entity = new Entity('image');
        entity.enabled = enabled;
        entity.addComponent('element', Object.assign({ type: 'image' }, data));
        app.root.addChild(entity);
        return entity;
    };

    // the number of listeners following an asset, on the asset itself or through the registry
    const listenerCount = (asset) => {
        let count = 0;
        for (const name of ['load', 'change', 'remove', 'unload']) {
            count += asset._callbacks.get(name)?.length ?? 0;
        }
        for (const name of ['add', 'load', 'remove', 'unload']) {
            count += app.assets._callbacks.get(`${name}:${asset.id}`)?.length ?? 0;
        }
        return count;
    };

    const isDefaultMaterial = material => app.systems.element.defaultImageMaterials.includes(material);

    // each asset slot of an image element, the property that holds its resource, and how to tell
    // that the slot has no resource
    const slots = [{
        name: 'texture',
        property: 'textureAsset',
        create: createTexture,
        isEmpty: value => value === null
    }, {
        name: 'material',
        property: 'materialAsset',
        create: createMaterial,
        isEmpty: isDefaultMaterial
    }, {
        name: 'sprite',
        property: 'spriteAsset',
        create: () => createSprite(),
        isEmpty: value => value === null
    }];

    for (const slot of slots) {
        describe(`#${slot.property}`, function () {

            it(`uses the ${slot.name} of an asset that is loaded`, function () {
                const resource = slot.create();
                const asset = createAsset(slot.name, { resource });
                const image = createImage({ [slot.property]: asset });

                expect(image.element[slot.name]).to.equal(resource);
                expect(image.element[slot.property]).to.equal(asset.id);
            });

            it(`loads an asset that is not loaded, and uses its ${slot.name} once it loads`, function () {
                const asset = createAsset(slot.name);
                const image = createImage({ [slot.property]: asset });

                expect(requested).to.include(asset);
                expect(slot.isEmpty(image.element[slot.name])).to.equal(true);

                const resource = slot.create();
                finishLoad(asset, resource);
                expect(image.element[slot.name]).to.equal(resource);
            });

            it('waits for an asset that is not in the registry yet', function () {
                const image = createImage({ [slot.property]: 123456 });
                expect(image.element[slot.property]).to.equal(123456);
                expect(slot.isEmpty(image.element[slot.name])).to.equal(true);

                const asset = createAsset(slot.name, { id: 123456 });
                expect(requested).to.include(asset);

                const resource = slot.create();
                finishLoad(asset, resource);
                expect(image.element[slot.name]).to.equal(resource);
            });

            it('uses an asset that is loaded when it is added to the registry', function () {
                const image = createImage({ [slot.property]: 123456 });

                const resource = slot.create();
                createAsset(slot.name, { id: 123456, resource });
                expect(image.element[slot.name]).to.equal(resource);
            });

            it('does not load the asset of a disabled element until it is enabled', function () {
                const asset = createAsset(slot.name);
                const image = createImage({ [slot.property]: asset }, false);
                expect(requested).to.not.include(asset);

                image.enabled = true;
                expect(requested).to.include(asset);

                const resource = slot.create();
                finishLoad(asset, resource);
                expect(image.element[slot.name]).to.equal(resource);
            });

            it('stops following an asset that is replaced', function () {
                const first = createAsset(slot.name);
                const secondResource = slot.create();
                const second = createAsset(slot.name, { resource: secondResource });
                const image = createImage({ [slot.property]: first });

                image.element[slot.property] = second;
                expect(image.element[slot.name]).to.equal(secondResource);
                expect(listenerCount(first)).to.equal(0);

                finishLoad(first, slot.create());
                expect(image.element[slot.name]).to.equal(secondResource);
                expect(image.element[slot.property]).to.equal(second.id);
            });

            it('stops following an asset when it is set to null', function () {
                const resource = slot.create();
                const asset = createAsset(slot.name, { resource });
                const image = createImage({ [slot.property]: asset });

                image.element[slot.property] = null;
                expect(image.element[slot.property]).to.equal(null);
                expect(slot.isEmpty(image.element[slot.name])).to.equal(true);
                expect(listenerCount(asset)).to.equal(0);
            });

            it('stops following an asset that is loading when it is set to null', function () {
                const asset = createAsset(slot.name);
                const image = createImage({ [slot.property]: asset });

                image.element[slot.property] = null;
                finishLoad(asset, slot.create());
                expect(slot.isEmpty(image.element[slot.name])).to.equal(true);
            });

            it('stops following its asset when the component is removed', function () {
                const asset = createAsset(slot.name);
                const image = createImage({ [slot.property]: asset });

                image.removeComponent('element');
                expect(listenerCount(asset)).to.equal(0);
                finishLoad(asset, slot.create());
            });

            it('stops waiting for an asset that is not in the registry when the entity is destroyed', function () {
                const image = createImage({ [slot.property]: 123456 });

                image.destroy();
                const asset = createAsset(slot.name, { id: 123456 });
                expect(requested).to.not.include(asset);
                expect(listenerCount(asset)).to.equal(0);
            });

            it(`uses the ${slot.name} of a loaded asset while the element is disabled`, function () {
                const resource = slot.create();
                const asset = createAsset(slot.name, { resource });
                const image = createImage({ [slot.property]: asset }, false);

                expect(image.element[slot.name]).to.equal(resource);
            });

            it('follows an asset once however often the element is disabled and enabled', function () {
                const asset = createAsset(slot.name);
                const image = createImage({ [slot.property]: asset });
                const count = listenerCount(asset);

                image.enabled = false;
                image.enabled = true;
                image.enabled = false;
                image.enabled = true;
                expect(listenerCount(asset)).to.equal(count);
            });

            it(`stops using the ${slot.name} of an asset that is unloaded, until it loads again`, function () {
                const asset = createAsset(slot.name, { resource: slot.create() });
                const image = createImage({ [slot.property]: asset });

                asset.unload();
                expect(slot.isEmpty(image.element[slot.name])).to.equal(true);
                expect(image.element[slot.property]).to.equal(asset.id);

                const resource = slot.create();
                finishLoad(asset, resource);
                expect(image.element[slot.name]).to.equal(resource);
            });

            it(`stops using the ${slot.name} of an asset that is removed from the registry`, function () {
                const asset = createAsset(slot.name, { resource: slot.create() });
                const image = createImage({ [slot.property]: asset });

                removeAsset(asset);
                expect(slot.isEmpty(image.element[slot.name])).to.equal(true);
                expect(image.element[slot.property]).to.equal(asset.id);
            });

            it(`keeps the asset when its own ${slot.name} is set`, function () {
                const resource = slot.create();
                const asset = createAsset(slot.name, { resource });
                const image = createImage({ [slot.property]: asset });

                image.element[slot.name] = resource;
                expect(image.element[slot.property]).to.equal(asset.id);
            });

            it(`stops following the asset when another ${slot.name} is set`, function () {
                const asset = createAsset(slot.name, { resource: slot.create() });
                const image = createImage({ [slot.property]: asset });

                const other = slot.create();
                image.element[slot.name] = other;
                expect(image.element[slot.name]).to.equal(other);
                expect(image.element[slot.property]).to.equal(null);
                expect(listenerCount(asset)).to.equal(0);
            });
        });
    }

    it('replaces a sprite asset with a texture asset', function () {
        const spriteAsset = createAsset('sprite', { resource: createSprite() });
        const texture = createTexture();
        const textureAsset = createAsset('texture', { resource: texture });
        const image = createImage({ spriteAsset });

        image.element.textureAsset = textureAsset;
        expect(image.element.texture).to.equal(texture);
        expect(image.element.spriteAsset).to.equal(null);
        expect(image.element.sprite).to.equal(null);
        expect(listenerCount(spriteAsset)).to.equal(0);
    });

    it('replaces a texture asset with a sprite asset', function () {
        const textureAsset = createAsset('texture', { resource: createTexture() });
        const sprite = createSprite();
        const spriteAsset = createAsset('sprite', { resource: sprite });
        const image = createImage({ textureAsset });

        image.element.spriteAsset = spriteAsset;
        expect(image.element.sprite).to.equal(sprite);
        expect(image.element.textureAsset).to.equal(null);
        expect(image.element.texture).to.equal(null);
        expect(listenerCount(textureAsset)).to.equal(0);
    });

    it('waits for the texture atlas of a sprite asset to load', function () {
        const atlasAsset = createAsset('textureatlas');
        const sprite = createSprite(null);
        const spriteAsset = createAsset('sprite', { resource: sprite, data: { textureAtlasAsset: atlasAsset.id } });
        const image = createImage({ spriteAsset });
        expect(image.element.sprite).to.equal(null);

        // the sprite asset handler gives the sprite its atlas when the atlas loads
        const atlas = createAtlas();
        sprite.atlas = atlas;
        finishLoad(atlasAsset, atlas);
        expect(image.element.sprite).to.equal(sprite);
    });

    it('stops waiting for a texture atlas when the sprite asset is set to null', function () {
        const atlasAsset = createAsset('textureatlas');
        const sprite = createSprite(null);
        const spriteAsset = createAsset('sprite', { resource: sprite, data: { textureAtlasAsset: atlasAsset.id } });
        const image = createImage({ spriteAsset });

        image.element.spriteAsset = null;
        expect(listenerCount(atlasAsset)).to.equal(0);

        const atlas = createAtlas();
        sprite.atlas = atlas;
        finishLoad(atlasAsset, atlas);
        expect(image.element.sprite).to.equal(null);
    });

    it('stops using a sprite whose asset is unloaded', function () {
        const spriteAsset = createAsset('sprite', { resource: createSprite() });
        const image = createImage({ spriteAsset });

        spriteAsset.unload();
        expect(image.element.sprite).to.equal(null);
    });
});
