import { Debug } from '../../core/debug.js';
import { math } from '../../core/math/math.js';
import { Mat4 } from '../../core/math/mat4.js';
import { Quat } from '../../core/math/quat.js';
import { Vec3 } from '../../core/math/vec3.js';
import { BoundingBox } from '../../core/shape/bounding-box.js';
import { Entity } from '../../framework/entity.js';
import {
    BUFFER_DYNAMIC, SEMANTIC_NORMAL, SEMANTIC_POSITION, SEMANTIC_TEXCOORD0, TYPE_FLOAT32, TYPE_UINT8
} from '../../platform/graphics/constants.js';
import { VertexBuffer } from '../../platform/graphics/vertex-buffer.js';
import { VertexFormat } from '../../platform/graphics/vertex-format.js';
import { MeshInstance } from '../../scene/mesh-instance.js';
import { VAT_BLEND_DEFINE, vatInstanceAttributes } from './constants.js';
import { setupVatMaterial } from './vat-material.js';

/**
 * @import { AppBase } from '../../framework/app-base.js'
 * @import { Material } from '../../scene/materials/material.js'
 * @import { VatResource } from './vat-resource.js'
 */

/**
 * A custom per instance value of a {@link VatRenderer}, supplied to the material of the renderer
 * as a vertex attribute.
 *
 * @typedef {object} VatInstanceField
 * @property {string} name - The name the field is accessed by, see {@link VatRenderer#getInstanceArray}.
 * @property {string} semantic - The vertex attribute semantic the material reads the field from,
 * for example {@link SEMANTIC_COLOR}. It must not be one {@link VatRenderer.instanceAttributes}
 * uses, nor one of the mesh (`POSITION`, `NORMAL`, `TEXCOORD0`).
 * @property {number} components - The number of components, 1 to 4.
 * @property {number} [type] - {@link TYPE_FLOAT32} (default) or {@link TYPE_UINT8}. The size of the
 * field must be a multiple of 4 bytes, so a {@link TYPE_UINT8} field has 4 components.
 * @property {boolean} [normalize] - For a {@link TYPE_UINT8} field, maps the 0..255 range to 0..1 in
 * the shader. Defaults to false.
 */

// the number of instances the capacity grows in steps of
const CAPACITY_GRANULARITY = 256;

// the semantics a custom field must not use
const reservedSemantics = new Set([
    ...Object.values(vatInstanceAttributes), SEMANTIC_POSITION, SEMANTIC_NORMAL, SEMANTIC_TEXCOORD0
]);

const _mat = new Mat4();
const _pos = new Vec3();
const _quat = new Quat();
const _scale = new Vec3();
const _min = new Vec3();
const _max = new Vec3();

/**
 * Grows a typed array to a new length, keeping its contents.
 *
 * @template {Float32Array|Int32Array|Uint8Array} T
 * @param {T} source - The array to grow.
 * @param {number} length - The new length.
 * @returns {T} The new array.
 */
const grow = (source, length) => {
    const array = /** @type {T} */ (new /** @type {any} */ (source.constructor)(length));
    array.set(source.subarray(0, Math.min(source.length, length)));
    return array;
};

/**
 * Advances a playback time, wrapping it when looping and clamping it otherwise.
 *
 * @param {number} time - The time in seconds.
 * @param {number} delta - The time to advance by.
 * @param {number} duration - The duration of the animation.
 * @param {boolean} loop - Whether the animation loops.
 * @returns {number} The new time.
 */
const advanceTime = (time, delta, duration, loop) => {
    const t = time + delta;
    return loop ? t - Math.floor(t / duration) * duration : math.clamp(t, 0, duration);
};

