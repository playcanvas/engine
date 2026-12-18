import { Debug } from '../../../core/debug.js';
import { math } from '../../../core/math/math.js';
import { Color } from '../../../core/math/color.js';
import { Vec2 } from '../../../core/math/vec2.js';
import { Vec4 } from '../../../core/math/vec4.js';
import {
    LAYERID_WORLD,
    SPRITE_RENDERMODE_SLICED, SPRITE_RENDERMODE_TILED
} from '../../../scene/constants.js';
import { BatchGroup } from '../../../scene/batching/batch-group.js';
import { GraphNode } from '../../../scene/graph-node.js';
import { MeshInstance } from '../../../scene/mesh-instance.js';
import { Component } from '../component.js';
import { SPRITETYPE_SIMPLE, SPRITETYPE_ANIMATED } from './constants.js';
import { SpriteAnimationClip } from './sprite-animation-clip.js';

/**
 * @import { Asset } from '../../asset/asset.js'
 * @import { Entity } from '../../entity.js'
 * @import { EventHandle } from '../../../core/event-handle.js'
 * @import { SpriteComponentSystem } from './system.js'
 * @import { Sprite } from '../../../scene/sprite.js'
 */

const PARAM_EMISSIVE_MAP = 'texture_emissiveMap';
const PARAM_OPACITY_MAP = 'texture_opacityMap';
const PARAM_COLOR = 'mesh_color';
const PARAM_INNER_OFFSET = 'innerOffset';
const PARAM_OUTER_SCALE = 'outerScale';
const PARAM_ATLAS_RECT = 'atlasRect';
const tempColor = new Color();

/**
 * The SpriteComponent enables an {@link Entity} to render a simple static sprite or sprite
 * animations. The {@link type} property can be set to either {@link SPRITETYPE_SIMPLE} to render
 * a single frame from a sprite asset, or {@link SPRITETYPE_ANIMATED} to play one or more
 * {@link SpriteAnimationClip}s.
 *
 * You should never need to use the SpriteComponent constructor directly. To add a
 * SpriteComponent to an {@link Entity}, use {@link Entity#addComponent}:
 *
 * ```javascript
 * const entity = new Entity();
 * entity.addComponent('sprite', {
 *     spriteAsset: spriteAsset
 * });
 * ```
 *
 * Once the SpriteComponent is added to the entity, you can access it via the
 * {@link Entity#sprite} property:
 *
 * ```javascript
 * entity.sprite.color = Color.RED; // Tint the sprite red
 *
 * console.log(entity.sprite.color);   // Get the sprite tint and print it
 * ```
 *
 * Relevant Engine API examples:
 *
 * - [Animated sprite](https://playcanvas.github.io/#/misc/animated-sprite)
 *
 * @hideconstructor
 * @category Graphics
 */
class SpriteComponent extends Component {
    /**
     * Fired when an animation clip starts playing. The handler is passed the
     * {@link SpriteAnimationClip} that started playing.
     *
     * @event
     * @example
     * entity.sprite.on('play', (clip) => {
     *     console.log(`Animation clip ${clip.name} started playing.`);
     * });
     */
    static EVENT_PLAY = 'play';

    /**
     * Fired when an animation clip is paused. The handler is passed the
     * {@link SpriteAnimationClip} that was paused.
     *
     * @event
     * @example
     * entity.sprite.on('pause', (clip) => {
     *     console.log(`Animation clip ${clip.name} paused.`);
     * });
     */
    static EVENT_PAUSE = 'pause';

    /**
     * Fired when an animation clip is resumed. The handler is passed the
     * {@link SpriteAnimationClip} that was resumed.
     *
     * @event
     * @example
     * entity.sprite.on('resume', (clip) => {
     *     console.log(`Animation clip ${clip.name} resumed.`);
     * });
     */
    static EVENT_RESUME = 'resume';

    /**
     * Fired when an animation clip is stopped. The handler is passed the
     * {@link SpriteAnimationClip} that was stopped.
     *
     * @event
     * @example
     * entity.sprite.on('stop', (clip) => {
     *     console.log(`Animation clip ${clip.name} stopped.`);
     * });
     */
    static EVENT_STOP = 'stop';

