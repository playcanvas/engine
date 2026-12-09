import { Debug } from '../../../core/debug.js';
import { Color } from '../../../core/math/color.js';
import {
    CULLFACE_NONE,
    PIXELFORMAT_SRGBA8
} from '../../../platform/graphics/constants.js';
import { Texture } from '../../../platform/graphics/texture.js';
import { BLEND_PREMULTIPLIED, SPRITE_RENDERMODE_SLICED, SPRITE_RENDERMODE_TILED } from '../../../scene/constants.js';
import { StandardMaterial } from '../../../scene/materials/standard-material.js';
import { SYSTEMORDER_SPRITE } from '../constants.js';
import { FEATURE_SPRITES } from '../../features/constants.js';
import { hasFeature } from '../../../scene/features/constants.js';
import { ComponentSystem } from '../system.js';
import { SpriteComponent } from './component.js';

/**
 * @import { AppBase } from '../../app-base.js'
 * @import { Entity } from '../../entity.js'
 * @import { Sprite } from '../../../scene/sprite.js'
 * @import { SpriteAnimationClip } from './sprite-animation-clip.js'
 */

/**
 * Options of the `sprite` component accepted by {@link SpriteComponentSystem} that differ from the
 * properties of {@link SpriteComponent}. Each replaces the same-named property of the options that
 * {@link Entity#addComponent} derives from the component class; see
 * {@link ComponentOptionsOverrides}.
 *
 * @typedef {object} SpriteComponentOptionsOverrides
 * @property {number | null} [batchGroupId] - Same as {@link SpriteComponent#batchGroupId}. `null`
 * selects no batch group.
 * @property {{ [name: string]: SpriteAnimationClip | { name?: string, fps?: number, loop?: boolean, spriteAsset?: number, sprite?: Sprite } }} [clips] -
 * Same as {@link SpriteComponent#clips}, also accepting the plain clip data of
 * {@link SpriteComponent#addClip}. The key of an entry names a clip that has no `name`.
 * @property {Color | number[]} [color] - Same as {@link SpriteComponent#color}, also accepting an
 * `[r, g, b]` array.
 * @ignore
 */

/**
 * Manages the {@link SpriteComponent}s of an application. Reach it through `app.systems.sprite`;
 * components are created with {@link Entity#addComponent}, never by calling the system directly.
 *
 * @category Graphics
 */
class SpriteComponentSystem extends ComponentSystem {
    /** @ignore */
    static order = SYSTEMORDER_SPRITE;

    /**
     * Create a new SpriteComponentSystem instance.
     *
     * @param {AppBase} app - The application.
     * @ignore
     */
    constructor(app) {
        super(app);

        this.id = 'sprite';

        Debug.assert(hasFeature(app.graphicsDevice, FEATURE_SPRITES), 'The sprite component system needs featureSprites, listed in AppOptions#features.');

        this.ComponentType = SpriteComponent;

        // default texture - make white so we can tint it with emissive color
        this._defaultTexture = null;

        // default material used by sprites
        this._defaultMaterial = null;

        // material used for 9-slicing in sliced mode
        this._default9SlicedMaterialSlicedMode = null;

        // material used for 9-slicing in tiled mode
        this._default9SlicedMaterialTiledMode = null;

        /**
         * The clips that have been played or resumed, and may need advancing. A clip leaves the
         * set at the first update that finds it stopped, paused or no longer the current clip of
         * its component, so the update visits only the animating clips, not every sprite.
         *
         * @type {Set<SpriteAnimationClip>}
         * @private
         */
        this._playingClips = new Set();

        /**
         * The clips played, resumed or made current during the current update, by an event of
         * another clip. They start advancing on the next update.
         *
         * @type {Set<SpriteAnimationClip>}
         * @private
         */
        this._clipsAddedInUpdate = new Set();

        /**
         * True while the update advances the clips.
         *
         * @type {boolean}
         * @private
         */
        this._updating = false;

        // sprite clips advance with the other animations, after the update of scripts
        this.app.systems.on('animationUpdate', this.onUpdate, this);
        this.on('beforeremove', this.onBeforeRemove, this);
    }

    set defaultMaterial(material) {
        this._defaultMaterial = material;
    }

    get defaultMaterial() {
        if (!this._defaultMaterial) {
            const texture = new Texture(this.app.graphicsDevice, {
                width: 1,
                height: 1,
                format: PIXELFORMAT_SRGBA8,
                name: 'sprite'
            });
            const pixels = new Uint8Array(texture.lock());
            pixels[0] = pixels[1] = pixels[2] = pixels[3] = 255;
            texture.unlock();

            const material = new StandardMaterial();
            // Sprite color is per-instance data, independent of the shared material uniforms.
            material.setDefine('MESH_COLOR', true);
            material.diffuse.set(0, 0, 0); // black diffuse color to prevent ambient light being included
            material.emissive.set(1, 1, 1);
            material.emissiveMap = texture;
            material.opacityMap = texture;
            material.opacityMapChannel = 'a';
            material.useLighting = false;
            material.useTonemap = false;
            material.useFog = false;
            material.useSkybox = false;
            material.blendType = BLEND_PREMULTIPLIED;
            material.depthWrite = false;
            material.pixelSnap = false;
            material.cull = CULLFACE_NONE; // don't cull because we might flipX or flipY which uses negative scale on the graph node
            material.update();

            this._defaultTexture = texture;
            this._defaultMaterial = material;
        }
        return this._defaultMaterial;
    }