/**
 * Renders a crowd of characters of a {@link VatResource} in a single instanced draw call. Every
 * character plays its own animation, at its own speed and time, and has its own position, rotation
 * and uniform scale. Characters are addressed by an index between 0 and {@link count}.
 *
 * The renderer creates an {@link Entity} with a render component, which the application adds to the
 * scene: characters are placed relative to it, and its render component controls shadows and
 * layers. The application calls {@link update} once per frame to advance the animations.
 *
 * The material is supplied by the application, which also owns it. Use a {@link StandardMaterial}
 * for full lighting, or a {@link ShaderMaterial} for a cheaper look; the renderer sets it up for VAT
 * rendering with {@link setupVatMaterial}.
 *
 * Two optional features add to the per instance data:
 *
 * - `blending` enables {@link crossFade}, which blends from one animation to another. While a
 * character fades, each vertex samples twice as many texels.
 * - `instanceFields` adds custom per instance data the material reads as vertex attributes, for
 * example a color in {@link SEMANTIC_COLOR}, which a {@link StandardMaterial} with
 * {@link StandardMaterial#diffuseVertexColor} multiplies its diffuse color by.
 *
 * @category Graphics
 * @example
 * // load a .vat file, registering its handler once
 * app.loader.addHandler('vat', new VatHandler(app));
 *
 * const asset = new Asset('character', 'vat', { url: 'character.vat' });
 * asset.ready(() => {
 *     const resource = asset.resource;
 *     // create the renderer here
 * });
 * app.assets.add(asset);
 * app.assets.load(asset);
 * @example
 * const material = new StandardMaterial();
 * material.diffuseMap = resource.albedoTexture;
 *
 * const renderer = new VatRenderer(app, resource, { material, capacity: 1000 });
 * app.root.addChild(renderer.entity);
 *
 * renderer.count = 100;
 * for (let i = 0; i < 100; i++) {
 *     renderer.setAnimation(i, 'Walk', 1, true, Math.random());
 *     renderer.setPosition(i, new Vec3(i * 2, 0, 0));
 * }
 *
 * app.on('update', dt => renderer.update(dt));
 * @example
 * // blend between animations, which needs a renderer created with blending
 * const renderer = new VatRenderer(app, resource, { material, blending: true });
 *
 * renderer.crossFade(0, 'Poses', 0.4);
 * const weight = renderer.getFadeWeight(0); // 0..1 while fading
 * @example
 * // move many characters by writing the transform arrays directly
 * const positions = renderer.positions; // x, y, z per character
 * const rotations = renderer.rotations; // quaternion x, y, z, w per character
 *
 * for (let i = 0; i < renderer.count; i++) {
 *     positions[i * 3] += velocities[i] * dt;
 *     rotations[i * 4 + 1] = Math.sin(headings[i] * 0.5);
 *     rotations[i * 4 + 3] = Math.cos(headings[i] * 0.5);
 * }
 * renderer.markTransformsDirty();
 * @example
 * // give each character its own color, which the material reads as a vertex color
 * const material = new StandardMaterial();
 * material.diffuseMap = resource.albedoTexture;
 * material.diffuseVertexColor = true;
 *
 * const renderer = new VatRenderer(app, resource, {
 *     material,
 *     instanceFields: [
 *         { name: 'tint', semantic: SEMANTIC_COLOR, components: 4, type: TYPE_UINT8, normalize: true }
 *     ]
 * });
 *
 * renderer.count = 2;
 * const tint = renderer.getInstanceArray('tint'); // 4 bytes per character
 * tint.set([255, 128, 128, 255], 0);
 * tint.set([128, 128, 255, 255], 4);
 * renderer.markInstanceDataDirty();
 * @example
 * // remove a character; the last one moves into its slot
 * const moved = renderer.removeAt(5); // the old index of the moved character, or -1
 */
class VatRenderer {
    /**
     * The vertex attributes the per instance data is supplied in, keyed by the attribute names the
     * VAT shader chunks declare. A {@link ShaderMaterial} rendering VAT characters spreads this into
     * the `attributes` of its shader description, as the engine does not supply instancing
     * attributes to a ShaderMaterial. Spread it rather than listing the keys, so attributes added in
     * the future are picked up.
     *
     * The slots `COLOR`, `ATTR9`, `ATTR10` and `ATTR15` are free for custom instance fields.
     *
     * @type {Readonly<Record<string, string>>}
     * @readonly
     * @example
     * const material = new ShaderMaterial({
     *     uniqueName: 'MyVatShader',
     *     vertexGLSL, fragmentGLSL, vertexWGSL, fragmentWGSL,
     *     attributes: {
     *         vertex_position: SEMANTIC_POSITION,
     *         vertex_normal: SEMANTIC_NORMAL,
     *         aUv0: SEMANTIC_TEXCOORD0,
     *         ...VatRenderer.instanceAttributes
     *     }
     * });
     */
    static instanceAttributes = vatInstanceAttributes;

    /**
     * @type {AppBase}
     * @private
     */
    _app;

    /**
     * @type {VatResource}
     * @private
     */
    _resource;

    /**
     * @type {Material}
     * @private
     */
    _material;

    /**
     * @type {Entity}
     * @private
     */
    _entity;

    /**
     * @type {MeshInstance}
     * @private
     */
    _meshInstance;

    /**
     * @type {VertexBuffer|null}
     * @private
     */
    _vertexBuffer = null;

    /**
     * @type {VertexFormat}
     * @private
     */
    _format;

    /**
     * @type {Float32Array}
     * @private
     */
    _instanceFloats = new Float32Array(0);