    /**
     * Fired when an animation clip stops playing because it reached its end. The handler is passed
     * the {@link SpriteAnimationClip} that ended.
     *
     * @event
     * @example
     * entity.sprite.on('end', (clip) => {
     *     console.log(`Animation clip ${clip.name} ended.`);
     * });
     */
    static EVENT_END = 'end';

    /**
     * Fired when an animation clip reached the end of its current loop. The handler is passed the
     * {@link SpriteAnimationClip} that looped.
     *
     * @event
     * @example
     * entity.sprite.on('loop', (clip) => {
     *     console.log(`Animation clip ${clip.name} looped.`);
     * });
     */
    static EVENT_LOOP = 'loop';

    /**
     * @type {EventHandle|null}
     * @private
     */
    _evtLayersChanged = null;

    /**
     * @type {EventHandle|null}
     * @private
     */
    _evtLayerAdded = null;

    /**
     * @type {EventHandle|null}
     * @private
     */
    _evtLayerRemoved = null;

    /** @private */
    _type = SPRITETYPE_SIMPLE;

    /** @private */
    _material = null;

    /** @private */
    _color = new Color(1, 1, 1, 1);

    /** @private */
    _colorUniform = new Float32Array(4);

    /** @private */
    _speed = 1;

    /** @private */
    _flipX = false;

    /** @private */
    _flipY = false;

    /** @private */
    _width = 1;

    /** @private */
    _height = 1;

    /** @private */
    _drawOrder = 0;

    /** @private */
    _layers = [LAYERID_WORLD]; // assign to the default world layer

    // 9-slicing

    /** @private */
    _outerScale = new Vec2(1, 1);

    /** @private */
    _outerScaleUniform = new Float32Array(2);

    /** @private */
    _innerOffset = new Vec4();

    /** @private */
    _innerOffsetUniform = new Float32Array(4);

    /** @private */
    _atlasRect = new Vec4();

    /** @private */
    _atlasRectUniform = new Float32Array(4);

    // batch groups

    /** @private */
    _batchGroupId = -1;

    // node / mesh instance

    /** @private */
    _node = new GraphNode();

    /**
     * @type {MeshInstance|null}
     * @private
     */
    _meshInstance = null;

    /** @private */
    _updateAabbFunc = null;

    /** @private */
    _inLayers = false;

    // animated sprites

    /**
     * @type {string|null}
     * @private
     */
    _autoPlayClip = null;

    /**
     * Dictionary of sprite animation clips.
     *
     * @type {Object<string, SpriteAnimationClip>}
     * @private
     */
    _clips = {};

    /**
     * @type {SpriteAnimationClip|null}
     * @private
     */
    _defaultClip = null;

    /**
     * The sprite animation clip currently playing.
     *
     * @type {SpriteAnimationClip|null}
     * @private
     */
    _currentClip = null;

    /**
     * Create a new SpriteComponent instance.
     *
     * @param {SpriteComponentSystem} system - The ComponentSystem that created this Component.
     * @param {Entity} entity - The Entity that this Component is attached to.
     */
    constructor(system, entity) {
        super(system, entity);

        this._material = system.defaultMaterial;

        entity.addChild(this._node);

        this._updateAabbFunc = this._updateAabb.bind(this);

        // create default clip for simple sprite type
        this._defaultClip = new SpriteAnimationClip(this, {
            name: this.entity.name,
            fps: 0,
            loop: false,
            spriteAsset: null
        });

        this._currentClip = this._defaultClip;
    }

    /**
     * Sets the type of the SpriteComponent. Can be:
     *
     * - {@link SPRITETYPE_SIMPLE}: The component renders a single frame from a sprite asset.
     * - {@link SPRITETYPE_ANIMATED}: The component can play sprite animation clips.
     *
     * Defaults to {@link SPRITETYPE_SIMPLE}.
     *
     * @type {string}
     */
    set type(value) {
        if (this._type === value) {
            return;
        }

        this._type = value;
        if (this._type === SPRITETYPE_SIMPLE) {
            this.stop();
            this._currentClip = this._defaultClip;

            if (this.enabled && this.entity.enabled) {
                this._currentClip.frame = this.frame;

                if (this._currentClip.sprite) {
                    this.addToLayers();
                } else {
                    this.removeFromLayers();
                }
            }

        } else if (this._type === SPRITETYPE_ANIMATED) {
            this.stop();

            if (this._autoPlayClip) {
                this._tryAutoPlay();
            }

            if (this._currentClip && this._currentClip.isPlaying && this.enabled && this.entity.enabled) {
                this.addToLayers();
            } else {
                this.removeFromLayers();
            }
        }
    }

