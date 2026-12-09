import { expect } from 'chai';
import { restore, spy } from 'sinon';

import { Color } from '../../../../src/core/math/color.js';
import { Vec2 } from '../../../../src/core/math/vec2.js';
import { Vec4 } from '../../../../src/core/math/vec4.js';
import { Asset } from '../../../../src/framework/asset/asset.js';
import { SPRITETYPE_ANIMATED, SPRITETYPE_SIMPLE } from '../../../../src/framework/components/sprite/constants.js';
import { SpriteAnimationClip } from '../../../../src/framework/components/sprite/sprite-animation-clip.js';
import { Entity } from '../../../../src/framework/entity.js';
import { FILTER_LINEAR, FILTER_NEAREST, PIXELFORMAT_SRGBA8 } from '../../../../src/platform/graphics/constants.js';
import { Texture } from '../../../../src/platform/graphics/texture.js';
import { SPRITE_RENDERMODE_SIMPLE, SPRITE_RENDERMODE_TILED } from '../../../../src/scene/constants.js';
import { Sprite } from '../../../../src/scene/sprite.js';
import { TextureAtlas } from '../../../../src/scene/texture-atlas.js';
import { createApp } from '../../../app.mjs';
import { jsdomSetup, jsdomTeardown } from '../../../jsdom.mjs';