    /**
     * @type {Uint8Array}
     * @private
     */
    _instanceBytes = new Uint8Array(0);

    /**
     * @type {boolean}
     * @private
     */
    _blending;

    // offsets in floats into the per instance data, and its stride in floats
    _rowsOffset = 0;

    _frameOffset = 0;

    _strideFloats = 0;

    /**
     * The custom per instance fields.
     *
     * @type {Map<string, { components: number, bytes: number, offset: number, array: Float32Array|Uint8Array, source: Uint8Array }>}
     * @private
     */
    _fields = new Map();

    _capacity = 0;

    _count = 0;

    _transformsDirty = true;

    _fieldsDirty = true;

    // playback of the current animation of each character
    _animation = new Int32Array(0);

    _time = new Float32Array(0);

    _speed = new Float32Array(0);

    _loop = new Uint8Array(0);

    // playback of the animation each character fades to, and the progress of the fade - only
    // allocated with blending. A fade duration of zero means the character is not fading.
    _animationB = new Int32Array(0);

    _timeB = new Float32Array(0);

    _speedB = new Float32Array(0);

    _loopB = new Uint8Array(0);

    _fadeTime = new Float32Array(0);

    _fadeDuration = new Float32Array(0);

    // transforms
    _positions = new Float32Array(0);

    _rotations = new Float32Array(0);

    _scales = new Float32Array(0);

    // radius of a character with a scale of one, used to bound the crowd without considering the
    // rotation of each character
    _radius;

    _aabb = new BoundingBox();

    /**
     * Create a new VatRenderer.
     *
     * @param {AppBase} app - The application.
     * @param {VatResource} resource - The resource of the characters.
     * @param {object} options - Options.
     * @param {Material} options.material - The material to render the characters with, set up by
     * the renderer with {@link setupVatMaterial}. It is owned by the application, which destroys it.
     * One material can't be shared between renderers that differ in `blending`.
     * @param {number} [options.capacity] - The number of characters to allocate for up front.
     * Defaults to 1. It grows automatically when {@link count} exceeds it.
     * @param {boolean} [options.blending] - Enables {@link crossFade}. This adds three floats to the
     * per instance data, and doubles the texels sampled per vertex while a character fades.
     * Defaults to false.
     * @param {VatInstanceField[]} [options.instanceFields] - Custom per instance data, see
     * {@link getInstanceArray}.
     */
    constructor(app, resource, options) {
        Debug.assert(options?.material, 'VatRenderer: options.material is required');

        this._app = app;
        this._resource = resource;
        this._material = options.material;
        this._blending = !!options.blending;
        this._radius = resource.bounds.center.length() + resource.bounds.halfExtents.length();

        Debug.call(() => {
            if (this._material.getParameter('vatMap') &&
                this._material.defines.has(VAT_BLEND_DEFINE) !== this._blending) {
                Debug.warn('VatRenderer: the material is already used by a VatRenderer with a different blending option; use a separate material');
            }
        });

        setupVatMaterial(this._material, resource, { blending: this._blending });

        this._format = this._createFormat(app, options.instanceFields ?? []);

        this._entity = new Entity('VatRenderer', app);
        this._meshInstance = new MeshInstance(resource.mesh, this._material, this._entity);
        this._meshInstance.setCustomAabb(this._aabb);
        this._entity.addComponent('render', {
            meshInstances: [this._meshInstance]
        });

        this.capacity = options.capacity ?? 1;
    }

    /**
     * Creates the vertex format of the per instance data, and records the layout of its fields.
     *
     * @param {AppBase} app - The application.
     * @param {VatInstanceField[]} instanceFields - The custom fields.
     * @returns {VertexFormat} The format.
     * @private
     */
    _createFormat(app, instanceFields) {

        const attributes = vatInstanceAttributes;
        const description = [
            { semantic: attributes.vatRow0, components: 4, type: TYPE_FLOAT32 },
            { semantic: attributes.vatRow1, components: 4, type: TYPE_FLOAT32 },
            { semantic: attributes.vatRow2, components: 4, type: TYPE_FLOAT32 },
            { semantic: attributes.vatFrame, components: this._blending ? 4 : 1, type: TYPE_FLOAT32 }
        ];

        for (const field of instanceFields) {
            const type = field.type ?? TYPE_FLOAT32;
            Debug.call(() => {
                if (reservedSemantics.has(field.semantic)) {
                    Debug.error(`VatRenderer: the instance field '${field.name}' uses the reserved semantic ${field.semantic}`);
                }
                if (type !== TYPE_FLOAT32 && type !== TYPE_UINT8) {
                    Debug.error(`VatRenderer: the instance field '${field.name}' must be of type TYPE_FLOAT32 or TYPE_UINT8`);
                }
                if (type === TYPE_UINT8 && field.components !== 4) {
                    Debug.error(`VatRenderer: the TYPE_UINT8 instance field '${field.name}' must have 4 components`);
                }
            });
            description.push({
                semantic: field.semantic,
                components: field.components,
                type: type,
                normalize: field.normalize ?? false
            });
        }

        const format = new VertexFormat(app.graphicsDevice, description);
        const elements = format.elements;

        this._rowsOffset = elements[0].offset / 4;
        this._frameOffset = elements[3].offset / 4;
        this._strideFloats = format.size / 4;

        instanceFields.forEach((field, i) => {
            const element = elements[4 + i];
            this._fields.set(field.name, {
                components: field.components,
                bytes: element.size,
                offset: element.offset,
                array: (field.type ?? TYPE_FLOAT32) === TYPE_UINT8 ? new Uint8Array(0) : new Float32Array(0),
                source: new Uint8Array(0)
            });
        });

        return format;
    }