    /**
     * Gets the type of the SpriteComponent.
     *
     * @type {string}
     */
    get type() {
        return this._type;
    }

    /**
     * Sets which frame from the current sprite asset to render.
     *
     * @type {number}
     */
    set frame(value) {
        this._currentClip.frame = value;
    }

    /**
     * Gets which frame from the current sprite asset to render.
     *
     * @type {number}
     */
    get frame() {
        return this._currentClip.frame;
    }

    /**
     * Sets the asset id or the {@link Asset} of the sprite to render. Only works for
     * {@link SPRITETYPE_SIMPLE} sprites.
     *
     * @type {number|Asset}
     */
    set spriteAsset(value) {
        this._defaultClip.spriteAsset = value;
    }

    /**
     * Gets the asset id or the {@link Asset} of the sprite to render.
     *
     * @type {number|Asset}
     */
    get spriteAsset() {
        return this._defaultClip._spriteAsset;
    }

    /**
     * Sets the current sprite.
     *
     * @type {Sprite}
     */
    set sprite(value) {
        this._currentClip.sprite = value;
    }

    /**
     * Gets the current sprite.
     *
     * @type {Sprite}
     */
    get sprite() {
        return this._currentClip.sprite;
    }

    // (private) {Material} material The material used to render a sprite.
    set material(value) {
        this._material = value;
        if (this._meshInstance) {
            this._meshInstance.material = value;
        }
    }

    get material() {
        return this._material;
    }

    /**
     * Sets the color tint of the sprite, specified in sRGB color space.
     *
     * @type {Color}
     */
    set color(value) {
        this._color.r = value.r;
        this._color.g = value.g;
        this._color.b = value.b;

        if (this._meshInstance) {
            this._updateColor();
        }
    }

    /**
     * Gets the color tint of the sprite in sRGB color space. Use the setter to update the tint.
     *
     * @type {Readonly<Color>}
     */
    get color() {
        return this._color;
    }

    /**
     * Sets the opacity of the sprite.
     *
     * @type {number}
     */
    set opacity(value) {
        this._color.a = value;
        if (this._meshInstance) {
            this._colorUniform[3] = value;
            this._meshInstance.setParameter(PARAM_COLOR, this._colorUniform);
        }
    }

    /**
     * Gets the opacity of the sprite.
     *
     * @type {number}
     */
    get opacity() {
        return this._color.a;
    }

    /**
     * Sets the dictionary that contains {@link SpriteAnimationClip}s. Each entry can also be the
     * data of a clip, as {@link addClip} takes it, in which case its key names a clip that has no
     * name.
     *
     * @type {Object<string, SpriteAnimationClip>}
     */
    set clips(value) {
        // if value is null remove all clips
        if (!value) {
            for (const name in this._clips) {
                this.removeClip(name);
            }
            return;
        }

        // remove existing clips not in new value
        // and update clips in both objects
        for (const name in this._clips) {
            let found = false;
            for (const key in value) {
                if ((value[key].name ?? key) === name) {
                    found = true;
                    this._clips[name].fps = value[key].fps;
                    this._clips[name].loop = value[key].loop;

                    if (value[key].hasOwnProperty('sprite')) {
                        this._clips[name].sprite = value[key].sprite;
                    } else if (value[key].hasOwnProperty('spriteAsset')) {
                        this._clips[name].spriteAsset = value[key].spriteAsset;
                    }

                    break;
                }
            }

            if (!found) {
                this.removeClip(name);
            }
        }

        // add clips that do not exist
        for (const key in value) {
            if (this._clips[value[key].name ?? key]) continue;

            this._addNamedClip(key, value[key]);
        }

        // auto play clip
        if (this._autoPlayClip) {
            this._tryAutoPlay();
        }

        // if the current clip doesn't have a sprite then remove the mesh instance from layers
        if (!this._currentClip || !this._currentClip.sprite) {
            this.removeFromLayers();
        }
    }

    /**
     * Gets the dictionary that contains {@link SpriteAnimationClip}s.
     *
     * @type {Object<string, SpriteAnimationClip>}
     */
    get clips() {
        return this._clips;
    }