    set default9SlicedMaterialSlicedMode(material) {
        this._default9SlicedMaterialSlicedMode = material;
    }

    get default9SlicedMaterialSlicedMode() {
        if (!this._default9SlicedMaterialSlicedMode) {
            const material = this.defaultMaterial.clone();
            material.nineSlicedMode = SPRITE_RENDERMODE_SLICED;
            material.update();

            this._default9SlicedMaterialSlicedMode = material;
        }
        return this._default9SlicedMaterialSlicedMode;
    }

    set default9SlicedMaterialTiledMode(material) {
        this._default9SlicedMaterialTiledMode = material;
    }

    get default9SlicedMaterialTiledMode() {
        if (!this._default9SlicedMaterialTiledMode) {
            const material = this.defaultMaterial.clone();
            material.nineSlicedMode = SPRITE_RENDERMODE_TILED;
            material.update();

            this._default9SlicedMaterialTiledMode = material;
        }
        return this._default9SlicedMaterialTiledMode;
    }

    destroy() {
        super.destroy();

        this.app.systems.off('animationUpdate', this.onUpdate, this);
        this._playingClips.clear();

        if (this._defaultTexture) {
            this._defaultTexture.destroy();
            this._defaultTexture = null;
        }
    }

    initializeComponentData(component, data, properties) {
        if (data.enabled !== undefined) {
            component.enabled = data.enabled;
        }

        if (data.type !== undefined) {
            component.type = data.type;
        }

        if (data.layers && Array.isArray(data.layers)) {
            component.layers = data.layers.slice(0);
        }

        if (data.drawOrder !== undefined) {
            component.drawOrder = data.drawOrder;
        }

        if (data.color !== undefined) {
            if (data.color instanceof Color) {
                component.color.set(data.color.r, data.color.g, data.color.b, data.opacity ?? 1);
            } else {
                component.color.set(data.color[0], data.color[1], data.color[2], data.opacity ?? 1);
            }

            /* eslint-disable no-self-assign */
            // force update
            component.color = component.color;
            /* eslint-enable no-self-assign */
        }

        if (data.opacity !== undefined) {
            component.opacity = data.opacity;
        }

        if (data.flipX !== undefined) {
            component.flipX = data.flipX;
        }

        if (data.flipY !== undefined) {
            component.flipY = data.flipY;
        }

        if (data.width !== undefined) {
            component.width = data.width;
        }

        if (data.height !== undefined) {
            component.height = data.height;
        }

        if (data.spriteAsset !== undefined) {
            component.spriteAsset = data.spriteAsset;
        }

        if (data.sprite) {
            component.sprite = data.sprite;
        }

        if (data.frame !== undefined) {
            component.frame = data.frame;
        }

        if (data.clips) {
            for (const name in data.clips) {
                component._addNamedClip(name, data.clips[name]);
            }
        }

        if (data.speed !== undefined)  {
            component.speed = data.speed;
        }

        if (data.autoPlayClip) {
            component.autoPlayClip = data.autoPlayClip;
        }

        component.batchGroupId = data.batchGroupId === undefined || data.batchGroupId === null ? -1 : data.batchGroupId;

        // pass an empty properties list as the enabled state is initialized above
        super.initializeComponentData(component, data, []);
    }

    cloneComponent(entity, clone) {
        const source = entity.sprite;

        return this.addComponent(clone, {
            enabled: source.enabled,
            type: source.type,
            spriteAsset: source.spriteAsset,
            sprite: source.sprite,
            width: source.width,
            height: source.height,
            frame: source.frame,
            color: source.color.clone(),
            opacity: source.opacity,
            flipX: source.flipX,
            flipY: source.flipY,
            speed: source.speed,
            clips: source.clips,
            autoPlayClip: source.autoPlayClip,
            batchGroupId: source.batchGroupId,
            drawOrder: source.drawOrder,
            layers: source.layers.slice(0)
        });
    }

    /**
     * Registers a clip that started or resumed playing, so the update advances it.
     *
     * @param {SpriteAnimationClip} clip - The clip.
     * @ignore
     */
    _addPlayingClip(clip) {
        this._playingClips.add(clip);
        if (this._updating) {
            this._clipsAddedInUpdate.add(clip);
        }
    }

    /**
     * Unregisters a clip that is being destroyed.
     *
     * @param {SpriteAnimationClip} clip - The clip.
     * @ignore
     */
    _removePlayingClip(clip) {
        this._playingClips.delete(clip);
    }

    onUpdate(dt) {
        const playing = this._playingClips;
        if (playing.size === 0) return;

        // iterating the set while events add and delete clips is safe: a clip added during the
        // iteration is visited, and skipped below
        const added = this._clipsAddedInUpdate;
        this._updating = true;

        try {
            for (const clip of playing) {
                const component = clip._component;

                // only the current clip advances, and a clip becomes current only through
                // SpriteComponent#play, which registers it again
                if (!clip._playing || clip._paused || component._currentClip !== clip) {
                    playing.delete(clip);
                    continue;
                }

                // a clip played, resumed or made current by an event earlier in this update
                // starts advancing on the next update, whatever its position in the set
                if (added.size > 0 && added.has(clip)) {
                    continue;
                }

                if (component.enabled && component.entity.enabled) {
                    clip._update(dt);
                }
            }
        } finally {
            // reset even when an event handler throws, so the next update advances these clips
            this._updating = false;
            added.clear();
        }
    }

    onBeforeRemove(entity, component) {
        component.onBeforeRemove();
    }
}

export { SpriteComponentSystem };
