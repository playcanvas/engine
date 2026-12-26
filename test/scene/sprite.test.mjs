import { expect } from 'chai';

import { Vec2 } from '../../src/core/math/vec2.js';
import { Vec4 } from '../../src/core/math/vec4.js';
import { PIXELFORMAT_SRGBA8 } from '../../src/platform/graphics/constants.js';
import { Texture } from '../../src/platform/graphics/texture.js';
import { Sprite } from '../../src/scene/sprite.js';
import { TextureAtlas } from '../../src/scene/texture-atlas.js';
import { createApp } from '../app.mjs';
import { jsdomSetup, jsdomTeardown } from '../jsdom.mjs';

describe('Sprite', function () {

    let app;
    let atlas;

    // an atlas of numbered walk frames, each 16x16
    const createAtlas = (frameCount = 3) => {
        const result = new TextureAtlas();
        result.frames = {};
        for (let i = 0; i < frameCount; i++) {
            result.setFrame(`walk-${i}`, {
                rect: new Vec4(i * 16, 0, 16, 16),
                pivot: new Vec2(0.5, 0.5),
                border: new Vec4()
            });
        }
        result.texture = new Texture(app.graphicsDevice, {
            width: frameCount * 16,
            height: 16,
            format: PIXELFORMAT_SRGBA8
        });
        return result;
    };

    beforeEach(function () {
        jsdomSetup();
        app = createApp();
        atlas = createAtlas();
    });

    afterEach(function () {
        atlas?.destroy();
        atlas = null;
        app?.destroy();
        app = null;
        jsdomTeardown();
    });

    describe('#fromAtlas', function () {

        it('collects a numbered run of frames in sheet order', function () {
            const sprite = Sprite.fromAtlas(app.graphicsDevice, atlas, 'walk');

            expect(sprite.frameKeys).to.deep.equal(['walk-0', 'walk-1', 'walk-2']);
            expect(sprite.atlas).to.equal(atlas);
            expect(sprite.meshes).to.have.length(3);
        });

        it('orders a run by the numeric suffix, not the key text', function () {
            atlas.frames = {};
            for (const i of [1, 2, 10]) {
                atlas.setFrame(`walk-${i}`, {
                    rect: new Vec4(i * 16, 0, 16, 16),
                    pivot: new Vec2(0.5, 0.5),
                    border: new Vec4()
                });
            }

            const sprite = Sprite.fromAtlas(app.graphicsDevice, atlas, 'walk');

            expect(sprite.frameKeys).to.deep.equal(['walk-1', 'walk-2', 'walk-10']);
        });

        it('takes the frames of an explicit array as given', function () {
            const sprite = Sprite.fromAtlas(app.graphicsDevice, atlas, ['walk-2', 'walk-0']);

            expect(sprite.frameKeys).to.deep.equal(['walk-2', 'walk-0']);
        });

        it('shares a sprite between callers asking for the same frames', function () {
            const first = Sprite.fromAtlas(app.graphicsDevice, atlas, 'walk');
            const second = Sprite.fromAtlas(app.graphicsDevice, atlas, 'walk');

            expect(second).to.equal(first);
        });

        it('returns a new sprite for a different run of the same atlas', function () {
            atlas.setFrame('idle-0', {
                rect: new Vec4(0, 0, 16, 16),
                pivot: new Vec2(0.5, 0.5),
                border: new Vec4()
            });

            const walk = Sprite.fromAtlas(app.graphicsDevice, atlas, 'walk');
            const idle = Sprite.fromAtlas(app.graphicsDevice, atlas, 'idle');

            expect(idle).to.not.equal(walk);
            expect(idle.frameKeys).to.deep.equal(['idle-0']);
        });

        it('throws when no frame matches the run', function () {
            expect(() => Sprite.fromAtlas(app.graphicsDevice, atlas, 'jump'))
            .to.throw('no frames matched jump');
        });

        it('throws when an explicit array of frames is empty', function () {
            expect(() => Sprite.fromAtlas(app.graphicsDevice, atlas, []))
            .to.throw('no frames matched');
        });

        it('does not treat a prefix as a regular expression', function () {
            atlas.setFrame('walk.0', {
                rect: new Vec4(0, 0, 16, 16),
                pivot: new Vec2(0.5, 0.5),
                border: new Vec4()
            });

            expect(() => Sprite.fromAtlas(app.graphicsDevice, atlas, 'walk.'))
            .to.throw('no frames matched walk.');
        });
    });

    describe('#fromTexture', function () {

        it('shows the whole texture as one frame', function () {
            const texture = new Texture(app.graphicsDevice, {
                width: 64,
                height: 32,
                format: PIXELFORMAT_SRGBA8
            });

            const sprite = Sprite.fromTexture(app.graphicsDevice, texture);
            const frame = sprite.atlas.frames.all;

            expect(sprite.frameKeys).to.deep.equal(['all']);
            expect(sprite.atlas.texture).to.equal(texture);
            expect(frame.rect.x).to.equal(0);
            expect(frame.rect.y).to.equal(0);
            expect(frame.rect.z).to.equal(64);
            expect(frame.rect.w).to.equal(32);
            expect(frame.pivot.x).to.equal(0.5);
            expect(frame.pivot.y).to.equal(0.5);
            expect(sprite.meshes).to.have.length(1);
        });

        it('passes the sprite options through', function () {
            const texture = new Texture(app.graphicsDevice, {
                width: 64,
                height: 32,
                format: PIXELFORMAT_SRGBA8
            });

            const sprite = Sprite.fromTexture(app.graphicsDevice, texture, { pixelsPerUnit: 64 });

            expect(sprite.pixelsPerUnit).to.equal(64);
        });
    });
});