    /**
     * Gets the current clip being played.
     *
     * @type {SpriteAnimationClip}
     */
    get currentClip() {
        return this._currentClip;
    }

    /**
     * Sets the global speed modifier used when playing sprite animation clips.
     *
     * @type {number}
     */
    set speed(value) {
        this._speed = value;
    }

    /**
     * Gets the global speed modifier used when playing sprite animation clips.
     *
     * @type {number}
     */
    get speed() {
        return this._speed;
    }

    /**
     * Sets whether to flip the X axis when rendering a sprite.
     *
     * @type {boolean}
     */
    set flipX(value) {
        if (this._flipX === value) return;

        this._flipX = value;
        this._updateTransform();
    }

    /**
     * Gets whether to flip the X axis when rendering a sprite.
     *
     * @type {boolean}
     */
    get flipX() {
        return this._flipX;
    }

    /**
     * Sets whether to flip the Y axis when rendering a sprite.
     *
     * @type {boolean}
     */
    set flipY(value) {
        if (this._flipY === value) return;

        this._flipY = value;
        this._updateTransform();
    }

    /**
     * Gets whether to flip the Y axis when rendering a sprite.
     *
     * @type {boolean}
     */
    get flipY() {
        return this._flipY;
    }

    /**
     * Sets the width of the sprite when rendering using 9-Slicing. The width and height are only
     * used when the render mode of the sprite asset is Sliced or Tiled.
     *
     * @type {number}
     */
    set width(value) {
        if (value === this._width) return;

        this._width = value;
        this._outerScale.x = this._width;

        if (this.sprite && (this.sprite.renderMode === SPRITE_RENDERMODE_TILED || this.sprite.renderMode === SPRITE_RENDERMODE_SLICED)) {
            this._updateTransform();
        }
    }

    /**
     * Gets the width of the sprite when rendering using 9-Slicing.
     *
     * @type {number}
     */
    get width() {
        return this._width;
    }

    /**
     * Sets the height of the sprite when rendering using 9-Slicing. The width and height are only
     * used when the render mode of the sprite asset is Sliced or Tiled.
     *
     * @type {number}
     */
    set height(value) {
        if (value === this._height) return;

        this._height = value;
        this._outerScale.y = this.height;

        if (this.sprite && (this.sprite.renderMode === SPRITE_RENDERMODE_TILED || this.sprite.renderMode === SPRITE_RENDERMODE_SLICED)) {
            this._updateTransform();
        }
    }

    /**
     * Gets the height of the sprite when rendering using 9-Slicing.
     *
     * @type {number}
     */
    get height() {
        return this._height;
    }

    /**
     * Sets the batch group for the sprite (see {@link BatchGroup}). Default is -1 (no group).
     *
     * @type {number}
     */
    set batchGroupId(value) {
        if (this._batchGroupId === value) {
            return;
        }

        const prev = this._batchGroupId;
        this._batchGroupId = value;

        if (this.entity.enabled && prev >= 0) {
            this.system.app.batcher?.remove(BatchGroup.SPRITE, prev, this.entity);
        }
        if (this.entity.enabled && value >= 0) {
            this.system.app.batcher?.insert(BatchGroup.SPRITE, value, this.entity);
        } else {
            // re-add the sprite mesh instance to layers in case it was removed by batching
            if (prev >= 0) {
                if (this._currentClip && this._currentClip.sprite && this.enabled && this.entity.enabled) {
                    this.addToLayers();
                }
            }
        }
    }

    /**
     * Gets the batch group for the sprite.
     *
     * @type {number}
     */
    get batchGroupId() {
        return this._batchGroupId;
    }

    /**
     * Sets the name of the clip to play automatically when the component is enabled.
     *
     * @type {string}
     */
    set autoPlayClip(value) {
        this._autoPlayClip = value instanceof SpriteAnimationClip ? value.name : value;
        this._tryAutoPlay();
    }

    /**
     * Gets the name of the clip to play automatically when the component is enabled.
     *
     * @type {string}
     */
    get autoPlayClip() {
        return this._autoPlayClip;
    }

    /**
     * Sets the draw order of the component. A higher value means that the component will be
     * rendered on top of other components in the same layer. This is not used unless the layer's
     * sort order is set to {@link SORTMODE_MANUAL}.
     *
     * @type {number}
     */
    set drawOrder(value) {
        this._drawOrder = value;
        if (this._meshInstance) {
            this._meshInstance.drawOrder = value;
        }
    }