    /**
     * Gets the resource the characters are rendered from.
     *
     * @type {VatResource}
     */
    get resource() {
        return this._resource;
    }

    /**
     * Gets the material the characters are rendered with.
     *
     * @type {Material}
     */
    get material() {
        return this._material;
    }

    /**
     * Gets the entity rendering the characters. Add it to the scene; the characters are placed
     * relative to it. Its render component controls shadow casting and layers.
     *
     * @type {Entity}
     */
    get entity() {
        return this._entity;
    }

    /**
     * Gets the mesh instance rendering all the characters.
     *
     * @type {MeshInstance}
     */
    get meshInstance() {
        return this._meshInstance;
    }

    /**
     * Gets whether the renderer was created with `blending`, which enables {@link crossFade}.
     *
     * @type {boolean}
     */
    get blending() {
        return this._blending;
    }

    /**
     * Sets the number of characters the per instance data is allocated for. This grows
     * automatically when {@link count} is increased, but can be set up front to avoid
     * reallocations. Changing it reallocates the arrays returned by {@link positions},
     * {@link rotations}, {@link scales} and {@link getInstanceArray}.
     *
     * @type {number}
     */
    set capacity(value) {

        const capacity = Math.max(1, Math.ceil(value / CAPACITY_GRANULARITY) * CAPACITY_GRANULARITY);
        if (capacity === this._capacity) {
            return;
        }

        this._animation = grow(this._animation, capacity);
        this._time = grow(this._time, capacity);
        this._speed = grow(this._speed, capacity);
        this._loop = grow(this._loop, capacity);
        if (this._blending) {
            this._animationB = grow(this._animationB, capacity);
            this._timeB = grow(this._timeB, capacity);
            this._speedB = grow(this._speedB, capacity);
            this._loopB = grow(this._loopB, capacity);
            this._fadeTime = grow(this._fadeTime, capacity);
            this._fadeDuration = grow(this._fadeDuration, capacity);
        }
        this._positions = grow(this._positions, capacity * 3);
        this._rotations = grow(this._rotations, capacity * 4);
        this._scales = grow(this._scales, capacity);
        this._fields.forEach((field) => {
            field.array = grow(field.array, capacity * field.components);
            field.source = new Uint8Array(field.array.buffer);
        });

        // default any newly added characters to a valid state
        for (let i = this._capacity; i < capacity; i++) {
            this._speed[i] = 1;
            this._loop[i] = 1;
            this._rotations[i * 4 + 3] = 1;
            this._scales[i] = 1;
        }

        this._capacity = capacity;
        this._count = Math.min(this._count, capacity);

        // the per instance data, rewritten in full into the new buffer
        this._vertexBuffer?.destroy();
        this._vertexBuffer = new VertexBuffer(this._app.graphicsDevice, this._format, capacity, {
            usage: BUFFER_DYNAMIC
        });
        const storage = /** @type {ArrayBuffer} */ (this._vertexBuffer.lock());
        this._instanceFloats = new Float32Array(storage);
        this._instanceBytes = new Uint8Array(storage);
        // cull the whole crowd against the bounds _updateTransforms keeps covering it
        this._meshInstance.setInstancing(this._vertexBuffer, true);
        this._meshInstance.instancingCount = this._count;

        this._transformsDirty = true;
        this._fieldsDirty = true;
    }

    /**
     * Gets the number of characters the per instance data is allocated for.
     *
     * @type {number}
     */
    get capacity() {
        return this._capacity;
    }

