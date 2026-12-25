import assert from 'node:assert/strict';

import { EventHandler } from '../../../../src/core/event-handler.js';
import { SpriteComponent } from '../../../../src/framework/components/sprite/component.js';
import { SpriteAnimationClip } from '../../../../src/framework/components/sprite/sprite-animation-clip.js';

describe('SpriteComponent asset override lifecycle', function () {
    for (const mode of ['sprite', 'atlas', 'control', 'reselect', 'remove', 'clear', 'switch', 'atlas-clean', 'missing-clean', 'destroy-clean']) {
        it(mode, function () {
            const assets = new EventHandler();
            const asset = Object.assign(new EventHandler(), { id: 41, data: { textureAtlasAsset: 43 } });
            const second = Object.assign(new EventHandler(), { id: 42, data: { textureAtlasAsset: 44 } });
            assets.get = id => (id === asset.id ? asset : id === second.id ? second : undefined);
            assets.load = () => {};
            const c = Object.assign(Object.create(SpriteComponent.prototype), { _system: { app: { assets } } });
            Object.defineProperty(c, 'system', { value: { app: { assets }, _removePlayingClip() {} } });
            Object.defineProperty(c, 'currentClip', { value: null });
            c._currentClip = new SpriteAnimationClip(c, { spriteAsset: 41 });
            c._defaultClip = c._currentClip;
            const atlas = new EventHandler();
            const original = Object.assign(new EventHandler(), { atlas: mode === 'atlas' ? null : atlas });
            const override = Object.assign(new EventHandler(), { atlas });
            if (mode === 'atlas') {
                asset.resource = original; asset.fire('load', asset);
            }
            if (mode !== 'control') c.sprite = override;
            if (mode === 'atlas') {
                original.atlas = atlas; assets.fire('load:43', { id: 43 });
            } else {
                asset.resource = original; asset.fire('load', asset);
            }
            if (mode === 'reselect') c.spriteAsset = 41;
            if (mode === 'remove') asset.fire('remove', asset);
            let special;
            if (mode === 'clear') {
                c.spriteAsset = null; asset.fire('load', asset); special = c.sprite === null && c.spriteAsset === null;
            }
            if (mode === 'switch') {
                second.resource = original; c.spriteAsset = 42; asset.fire('remove', asset); special = c.sprite === original && c.spriteAsset === 42;
            }
            if (mode === 'atlas-clean' || mode === 'destroy-clean') {
                c.spriteAsset = 41; original.atlas = null; asset.fire('load', asset);
                const watched = assets.hasEvent('load:43');
                original.atlas = atlas;
                if (mode === 'atlas-clean') c.sprite = override;
                else c._currentClip._destroy();
                special = watched && !assets.hasEvent('load:43');
            }
            if (mode === 'missing-clean') {
                c.spriteAsset = 99; const watched = assets.hasEvent('add:99'); c.spriteAsset = null; special = watched && !assets.hasEvent('add:99');
            }
            const pass = special ?? (c.sprite === ((mode === 'control' || mode === 'reselect') ? original : override));
            assert.equal(pass, true);
        });
    }
});