    /**
     * Gets the draw order of the component.
     *
     * @type {number}
     */
    get drawOrder() {
        return this._drawOrder;
    }

    /**
     * Sets the array of layer IDs ({@link Layer#id}) to which this sprite should belong.
     *
     * @type {number[]}
     */
    set layers(value) {
        if (this._inLayers) {
            this.removeFromLayers();
        }

        this._layers = value;

        // early out
        if (!this._meshInstance) {
            return;
        }

        if (this.enabled && this.entity.enabled) {
            this.addToLayers();
        }
    }

    /**
     * Gets the array of layer IDs ({@link Layer#id}) to which this sprite belongs.
     *
     * @type {ReadonlyArray<number>}
     */
    get layers() {
        return this._layers;
    }

    get aabb() {
        if (this._meshInstance) {
            return this._meshInstance.aabb;
        }

        return null;
    }

    onEnable() {
        const app = this.system.app;
        const scene = app.scene;
        const layers = scene.layers;

        this._evtLayersChanged = scene.on('set:layers', this._onLayersChanged, this);

        if (layers) {
            this._evtLayerAdded = layers.on('add', this._onLayerAdded, this);
            this._evtLayerRemoved = layers.on('remove', this._onLayerRemoved, this);
        }

        this.addToLayers();
        if (this._autoPlayClip) {
            this._tryAutoPlay();
        }

        if (this._batchGroupId >= 0) {
            app.batcher?.insert(BatchGroup.SPRITE, this._batchGroupId, this.entity);
        }
    }

    onDisable() {
        const app = this.system.app;
        const scene = app.scene;
        const layers = scene.layers;

        this._evtLayersChanged?.off();
        this._evtLayersChanged = null;

        if (layers) {
            this._evtLayerAdded?.off();
            this._evtLayerAdded = null;
            this._evtLayerRemoved?.off();
            this._evtLayerRemoved = null;
        }

        this.stop();
        this.removeFromLayers();


        if (this._batchGroupId >= 0) {
            app.batcher?.remove(BatchGroup.SPRITE, this._batchGroupId, this.entity);
        }
    }

    onBeforeRemove() {
        // removing a component does not disable it first, so undo what onEnable set up. This runs
        // before the clips are torn down below, as onDisable stops the current clip.
        if (this.enabled && this.entity.enabled) {
            this.onDisable();
        }

        this._currentClip = null;

        if (this._defaultClip) {
            this._defaultClip._destroy();
            this._defaultClip = null;
        }
        for (const key in this._clips) {
            this._clips[key]._destroy();
        }
        this._clips = null;

        this.removeFromLayers();

        this._node?.remove();
        this._node = null;

        if (this._meshInstance) {
            // make sure we decrease the ref counts materials and meshes
            this._meshInstance.material = null;
            this._meshInstance.mesh = null;
            this._meshInstance = null;
        }
    }

    /** @ignore */
    addToLayers() {
        if (this._inLayers) return;
        if (!this._meshInstance) return;

        const meshInstances = [this._meshInstance];

        for (let i = 0, len = this._layers.length; i < len; i++) {
            const layer = this.system.app.scene.layers.getLayerById(this._layers[i]);
            if (layer) {
                layer.addMeshInstances(meshInstances);
            }
        }

        this._inLayers = true;
    }

    /** @ignore */
    removeFromLayers() {
        if (!this._inLayers || !this._meshInstance) return;

        const meshInstances = [this._meshInstance];

        for (let i = 0, len = this._layers.length; i < len; i++) {
            const layer = this.system.app.scene.layers.getLayerById(this._layers[i]);
            if (layer) {
                layer.removeMeshInstances(meshInstances);
            }
        }

        this._inLayers = false;
    }

    /** @private */
    _updateColor() {
        // Color uniforms are in linear space.
        tempColor.linear(this._color);
        this._colorUniform[0] = tempColor.r;
        this._colorUniform[1] = tempColor.g;
        this._colorUniform[2] = tempColor.b;
        this._colorUniform[3] = this._color.a;
        this._meshInstance.setParameter(PARAM_COLOR, this._colorUniform);
    }