    /**
     * Sets the number of characters that are rendered. Characters are always rendered from index 0,
     * and so the value also limits which characters can be modified.
     *
     * @type {number}
     */
    set count(value) {
        const count = Math.max(0, Math.floor(value));
        if (count > this._capacity) {
            this.capacity = count;
        }
        if (count !== this._count) {
            this._count = count;
            this._transformsDirty = true;
            this._fieldsDirty = true;
        }
    }

    /**
     * Gets the number of characters that are rendered.
     *
     * @type {number}
     */
    get count() {
        return this._count;
    }

    /**
     * Gets the positions of all characters, three floats per character, relative to
     * {@link entity}. Write to it directly to move many characters cheaply, then call
     * {@link markTransformsDirty}. The array is replaced when {@link capacity} changes.
     *
     * @type {Float32Array}
     */
    get positions() {
        return this._positions;
    }

    /**
     * Gets the rotations of all characters, as quaternions of four floats (x, y, z, w) per
     * character. See {@link positions}.
     *
     * @type {Float32Array}
     */
    get rotations() {
        return this._rotations;
    }

    /**
     * Gets the uniform scales of all characters, one float per character. See {@link positions}.
     *
     * @type {Float32Array}
     */
    get scales() {
        return this._scales;
    }

    /**
     * Marks the transforms as modified after writing to {@link positions}, {@link rotations} or
     * {@link scales} directly, so the next {@link update} uploads them.
     */
    markTransformsDirty() {
        this._transformsDirty = true;
    }

    /**
     * Returns the array holding a custom per instance field of all characters, with the number of
     * components of the field per character: a `Uint8Array` for a {@link TYPE_UINT8} field,
     * otherwise a `Float32Array`. Call {@link markInstanceDataDirty} after writing to it. The array
     * is replaced when {@link capacity} changes.
     *
     * @param {string} name - The name of the field.
     * @returns {Float32Array|Uint8Array|null} The array, or null when there is no such field.
     * @example
     * // a random color per character, with an RGBA8 'tint' field in SEMANTIC_COLOR
     * const tint = renderer.getInstanceArray('tint');
     * for (let i = 0; i < renderer.count; i++) {
     *     tint.set([Math.random() * 255, Math.random() * 255, Math.random() * 255, 255], i * 4);
     * }
     * renderer.markInstanceDataDirty();
     */
    getInstanceArray(name) {
        return this._fields.get(name)?.array ?? null;
    }

    /**
     * Marks the custom per instance fields as modified, so the next {@link update} uploads them.
     */
    markInstanceDataDirty() {
        this._fieldsDirty = true;
    }

    /**
     * The local space bounds of a single character with a scale of one, covering all frames of all
     * animations.
     *
     * @type {BoundingBox}
     */
    get characterBounds() {
        return this._resource.bounds;
    }

    /**
     * Resolves an animation given by index or name to its index.
     *
     * @param {number|string} animation - The index or the name of the animation.
     * @returns {number} The index, clamped to the valid range.
     * @private
     */
    _animationIndex(animation) {
        const index = typeof animation === 'string' ? this._resource.getAnimationIndex(animation) : animation;
        Debug.assert(index >= 0 && index < this._resource.animations.length, `VatRenderer: unknown animation ${animation}`);
        return math.clamp(index, 0, this._resource.animations.length - 1);
    }

    /**
     * Returns true when a character is fading to another animation.
     *
     * @param {number} index - The index of the character.
     * @returns {boolean} True when fading.
     * @private
     */
    _fading(index) {
        return this._blending && this._fadeDuration[index] > 0;
    }

    /**
     * Selects the animation played by a character, switching to it immediately. This also cancels a
     * running {@link crossFade}.
     *
     * @param {number} index - The index of the character.
     * @param {number|string} animation - The index or the name of the animation.
     * @param {number} [speed] - The playback speed, defaults to 1.
     * @param {boolean} [loop] - Whether the animation loops, defaults to true.
     * @param {number} [time] - The time in seconds to start the animation at, defaults to 0.
     */
    setAnimation(index, animation, speed = 1, loop = true, time = 0) {
        this._animation[index] = this._animationIndex(animation);
        this._speed[index] = speed;
        this._loop[index] = loop ? 1 : 0;
        this._time[index] = time;
        if (this._blending) {
            this._fadeDuration[index] = 0;
        }
    }