describe('SpriteComponent', function () {
    let app;
    let atlasAsset = null;
    let spriteAsset = null;
    let spriteAsset2 = null;

    const loadAssets = function (cb) {
        let i = 0;
        const check = function () {
            i++;
            if (i === 3) {
                return true;
            }
            return false;

        };

        atlasAsset = new Asset('red-atlas', 'textureatlas', {
            url: '/test/assets/sprites/red-atlas.json'
        });

        spriteAsset = new Asset('red-sprite', 'sprite', {
            url: '/test/assets/sprites/red-sprite.json'
        });

        spriteAsset2 = new Asset('red-sprite-2', 'sprite', {
            url: '/test/assets/sprites/red-sprite.json'
        });

        app.assets.add(atlasAsset);
        app.assets.add(spriteAsset);
        app.assets.add(spriteAsset2);

        app.assets.load(atlasAsset);
        app.assets.load(spriteAsset);
        app.assets.load(spriteAsset2);

        atlasAsset.ready(function () {
            if (check()) cb();
        });

        spriteAsset.ready(function () {
            if (check()) cb();
        });

        spriteAsset2.ready(function () {
            if (check()) cb();
        });
    };

    beforeEach(function (done) {
        jsdomSetup();
        app = createApp();

        loadAssets(done);
    });

    afterEach(function () {
        app?.destroy();
        app = null;
        jsdomTeardown();
        atlasAsset = null;
        spriteAsset = null;
        spriteAsset2 = null;
    });

    it('Add new Component', function () {
        const e = new Entity();

        e.addComponent('sprite');

        expect(e.sprite).to.exist;
    });

    it('Defaults type to SPRITETYPE_SIMPLE', function () {
        expect(new Entity().addComponent('sprite').type).to.equal(SPRITETYPE_SIMPLE);
        expect(new Entity().addComponent('sprite', { type: undefined }).type).to.equal(SPRITETYPE_SIMPLE);
    });

    [true, false].forEach((tintBeforeSprite) => {
        it(`Converts sRGB tint set ${tintBeforeSprite ? 'before' : 'after'} the sprite is assigned`, function () {
            const e = new Entity();
            app.root.addChild(e);
            e.addComponent('sprite');

            const color = new Color(0.5, 0.25, 0.75);
            e.sprite.opacity = 0.4;

            if (!tintBeforeSprite) {
                e.sprite.spriteAsset = spriteAsset;
            }

            e.sprite.color = color;

            if (tintBeforeSprite) {
                e.sprite.spriteAsset = spriteAsset;
            }

            const meshColor = e.sprite._meshInstance.getParameter('mesh_color').data;
            expect(meshColor).to.have.lengthOf(4);
            expect(meshColor[0]).to.be.closeTo(0.214041, 0.000001);
            expect(meshColor[1]).to.be.closeTo(0.050876, 0.000001);
            expect(meshColor[2]).to.be.closeTo(0.522522, 0.000001);
            expect(meshColor[3]).to.be.closeTo(0.4, 0.000001);
            expect(e.sprite.color.r).to.equal(0.5);
            expect(e.sprite.color.g).to.equal(0.25);
            expect(e.sprite.color.b).to.equal(0.75);
            expect(color).to.deep.equal(new Color(0.5, 0.25, 0.75));
            expect(e.sprite.opacity).to.equal(0.4);
            expect(e.sprite._meshInstance.getParameter('material_emissive')).to.be.undefined;
            expect(e.sprite._meshInstance.getParameter('material_opacity')).to.be.undefined;
        });
    });

    it('Updates color and opacity independently without changing another sprite or the shared material', function () {
        const a = new Entity();
        const b = new Entity();
        app.root.addChild(a);
        app.root.addChild(b);
        a.addComponent('sprite', { spriteAsset });
        b.addComponent('sprite', { spriteAsset });

        const material = a.sprite._meshInstance.material;
        expect(b.sprite._meshInstance.material).to.equal(material);
        const meshColor = a.sprite._meshInstance.getParameter('mesh_color').data;
        expect(Array.from(meshColor)).to.deep.equal([1, 1, 1, 1]);

        a.sprite.opacity = 0.25;
        expect(Array.from(meshColor)).to.deep.equal([1, 1, 1, 0.25]);
        a.sprite.color = new Color(0.5, 0.25, 0.75, 0);
        expect(meshColor[3]).to.equal(0.25);
        const rgb = Array.from(meshColor).slice(0, 3);
        a.sprite.opacity = 0.75;
        expect(Array.from(meshColor).slice(0, 3)).to.deep.equal(rgb);
        expect(meshColor[3]).to.equal(0.75);
        expect(a.sprite._meshInstance.getParameter('mesh_color').data).to.equal(meshColor);
        expect(Array.from(b.sprite._meshInstance.getParameter('mesh_color').data)).to.deep.equal([1, 1, 1, 1]);
        expect(material.emissive).to.deep.equal(new Color(1, 1, 1));
        expect(material.opacity).to.equal(1);
        expect(material.getParameter('mesh_color')).to.be.undefined;
    });

    it('Enables mesh color on all shared sprite material variants', function () {
        const system = app.systems.sprite;
        for (const material of [system.defaultMaterial, system.default9SlicedMaterialSlicedMode, system.default9SlicedMaterialTiledMode]) {
            expect(material.defines.get('MESH_COLOR')).to.equal(true);
        }
    });

    // A tiled sprite of a 40 x 20 frame whose 6 pixel ends and 2 pixel top border leave a 28 x 18
    // middle to repeat
    const createTiledSprite = function (textureOptions) {
        const atlas = new TextureAtlas();
        atlas.texture = new Texture(app.graphicsDevice, { width: 64, height: 32, ...textureOptions });
        atlas.frames = {
            tile: { rect: new Vec4(4, 8, 40, 20), pivot: new Vec2(0.5, 0.5), border: new Vec4(6, 0, 6, 2) }
        };
        const sprite = new Sprite(app.graphicsDevice, {
            atlas,
            frameKeys: ['tile'],
            pixelsPerUnit: 1,
            renderMode: SPRITE_RENDERMODE_TILED
        });

        const e = new Entity();
        app.root.addChild(e);
        e.addComponent('sprite', { sprite, width: 100, height: 20 });
        return e;
    };

    it('Keeps nearest tiled sampling half a texel inside the repeating middle of the frame', function () {
        const e = createTiledSprite({ minFilter: FILTER_NEAREST, magFilter: FILTER_NEAREST });

        const halfTexel = e.sprite._meshInstance.getParameter('tileHalfTexel').data;
        expect(halfTexel[0]).to.be.closeTo(0.5 / 28, 1e-7);
        expect(halfTexel[1]).to.be.closeTo(0.5 / 18, 1e-7);
    });

    it('Lets linear tiled sampling blend across the seams of the repeating middle', function () {
        const e = createTiledSprite();

        const halfTexel = e.sprite._meshInstance.getParameter('tileHalfTexel').data;
        expect(halfTexel[0]).to.equal(0);
        expect(halfTexel[1]).to.equal(0);
    });

    it('Lets tiled sampling of mixed filters blend across the seams of the repeating middle', function () {
        for (const [minFilter, magFilter] of [[FILTER_NEAREST, FILTER_LINEAR], [FILTER_LINEAR, FILTER_NEAREST]]) {
            const e = createTiledSprite({ minFilter, magFilter });

            const halfTexel = e.sprite._meshInstance.getParameter('tileHalfTexel').data;
            expect(halfTexel[0]).to.equal(0);
            expect(halfTexel[1]).to.equal(0);
        }
    });

    it('Follows changes to the texture filtering of a tiled frame', function () {
        const e = createTiledSprite({ minFilter: FILTER_NEAREST, magFilter: FILTER_NEAREST });
        const texture = e.sprite.sprite.atlas.texture;
        const halfTexel = e.sprite._meshInstance.getParameter('tileHalfTexel').data;

        texture.minFilter = FILTER_LINEAR;
        texture.magFilter = FILTER_LINEAR;
        app.update(0.1);
        expect(halfTexel[0]).to.equal(0);
        expect(halfTexel[1]).to.equal(0);

        texture.minFilter = FILTER_NEAREST;
        texture.magFilter = FILTER_NEAREST;
        app.update(0.1);
        expect(halfTexel[0]).to.be.closeTo(0.5 / 28, 1e-7);
        expect(halfTexel[1]).to.be.closeTo(0.5 / 18, 1e-7);
    });

    it('Stops following the texture filtering of a tiled frame once it is gone', function () {
        const e = createTiledSprite({ minFilter: FILTER_NEAREST, magFilter: FILTER_NEAREST });
        const tileHalfTexels = app.systems.sprite._tileHalfTexels;
        expect(tileHalfTexels.size).to.equal(1);

        e.sprite.sprite.renderMode = SPRITE_RENDERMODE_SIMPLE;
        expect(tileHalfTexels.size).to.equal(0);

        e.sprite.sprite.renderMode = SPRITE_RENDERMODE_TILED;
        expect(tileHalfTexels.size).to.equal(1);

        e.destroy();
        expect(tileHalfTexels.size).to.equal(0);
    });

    it('Add / Remove Component', function () {
        const e = new Entity();

        e.addComponent('sprite', {});

        expect(e.sprite).to.exist;

        e.removeComponent('sprite');

        expect(!e.sprite).to.exist;
    });

    it('Remove after destroy', function () {
        const e = new Entity();
        e.addComponent('sprite', {
            spriteAsset: spriteAsset
        });

        e.destroy();

        expect(!e.sprite).to.exist;
    });

    it('Sprites assets unbound on destroy', function () {
        expect(!spriteAsset.hasEvent('add')).to.exist;
        expect(!spriteAsset.hasEvent('load')).to.exist;
        expect(!spriteAsset.hasEvent('remove')).to.exist;

        const e = new Entity();
        e.addComponent('sprite', {
            spriteAsset: spriteAsset
        });

        e.destroy();

        expect(!spriteAsset.hasEvent('add')).to.exist;
        expect(!spriteAsset.hasEvent('load')).to.exist;
        expect(!spriteAsset.hasEvent('remove')).to.exist;
    });

    it('Sprites assets unbound when reset', function () {
        expect(!spriteAsset.hasEvent('add')).to.exist;
        expect(!spriteAsset.hasEvent('load')).to.exist;
        expect(!spriteAsset.hasEvent('remove')).to.exist;

        const e = new Entity();
        e.addComponent('sprite', {
            spriteAsset: spriteAsset
        });

        e.sprite.spriteAsset = spriteAsset2;

        expect(!spriteAsset.hasEvent('add')).to.exist;
        expect(!spriteAsset.hasEvent('load')).to.exist;
        expect(!spriteAsset.hasEvent('remove')).to.exist;
    });

    describe('clips that play a sprite', function () {
        // a sprite of four frames of an atlas built in code, with no sprite asset
        const createSprite = () => {
            const device = app.graphicsDevice;
            const atlas = new TextureAtlas();
            atlas.frames = {};
            for (let i = 0; i < 4; i++) {
                atlas.setFrame(`walk-${i}`, {
                    rect: new Vec4(i * 16, 0, 16, 16),
                    pivot: new Vec2(0.5, 0.5),
                    border: new Vec4()
                });
            }
            atlas.texture = new Texture(device, { width: 64, height: 16, format: PIXELFORMAT_SRGBA8 });
            return new Sprite(device, {
                atlas,
                frameKeys: ['walk-0', 'walk-1', 'walk-2', 'walk-3'],
                pixelsPerUnit: 16
            });
        };

        it('plays a clip added with a sprite', function () {
            const sprite = createSprite();
            const e = new Entity();
            e.addComponent('sprite', { type: SPRITETYPE_ANIMATED });
            app.root.addChild(e);

            const clip = e.sprite.addClip({ name: 'walk', fps: 10, loop: true, sprite });
            expect(clip.sprite).to.equal(sprite);

            e.sprite.play('walk');
            expect(e.sprite.currentClip).to.equal(clip);
            expect(e.sprite._meshInstance.mesh).to.equal(sprite.meshes[0]);

            app.systems.fire('update', 0.15);
            expect(e.sprite.frame).to.equal(1);
            expect(e.sprite._meshInstance.mesh).to.equal(sprite.meshes[1]);

            sprite.atlas.destroy();
            sprite.destroy();
        });

        it('takes the sprite of a clip with a sprite asset from the asset', function () {
            const sprite = createSprite();
            const e = new Entity();
            e.addComponent('sprite', { type: SPRITETYPE_ANIMATED });

            const clip = e.sprite.addClip({ name: 'walk', fps: 10, loop: true, spriteAsset, sprite });
            expect(clip.spriteAsset).to.equal(spriteAsset.id);
            expect(clip.sprite).to.equal(spriteAsset.resource);

            sprite.atlas.destroy();
            sprite.destroy();
        });

        it('names a clip of the component data by its key', function () {
            const sprite = createSprite();
            const e = new Entity();
            e.addComponent('sprite', {
                type: SPRITETYPE_ANIMATED,
                clips: {
                    walk: { fps: 10, loop: true, sprite },
                    other: { name: 'run', fps: 20, loop: false, sprite }
                },
                autoPlayClip: 'walk'
            });
            app.root.addChild(e);

            expect(Object.keys(e.sprite.clips)).to.have.members(['walk', 'run']);
            expect(e.sprite.clip('walk').name).to.equal('walk');
            expect(e.sprite.clip('walk').sprite).to.equal(sprite);
            expect(e.sprite.clip('run').fps).to.equal(20);
            expect(e.sprite.currentClip.name).to.equal('walk');
            expect(e.sprite.currentClip.isPlaying).to.equal(true);

            sprite.atlas.destroy();
            sprite.destroy();
        });

        it('names a clip set through the clips property by its key', function () {
            const sprite = createSprite();
            const e = new Entity();
            e.addComponent('sprite', { type: SPRITETYPE_ANIMATED });

            e.sprite.clips = { walk: { fps: 10, loop: true, sprite } };
            const clip = e.sprite.clip('walk');
            expect(clip.name).to.equal('walk');
            expect(clip.sprite).to.equal(sprite);

            // setting the same entry again updates the clip rather than adding another
            e.sprite.clips = { walk: { fps: 5, loop: false, sprite } };
            expect(e.sprite.clip('walk')).to.equal(clip);
            expect(clip.fps).to.equal(5);
            expect(Object.keys(e.sprite.clips)).to.deep.equal(['walk']);

            sprite.atlas.destroy();
            sprite.destroy();
        });

        it('clones the clips with their sprites', function () {
            const sprite = createSprite();
            const e = new Entity();
            e.addComponent('sprite', {
                type: SPRITETYPE_ANIMATED,
                clips: { walk: { fps: 10, loop: true, sprite } },
                autoPlayClip: 'walk'
            });
            app.root.addChild(e);

            const clone = e.clone();
            app.root.addChild(clone);

            expect(clone.sprite.clip('walk')).to.not.equal(e.sprite.clip('walk'));
            expect(clone.sprite.clip('walk').sprite).to.equal(sprite);
            expect(clone.sprite.clip('walk').fps).to.equal(10);
            expect(clone.sprite.currentClip.name).to.equal('walk');
            expect(clone.sprite.currentClip.isPlaying).to.equal(true);
            expect(clone.sprite._meshInstance.mesh).to.equal(sprite.meshes[0]);

            sprite.atlas.destroy();
            sprite.destroy();
        });

        describe('the system update', function () {
            afterEach(function () {
                restore();
            });

            const addAnimated = (sprite) => {
                const e = new Entity();
                e.addComponent('sprite', { type: SPRITETYPE_ANIMATED });
                e.sprite.addClip({ name: 'walk', fps: 10, loop: true, sprite });
                e.sprite.addClip({ name: 'run', fps: 10, loop: true, sprite });
                app.root.addChild(e);
                return e;
            };

            it('advances only the clips that are playing', function () {
                const sprite = createSprite();

                for (let i = 0; i < 3; i++) {
                    const e = new Entity();
                    e.addComponent('sprite', { type: SPRITETYPE_SIMPLE, sprite });
                    app.root.addChild(e);
                }

                addAnimated(sprite);
                const paused = addAnimated(sprite);
                paused.sprite.play('walk');
                paused.sprite.pause();
                const stopped = addAnimated(sprite);
                stopped.sprite.play('walk');
                stopped.sprite.stop();
                const playing = addAnimated(sprite);
                const clip = playing.sprite.play('walk');

                const update = spy(SpriteAnimationClip.prototype, '_update');
                app.systems.fire('update', 0.15);
                expect(update.callCount).to.equal(1);
                expect(update.firstCall.thisValue).to.equal(clip);
                expect(playing.sprite.frame).to.equal(1);

                sprite.atlas.destroy();
                sprite.destroy();
            });

            it('advances a clip again once it is resumed or played again', function () {
                const sprite = createSprite();
                const e = addAnimated(sprite);

                e.sprite.play('walk');
                e.sprite.pause();
                app.systems.fire('update', 0.15);
                expect(e.sprite.frame).to.equal(0);

                e.sprite.resume();
                app.systems.fire('update', 0.15);
                expect(e.sprite.frame).to.equal(1);

                e.sprite.stop();
                app.systems.fire('update', 0.15);
                expect(e.sprite.frame).to.equal(0);

                e.sprite.play('walk');
                app.systems.fire('update', 0.15);
                expect(e.sprite.frame).to.equal(1);

                sprite.atlas.destroy();
                sprite.destroy();
            });

            it('stops advancing a clip that ends, and advances the clip played after it', function () {
                const sprite = createSprite();
                const e = addAnimated(sprite);
                const walk = e.sprite.clip('walk');
                walk.loop = false;

                const run = e.sprite.clip('run');
                e.sprite.on('end', () => e.sprite.play('run'));

                e.sprite.play('walk');
                app.systems.fire('update', 0.5);
                expect(walk.isPlaying).to.equal(false);
                expect(e.sprite.currentClip).to.equal(run);
                // the clip played from the end event starts on the next update
                expect(e.sprite.frame).to.equal(0);

                const update = spy(SpriteAnimationClip.prototype, '_update');
                app.systems.fire('update', 0.15);
                expect(update.callCount).to.equal(1);
                expect(update.firstCall.thisValue).to.equal(run);
                expect(e.sprite.frame).to.equal(1);

                sprite.atlas.destroy();
                sprite.destroy();
            });

            it('advances a clip made current during the update on the next update, whatever its position in the set', function () {
                const sprite = createSprite();

                // the clip to make current is already playing, registered before or after the
                // clip whose end event makes it current
                const setup = (runFirst) => {
                    const e = addAnimated(sprite);
                    e.sprite.clip('walk').loop = false;
                    e.sprite.on('end', () => e.sprite.play('run'));
                    if (runFirst) {
                        e.sprite.clip('run').play();
                        e.sprite.play('walk');
                    } else {
                        e.sprite.play('walk');
                        e.sprite.clip('run').play();
                    }
                    return e;
                };
                const before = setup(true);
                const after = setup(false);

                app.systems.fire('update', 0.5);
                for (const e of [before, after]) {
                    expect(e.sprite.currentClip).to.equal(e.sprite.clip('run'));
                    expect(e.sprite.frame).to.equal(0);
                }

                app.systems.fire('update', 0.15);
                for (const e of [before, after]) {
                    expect(e.sprite.frame).to.equal(1);
                }

                sprite.atlas.destroy();
                sprite.destroy();
            });

            it('advances a clip played directly only once it becomes the current clip', function () {
                const sprite = createSprite();
                const e = addAnimated(sprite);
                const walk = e.sprite.clip('walk');

                // a clip played directly keeps playing, but only the current clip advances, so
                // the system stops visiting it
                walk.play();
                expect(e.sprite.currentClip).to.not.equal(walk);
                app.systems.fire('update', 0.15);
                expect(walk.frame).to.equal(0);
                expect(app.systems.sprite._playingClips.has(walk)).to.equal(false);

                // playing it through the component makes it current, although it already plays
                e.sprite.play('walk');
                app.systems.fire('update', 0.15);
                expect(e.sprite.frame).to.equal(1);

                sprite.atlas.destroy();
                sprite.destroy();
            });

            it('does not advance a clip played while its entity is disabled until it is enabled', function () {
                const sprite = createSprite();
                const e = addAnimated(sprite);

                e.enabled = false;
                e.sprite.play('walk');
                app.systems.fire('update', 0.15);
                expect(e.sprite.frame).to.equal(0);
                expect(e.sprite.clip('walk').isPlaying).to.equal(true);

                e.enabled = true;
                app.systems.fire('update', 0.15);
                expect(e.sprite.frame).to.equal(1);

                sprite.atlas.destroy();
                sprite.destroy();
            });

            it('advances each clip once per update after an event handler throws', function () {
                const sprite = createSprite();
                const e = addAnimated(sprite);
                e.sprite.play('walk');
                e.sprite.once('loop', () => {
                    throw new Error('handler error');
                });

                // the clip lasts 0.4 seconds, so this update loops it
                expect(() => app.systems.fire('update', 1)).to.throw('handler error');

                const update = spy(SpriteAnimationClip.prototype, '_update');
                app.systems.fire('update', 0.15);
                expect(update.callCount).to.equal(1);

                sprite.atlas.destroy();
                sprite.destroy();
            });

            it('no longer visits a playing clip that is removed while it is not the current clip', function () {
                const sprite = createSprite();
                const e = addAnimated(sprite);
                e.sprite.play('walk');
                const run = e.sprite.clip('run');
                run.play();
                e.sprite.removeClip('run');

                const update = spy(SpriteAnimationClip.prototype, '_update');
                app.systems.fire('update', 0.15);
                expect(update.callCount).to.equal(1);
                expect(update.firstCall.thisValue).to.equal(e.sprite.clip('walk'));
                expect(app.systems.sprite._playingClips.has(run)).to.equal(false);

                // playing the removed clip again through a kept reference does not keep it either
                run.stop();
                run.play();
                app.systems.fire('update', 0.15);
                expect(app.systems.sprite._playingClips.has(run)).to.equal(false);

                sprite.atlas.destroy();
                sprite.destroy();
            });

            it('no longer visits the clips of a destroyed entity', function () {
                const sprite = createSprite();
                const e = addAnimated(sprite);
                e.sprite.play('walk');
                // a clip that is playing but not the current one
                e.sprite.clip('run').play();
                e.destroy();

                const update = spy(SpriteAnimationClip.prototype, '_update');
                app.systems.fire('update', 0.15);
                expect(update.callCount).to.equal(0);

                sprite.atlas.destroy();
                sprite.destroy();
            });
        });
    });

});