    // Set the desired mesh on the mesh instance
    _showFrame(frame) {
        if (!this.sprite) return;

        const mesh = this.sprite.meshes[frame];
        // if mesh is null then hide the mesh instance
        if (!mesh) {
            if (this._meshInstance) {
                this._meshInstance.mesh = null;
                this._meshInstance.visible = false;
            }

            return;
        }

        let material;
        if (this.sprite.renderMode === SPRITE_RENDERMODE_SLICED) {
            material = this.system.default9SlicedMaterialSlicedMode;
        } else if (this.sprite.renderMode === SPRITE_RENDERMODE_TILED) {
            material = this.system.default9SlicedMaterialTiledMode;
        } else {
            material = this.system.defaultMaterial;
        }

        // create mesh instance if it doesn't exist yet
        if (!this._meshInstance) {
            this._meshInstance = new MeshInstance(mesh, this._material, this._node);
            this._meshInstance.castShadows = false;
            this._meshInstance.receiveShadows = false;
            this._meshInstance.drawOrder = this._drawOrder;

            this._updateColor();

            // now that we created the mesh instance, add it to the layers
            if (this.enabled && this.entity.enabled) {
                this.addToLayers();
            }
        }

        // update material
        if (this._meshInstance.material !== material) {
            this._meshInstance.material = material;
        }

        // update mesh
        if (this._meshInstance.mesh !== mesh) {
            this._meshInstance.mesh = mesh;
            this._meshInstance.visible = true;
            // reset aabb
            this._meshInstance._aabbVer = -1;
        }

        // set texture params
        if (this.sprite.atlas && this.sprite.atlas.texture) {
            this._meshInstance.setParameter(PARAM_EMISSIVE_MAP, this.sprite.atlas.texture);
            this._meshInstance.setParameter(PARAM_OPACITY_MAP, this.sprite.atlas.texture);
        } else {
            // no texture so reset texture params
            this._meshInstance.deleteParameter(PARAM_EMISSIVE_MAP);
            this._meshInstance.deleteParameter(PARAM_OPACITY_MAP);
        }

        // for 9-sliced
        if (this.sprite.atlas && (this.sprite.renderMode === SPRITE_RENDERMODE_SLICED || this.sprite.renderMode === SPRITE_RENDERMODE_TILED)) {
            // set custom aabb function
            this._meshInstance._updateAabbFunc = this._updateAabbFunc;

            // calculate inner offset
            const frameData = this.sprite.atlas.frames[this.sprite.frameKeys[frame]];
            if (frameData) {
                const borderWidthScale = 2 / frameData.rect.z;
                const borderHeightScale = 2 / frameData.rect.w;

                this._innerOffset.set(
                    frameData.border.x * borderWidthScale,
                    frameData.border.y * borderHeightScale,
                    frameData.border.z * borderWidthScale,
                    frameData.border.w * borderHeightScale
                );

                const tex = this.sprite.atlas.texture;
                this._atlasRect.set(frameData.rect.x / tex.width,
                    frameData.rect.y / tex.height,
                    frameData.rect.z / tex.width,
                    frameData.rect.w / tex.height
                );

            } else {
                this._innerOffset.set(0, 0, 0, 0);
            }

            // set inner offset and atlas rect on mesh instance
            this._innerOffsetUniform[0] = this._innerOffset.x;
            this._innerOffsetUniform[1] = this._innerOffset.y;
            this._innerOffsetUniform[2] = this._innerOffset.z;
            this._innerOffsetUniform[3] = this._innerOffset.w;
            this._meshInstance.setParameter(PARAM_INNER_OFFSET, this._innerOffsetUniform);
            this._atlasRectUniform[0] = this._atlasRect.x;
            this._atlasRectUniform[1] = this._atlasRect.y;
            this._atlasRectUniform[2] = this._atlasRect.z;
            this._atlasRectUniform[3] = this._atlasRect.w;
            this._meshInstance.setParameter(PARAM_ATLAS_RECT, this._atlasRectUniform);
        } else {
            this._meshInstance._updateAabbFunc = null;
        }

        this._updateTransform();
    }