    /**
     * Blends a character from the animation it plays to another one over a duration. Both
     * animations advance during the fade, and once it completes the character plays the new
     * animation alone. The getters and {@link isFinished} refer to the new animation from the
     * start of the fade. Requires the renderer to be created with `blending`; without it, this
     * switches immediately, as {@link setAnimation} does.
     *
     * Starting a fade while another runs continues from whichever of the two animations currently
     * dominates.
     *
     * @param {number} index - The index of the character.
     * @param {number|string} animation - The index or the name of the animation to fade to.
     * @param {number} duration - The duration of the fade in seconds.
     * @param {number} [speed] - The playback speed of the new animation, defaults to 1.
     * @param {boolean} [loop] - Whether the new animation loops, defaults to true.
     * @param {number} [time] - The time in seconds to start the new animation at, defaults to 0.
     */
    crossFade(index, animation, duration, speed = 1, loop = true, time = 0) {

        if (!this._blending || duration <= 0) {
            Debug.call(() => {
                if (!this._blending) {
                    Debug.warnOnce('VatRenderer#crossFade needs a renderer created with blending, the animation is switched immediately');
                }
            });
            this.setAnimation(index, animation, speed, loop, time);
            return;
        }

        // a fade in progress continues from the animation that dominates it
        if (this._fading(index) && this.getFadeWeight(index) >= 0.5) {
            this._animation[index] = this._animationB[index];
            this._time[index] = this._timeB[index];
            this._speed[index] = this._speedB[index];
            this._loop[index] = this._loopB[index];
        }

        this._animationB[index] = this._animationIndex(animation);
        this._speedB[index] = speed;
        this._loopB[index] = loop ? 1 : 0;
        this._timeB[index] = time;
        this._fadeTime[index] = 0;
        this._fadeDuration[index] = duration;
    }

    /**
     * Returns the progress of the fade of a character, from 0 at its start to 1 at its end, or 0
     * when the character is not fading. Useful to synchronize movement with the animation, for
     * example to slow a character down as it fades from walking to standing.
     *
     * @param {number} index - The index of the character.
     * @returns {number} The weight of the animation faded to.
     */
    getFadeWeight(index) {
        return this._fading(index) ? Math.min(this._fadeTime[index] / this._fadeDuration[index], 1) : 0;
    }

    /**
     * Returns the index of the animation played by a character, or the one it fades to.
     *
     * @param {number} index - The index of the character.
     * @returns {number} The index of the animation.
     */
    getAnimation(index) {
        return this._fading(index) ? this._animationB[index] : this._animation[index];
    }

    /**
     * Sets the playback speed of a character, or of the animation it fades to.
     *
     * @param {number} index - The index of the character.
     * @param {number} speed - The playback speed.
     */
    setSpeed(index, speed) {
        (this._fading(index) ? this._speedB : this._speed)[index] = speed;
    }

    /**
     * Returns the playback speed of a character, or of the animation it fades to.
     *
     * @param {number} index - The index of the character.
     * @returns {number} The playback speed.
     */
    getSpeed(index) {
        return (this._fading(index) ? this._speedB : this._speed)[index];
    }

    /**
     * Sets whether the animation of a character loops, or the one it fades to.
     *
     * @param {number} index - The index of the character.
     * @param {boolean} loop - Whether the animation loops.
     */
    setLoop(index, loop) {
        (this._fading(index) ? this._loopB : this._loop)[index] = loop ? 1 : 0;
    }

    /**
     * Returns whether the animation of a character loops, or the one it fades to.
     *
     * @param {number} index - The index of the character.
     * @returns {boolean} Whether the animation loops.
     */
    getLoop(index) {
        return (this._fading(index) ? this._loopB : this._loop)[index] === 1;
    }

    /**
     * Sets the playback time of a character in seconds, or of the animation it fades to.
     *
     * @param {number} index - The index of the character.
     * @param {number} time - The time in seconds.
     */
    setTime(index, time) {
        (this._fading(index) ? this._timeB : this._time)[index] = time;
    }

    /**
     * Returns the playback time of a character in seconds, or of the animation it fades to.
     *
     * @param {number} index - The index of the character.
     * @returns {number} The time in seconds.
     */
    getTime(index) {
        return (this._fading(index) ? this._timeB : this._time)[index];
    }

    /**
     * Returns true when the animation of a character, or the one it fades to, does not loop and
     * has reached its end - or its start, when played backwards. Always false for a looping
     * animation.
     *
     * @param {number} index - The index of the character.
     * @returns {boolean} True when finished.
     */
    isFinished(index) {
        if (this.getLoop(index)) {
            return false;
        }
        const duration = this._resource.animations[this.getAnimation(index)].duration;
        const time = this.getTime(index);
        return this.getSpeed(index) >= 0 ? time >= duration : time <= 0;
    }

    /**
     * Sets the position of a character, relative to {@link entity}.
     *
     * @param {number} index - The index of the character.
     * @param {Vec3} position - The position.
     */
    setPosition(index, position) {
        const offset = index * 3;
        this._positions[offset] = position.x;
        this._positions[offset + 1] = position.y;
        this._positions[offset + 2] = position.z;
        this._transformsDirty = true;
    }