    _updateTransform() {
        // flip
        let scaleX = this.flipX ? -1 : 1;
        let scaleY = this.flipY ? -1 : 1;

        // pivot
        let posX = 0;
        let posY = 0;

        if (this.sprite && (this.sprite.renderMode === SPRITE_RENDERMODE_SLICED || this.sprite.renderMode === SPRITE_RENDERMODE_TILED)) {

            let w = 1;
            let h = 1;

            if (this.sprite.atlas) {
                const frameData = this.sprite.atlas.frames[this.sprite.frameKeys[this.frame]];
                if (frameData) {
                    // get frame dimensions
                    w = frameData.rect.z;
                    h = frameData.rect.w;

                    // update pivot
                    posX = (0.5 - frameData.pivot.x) * this._width;
                    posY = (0.5 - frameData.pivot.y) * this._height;
                }
            }

            // scale: apply PPU
            const scaleMulX = w / this.sprite.pixelsPerUnit;
            const scaleMulY = h / this.sprite.pixelsPerUnit;

            // scale borders if necessary instead of overlapping
            this._outerScale.set(Math.max(this._width, this._innerOffset.x * scaleMulX), Math.max(this._height, this._innerOffset.y * scaleMulY));

            scaleX *= scaleMulX;
            scaleY *= scaleMulY;

            this._outerScale.x /= scaleMulX;
            this._outerScale.y /= scaleMulY;

            // scale: shrinking below 1
            scaleX *= math.clamp(this._width / (this._innerOffset.x * scaleMulX), 0.0001, 1);
            scaleY *= math.clamp(this._height / (this._innerOffset.y * scaleMulY), 0.0001, 1);

            // update outer scale
            if (this._meshInstance) {
                this._outerScaleUniform[0] = this._outerScale.x;
                this._outerScaleUniform[1] = this._outerScale.y;
                this._meshInstance.setParameter(PARAM_OUTER_SCALE, this._outerScaleUniform);
            }
        }

        // scale
        this._node.setLocalScale(scaleX, scaleY, 1);
        // pivot
        this._node.setLocalPosition(posX, posY, 0);
    }

    // updates AABB while 9-slicing
    _updateAabb(aabb) {
        // pivot
        aabb.center.set(0, 0, 0);
        // size
        aabb.halfExtents.set(this._outerScale.x * 0.5, this._outerScale.y * 0.5, 0.001);
        // world transform
        aabb.setFromTransformedAabb(aabb, this._node.getWorldTransform());
        return aabb;
    }

    _tryAutoPlay() {
        if (!this._autoPlayClip) return;
        if (this.type !== SPRITETYPE_ANIMATED) return;

        const clip = this._clips[this._autoPlayClip];
        // if the clip exists and nothing else is playing play it
        if (clip && !clip.isPlaying && (!this._currentClip || !this._currentClip.isPlaying)) {
            if (this.enabled && this.entity.enabled) {
                this.play(clip.name);
            }
        }
    }

    _onLayersChanged(oldComp, newComp) {
        // store the new handles, so that onDisable can unsubscribe from the current composition
        this._evtLayerAdded?.off();
        this._evtLayerAdded = newComp.on('add', this._onLayerAdded, this);
        this._evtLayerRemoved?.off();
        this._evtLayerRemoved = newComp.on('remove', this._onLayerRemoved, this);

        if (this.enabled && this.entity.enabled) {
            this.addToLayers();
        }
    }

    _onLayerAdded(layer) {
        const index = this.layers.indexOf(layer.id);
        if (index < 0) return;

        if (this._inLayers && this.enabled && this.entity.enabled && this._meshInstance) {
            layer.addMeshInstances([this._meshInstance]);
        }
    }

    _onLayerRemoved(layer) {
        if (!this._meshInstance) return;

        const index = this.layers.indexOf(layer.id);
        if (index < 0) return;
        layer.removeMeshInstances([this._meshInstance]);
    }