    /**
     * Sets the rotation of a character.
     *
     * @param {number} index - The index of the character.
     * @param {Quat} rotation - The rotation.
     */
    setRotation(index, rotation) {
        const offset = index * 4;
        this._rotations[offset] = rotation.x;
        this._rotations[offset + 1] = rotation.y;
        this._rotations[offset + 2] = rotation.z;
        this._rotations[offset + 3] = rotation.w;
        this._transformsDirty = true;
    }

    /**
     * Sets the rotation of a character using euler angles, in degrees.
     *
     * @param {number} index - The index of the character.
     * @param {number} x - The rotation around the local space x-axis.
     * @param {number} y - The rotation around the local space y-axis.
     * @param {number} z - The rotation around the local space z-axis.
     */
    setEulerAngles(index, x, y, z) {
        this.setRotation(index, _quat.setFromEulerAngles(x, y, z));
    }

    /**
     * Sets the uniform scale of a character.
     *
     * @param {number} index - The index of the character.
     * @param {number} scale - The scale.
     */
    setScale(index, scale) {
        this._scales[index] = scale;
        this._transformsDirty = true;
    }

    /**
     * Sets the position, rotation and uniform scale of a character.
     *
     * @param {number} index - The index of the character.
     * @param {Vec3} position - The position.
     * @param {Quat} rotation - The rotation.
     * @param {number} scale - The uniform scale.
     */
    setTransform(index, position, rotation, scale) {
        this.setPosition(index, position);
        this.setRotation(index, rotation);
        this.setScale(index, scale);
    }

    /**
     * Removes a character by moving the last character into its place and reducing {@link count}
     * by one. All the state of the moved character comes along: its transform, its playback, its
     * fade and its custom fields. Mirror the move in any per character data of the application
     * using the returned index.
     *
     * @param {number} index - The index of the character to remove.
     * @returns {number} The index the character now at `index` was moved from, or -1 when the
     * removed character was the last one and nothing moved.
     */
    removeAt(index) {
        Debug.assert(index >= 0 && index < this._count, `VatRenderer#removeAt: index ${index} is out of range`);

        const last = this._count - 1;
        this._count = last;
        this._transformsDirty = true;
        this._fieldsDirty = true;

        if (index === last) {
            return -1;
        }

        const move = (array, components) => {
            array.copyWithin(index * components, last * components, (last + 1) * components);
        };

        move(this._animation, 1);
        move(this._time, 1);
        move(this._speed, 1);
        move(this._loop, 1);
        if (this._blending) {
            move(this._animationB, 1);
            move(this._timeB, 1);
            move(this._speedB, 1);
            move(this._loopB, 1);
            move(this._fadeTime, 1);
            move(this._fadeDuration, 1);
        }
        move(this._positions, 3);
        move(this._rotations, 4);
        move(this._scales, 1);
        this._fields.forEach((field) => {
            move(field.array, field.components);
        });

        return last;
    }

    /**
     * Returns the fractional frame of an animation at a time, in the frames of the VAT texture.
     *
     * @param {number} animationIndex - The index of the animation.
     * @param {number} time - The playback time in seconds.
     * @returns {number} The frame.
     * @private
     */
    _frame(animationIndex, time) {
        const animation = this._resource.animations[animationIndex];

        // the shader interpolates between the frame the index falls in and the next one, so stay
        // just short of the duplicated frame at the end of the animation - otherwise a clamped,
        // non looping animation would read into the frames of the next one
        const frame = Math.min((time / animation.duration) * animation.frameCount, animation.frameCount - 1e-4);
        return animation.frameStart + frame;
    }

    /**
     * Writes the world matrix of all rendered characters into the per instance data, and updates
     * the bounds covering the crowd.
     *
     * @private
     */
    _updateTransforms() {

        const count = this._count;
        const data = this._instanceFloats;
        const stride = this._strideFloats;
        const positions = this._positions;
        const rotations = this._rotations;
        const scales = this._scales;
        const radius = this._radius;

        _min.set(Number.MAX_VALUE, Number.MAX_VALUE, Number.MAX_VALUE);
        _max.set(-Number.MAX_VALUE, -Number.MAX_VALUE, -Number.MAX_VALUE);

        for (let i = 0; i < count; i++) {

            const scale = scales[i];
            _pos.set(positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2]);
            _quat.set(rotations[i * 4], rotations[i * 4 + 1], rotations[i * 4 + 2], rotations[i * 4 + 3]);
            _scale.set(scale, scale, scale);
            _mat.setTRS(_pos, _quat, _scale);

            // transpose the three useful rows out of the column major matrix, dropping the constant
            // fourth row the shader adds back
            const m = _mat.data;
            const offset = i * stride + this._rowsOffset;
            data[offset] = m[0]; data[offset + 1] = m[4]; data[offset + 2] = m[8]; data[offset + 3] = m[12];
            data[offset + 4] = m[1]; data[offset + 5] = m[5]; data[offset + 6] = m[9]; data[offset + 7] = m[13];
            data[offset + 8] = m[2]; data[offset + 9] = m[6]; data[offset + 10] = m[10]; data[offset + 11] = m[14];

            // expand the bounds by a sphere around the character, which avoids having to consider
            // its rotation
            const extent = radius * Math.abs(scale);
            _min.x = Math.min(_min.x, _pos.x - extent);
            _min.y = Math.min(_min.y, _pos.y - extent);
            _min.z = Math.min(_min.z, _pos.z - extent);
            _max.x = Math.max(_max.x, _pos.x + extent);
            _max.y = Math.max(_max.y, _pos.y + extent);
            _max.z = Math.max(_max.z, _pos.z + extent);
        }

        if (count > 0) {
            this._aabb.setMinMax(_min, _max);
            this._meshInstance.setCustomAabb(this._aabb);
        }
    }

    /**
     * Copies the custom per instance fields of all rendered characters into the per instance data.
     *
     * @private
     */
    _updateFields() {
        const count = this._count;
        const stride = this._strideFloats * 4;
        const bytes = this._instanceBytes;
        this._fields.forEach((field) => {
            // copy byte by byte, as a view per character would allocate in this hot path
            const source = field.source;
            const size = field.bytes;
            for (let i = 0; i < count; i++) {
                const from = i * size;
                const to = i * stride + field.offset;
                for (let b = 0; b < size; b++) {
                    bytes[to + b] = source[from + b];
                }
            }
        });
    }

    /**
     * Advances the animations of all characters and uploads the per instance data. Call this once
     * per frame.
     *
     * @param {number} dt - The time since the last update in seconds.
     */
    update(dt) {

        const count = this._count;
        const animations = this._resource.animations;
        const data = this._instanceFloats;
        const stride = this._strideFloats;
        const frameOffset = this._frameOffset;

        for (let i = 0; i < count; i++) {

            const animation = this._animation[i];
            const time = advanceTime(this._time[i], dt * this._speed[i], animations[animation].duration, this._loop[i] === 1);
            this._time[i] = time;

            const offset = i * stride + frameOffset;

            if (this._blending) {

                let frameB = 0;
                let weight = 0;

                if (this._fadeDuration[i] > 0) {
                    const animationB = this._animationB[i];
                    const timeB = advanceTime(this._timeB[i], dt * this._speedB[i], animations[animationB].duration, this._loopB[i] === 1);
                    this._timeB[i] = timeB;

                    const fadeTime = this._fadeTime[i] + dt;
                    if (fadeTime >= this._fadeDuration[i]) {

                        // the fade is complete, the character plays the new animation alone
                        this._animation[i] = animationB;
                        this._time[i] = timeB;
                        this._speed[i] = this._speedB[i];
                        this._loop[i] = this._loopB[i];
                        this._fadeDuration[i] = 0;
                    } else {
                        this._fadeTime[i] = fadeTime;
                        frameB = this._frame(animationB, timeB);
                        weight = fadeTime / this._fadeDuration[i];
                    }
                }

                data[offset] = this._frame(this._animation[i], this._time[i]);
                data[offset + 1] = frameB;
                data[offset + 2] = weight;
                data[offset + 3] = 0;

            } else {
                data[offset] = this._frame(animation, time);
            }
        }

        if (this._transformsDirty) {
            this._transformsDirty = false;
            this._updateTransforms();
        }

        if (this._fieldsDirty) {
            this._fieldsDirty = false;
            this._updateFields();
        }

        // upload only the rendered characters
        if (count > 0) {
            this._vertexBuffer?.unlock(0, count * stride * 4);
        }
        this._meshInstance.instancingCount = count;
        this._meshInstance.visible = count > 0;
    }

    /**
     * Destroys the entity, the mesh instance and the per instance data of the renderer. The
     * material and the resource are not destroyed, as the application owns them.
     */
    destroy() {
        this._entity?.destroy();
        this._entity = /** @type {any} */ (null);
        this._meshInstance = /** @type {any} */ (null);
        this._vertexBuffer?.destroy();
        this._vertexBuffer = null;
    }
}

export { VatRenderer };