    /**
     * Creates and adds a new {@link SpriteAnimationClip} to the component's clips.
     *
     * @param {object} data - Data for the new animation clip.
     * @param {string} [data.name] - The name of the new animation clip.
     * @param {number} [data.fps] - Frames per second for the animation clip.
     * @param {boolean} [data.loop] - Whether to loop the animation clip.
     * @param {number|Asset} [data.spriteAsset] - The asset id or
     * the {@link Asset} of the sprite that this clip will play.
     * @param {Sprite} [data.sprite] - The sprite that this clip will play, for a clip with no
     * sprite asset, such as one whose sprite is built from the frames of a {@link TextureAtlas}.
     * @returns {SpriteAnimationClip} The new clip that was added.
     * @example
     * // a clip of four frames of a texture atlas
     * const clip = entity.sprite.addClip({
     *     name: 'walk',
     *     fps: 12,
     *     loop: true,
     *     sprite: new Sprite(app.graphicsDevice, {
     *         atlas: atlas,
     *         frameKeys: ['walk-0', 'walk-1', 'walk-2', 'walk-3'],
     *         pixelsPerUnit: 16
     *     })
     * });
     */
    addClip(data) {
        const clip = new SpriteAnimationClip(this, {
            name: data.name,
            fps: data.fps,
            loop: data.loop,
            spriteAsset: data.spriteAsset
        });

        // a sprite asset provides the sprite of its clip, when it loads
        if (data.sprite && !data.spriteAsset) {
            clip.sprite = data.sprite;
        }

        this._clips[data.name] = clip;

        if (clip.name && clip.name === this._autoPlayClip) {
            this._tryAutoPlay();
        }

        return clip;
    }

    /**
     * Adds a clip from an entry of a dictionary of clips. An entry with no name is named by its
     * key.
     *
     * @param {string} key - The key of the entry.
     * @param {object} data - The clip data, as {@link addClip} takes it.
     * @returns {SpriteAnimationClip} The new clip that was added.
     * @ignore
     */
    _addNamedClip(key, data) {
        if (data.name !== undefined) {
            return this.addClip(data);
        }
        return this.addClip({
            name: key,
            fps: data.fps,
            loop: data.loop,
            spriteAsset: data.spriteAsset,
            sprite: data.sprite
        });
    }

    /**
     * Removes a clip by name. If the clip is the current clip, it is stopped and the component
     * falls back to its default clip. The removed clip is unbound from its sprite and sprite
     * asset, so its `sprite` and `spriteAsset` become null.
     *
     * @param {string} name - The name of the animation clip to remove.
     */
    removeClip(name) {
        if (!this._clips.hasOwnProperty(name)) return;

        const clip = this._clips[name];
        delete this._clips[name];

        if (clip === this._currentClip) {
            clip.stop();

            // a 'stop' handler may have played another clip
            if (this._currentClip === clip) {
                this._currentClip = this._defaultClip;

                if (this._currentClip.sprite) {
                    this._showFrame(this._currentClip.frame);
                    if (this.enabled && this.entity.enabled) {
                        this.addToLayers();
                    }
                } else {
                    // clear the removed clip's frame, so that enabling the entity does not show it
                    this.removeFromLayers();
                    if (this._meshInstance) {
                        this._meshInstance.mesh = null;
                        this._meshInstance.visible = false;
                    }
                }
            }
        }

        // the clip is no longer current, so this only unbinds it from its sprite and sprite asset
        clip._destroy();
    }

    /**
     * Get an animation clip by name.
     *
     * @param {string} name - The name of the clip.
     * @returns {SpriteAnimationClip} The clip.
     */
    clip(name) {
        return this._clips[name];
    }

    /**
     * Plays a sprite animation clip by name. If the animation clip is already playing then this
     * will do nothing.
     *
     * @param {string} name - The name of the clip to play.
     * @returns {SpriteAnimationClip} The clip that started playing.
     */
    play(name) {
        const clip = this._clips[name];

        const current = this._currentClip;
        if (current && current !== clip) {
            current._playing = false;
        }

        this._currentClip = clip;

        if (this._currentClip) {
            this._currentClip = clip;
            this._currentClip.play();

            // the system drops a playing clip that is not current, and clip.play() returns early
            // for a clip that is already playing, so register the new current clip here
            this.system._addPlayingClip(clip);
        } else {
            Debug.warn(`Trying to play sprite animation ${name} which does not exist.`);
        }

        return clip;
    }

    /**
     * Pauses the current animation clip.
     */
    pause() {
        if (this._currentClip === this._defaultClip) return;

        if (this._currentClip.isPlaying) {
            this._currentClip.pause();
        }
    }

    /**
     * Resumes the current paused animation clip.
     */
    resume() {
        if (this._currentClip === this._defaultClip) return;

        if (this._currentClip.isPaused) {
            this._currentClip.resume();
        }
    }

    /**
     * Stops the current animation clip and resets it to the first frame.
     */
    stop() {
        if (this._currentClip === this._defaultClip) return;

        this._currentClip.stop();
    }
}

export { SpriteComponent };
