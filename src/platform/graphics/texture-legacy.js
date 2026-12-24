import { Debug } from '../../core/debug.js';
import { math } from '../../core/math/math.js';
import { getPixelFormatArrayType, TEXTURELOCK_NONE, TEXTURELOCK_READ, TEXTURELOCK_WRITE } from './constants.js';
import { textureReplacements } from './texture-legacy-hints.js';
import { TextureUtils } from './texture-utils.js';
import { Texture, browserSourceSize, isSourceReady } from './texture.js';

/**
 * @import { TextureData, TextureLevel, TextureSource } from './texture.js'
 */

// The deprecated texture API of engine V2, which featureLegacyTexture installs: lock and unlock,
// setSource and upload, the pot property, and the number forms of getSource and read. Only the
// feature imports this module, so applications without the feature do not bundle it.
//
// It is built on Texture#write. The sources set by setSource and the locked mip level are kept by
// this module, which wraps the resize and restore of the texture to follow them: a resize drops
// the sources, as they no longer fit, and a texture without a CPU copy writes them again when it
// is restored.

/**
 * The state of the deprecated API of a texture.
 *
 * @typedef {object} LegacyState
 * @property {TextureLevel[]|null} sources - The browser sources set by setSource, per mip level,
 * an array of 6 for a cubemap, which upload writes again.
 * @property {{ data: TextureData, level: number, face: number, mode: number }|null} lock - The
 * data and target of the locked mip level, and the lock mode.
 */

/** @type {WeakMap<Texture, LegacyState>} */
const states = new WeakMap();

/**
 * @param {Texture} texture - The texture.
 * @returns {LegacyState} The state of its deprecated API.
 */
const getState = (texture) => {
    let state = states.get(texture);
    if (!state) {
        state = { sources: null, lock: null };
        states.set(texture, state);
    }
    return state;
};

// the core methods this module wraps, so that installing it again does not wrap them twice
const wrappers = new WeakSet();

// reports a deprecated method or property, named in the form used, such as 'read(x, y, width, height, options)'
const deprecated = (name, form = name) => {
    Debug.deprecated(`Texture#${form} is deprecated. ${textureReplacements[name]}`);
};

// defines a deprecated method, configurable so that it replaces the debug stub of the texture
const defineMethod = (name, value) => {
    Object.defineProperty(Texture.prototype, name, { value, writable: true, configurable: true });
};

// replaces a core method with a wrapper made from it, unless it is wrapped already
const wrapMethod = (name, wrap) => {
    const core = Texture.prototype[name];
    if (!wrappers.has(core)) {
        const wrapper = wrap(core);
        wrappers.add(wrapper);
        defineMethod(name, wrapper);
    }
};

/**
 * Writes the source of a mip level set by setSource.
 *
 * @param {Texture} texture - The texture.
 * @param {TextureLevel[]} sources - The sources of the texture.
 * @param {number} mipLevel - The mip level.
 */
const writeSource = (texture, sources, mipLevel) => {
    const source = sources[mipLevel];
    const faces = /** @type {TextureSource[]} */ (texture.cubemap ? source : [source]);
    faces.forEach((face, index) => {
        if (isSourceReady(face)) {
            const options = {};

            // mip level 0 generates the mipmaps, unless more mip levels are set
            if (mipLevel > 0 || sources.length > 1) {
                options.mipLevel = mipLevel;
            }
            if (texture.cubemap) {
                options.face = index;
            }
            texture.write(face, options);
        }
    });
};

/**
 * Writes all sources set by setSource.
 *
 * @param {Texture} texture - The texture.
 * @param {TextureLevel[]} sources - The sources of the texture.
 */
const writeSources = (texture, sources) => {
    for (let mipLevel = 0; mipLevel < sources.length; mipLevel++) {
        if (sources[mipLevel]) {
            writeSource(texture, sources, mipLevel);
        }
    }
};

/**
 * Defines the deprecated texture API of engine V2 on {@link Texture}. Installing it again leaves
 * it as it is.
 *
 * @ignore
 */
const installLegacyTexture = () => {

    defineMethod('lock', function (options = {}) {
        deprecated('lock');
        const level = options.level ?? 0;
        const face = options.face ?? 0;
        const mode = options.mode ?? TEXTURELOCK_WRITE;
        const state = getState(this);

        Debug.assert(this.samples === 1, 'Cannot lock a multisampled texture.', this);
        Debug.assert(!state.lock, 'The texture is already locked. Call `texture.unlock()` before attempting to lock again.', this);
        Debug.assert(mode === TEXTURELOCK_READ || mode === TEXTURELOCK_WRITE,
            'Cannot lock a texture with TEXTURELOCK_NONE. To unlock a texture, call `texture.unlock()`.', this);
        Debug.call(() => {
            if (this.array) {
                Debug.errorOnce(`Texture#lock: array texture '${this.name}' cannot be locked, use Texture#write.`, this);
            }
            if (mode === TEXTURELOCK_READ && !this.keepCpuCopy) {
                Debug.warnOnce(`Texture#lock: texture '${this.name}' keeps no CPU copy, so the data locked for reading is empty. Use Texture#read to read the texture back.`, this);
            }
        });

        // the kept typed array of the mip level, or a new one
        const width = TextureUtils.calcLevelDimension(this.width, level);
        const height = TextureUtils.calcLevelDimension(this.height, level);
        const depth = this.volume ? TextureUtils.calcLevelDimension(this.depth, level) : 1;
        const byteSize = TextureUtils.calcLevelGpuSize(width, height, depth, this.format);
        const kept = this.getSource({ mipLevel: level, face });
        const data = (ArrayBuffer.isView(kept) && kept.byteLength === byteSize) ? kept :
            new (getPixelFormatArrayType(this.format))(new ArrayBuffer(byteSize));

        state.lock = { data, level, face, mode };
        return data;
    });

    defineMethod('unlock', function () {
        deprecated('unlock');
        const state = getState(this);
        const lock = state.lock;
        if (!lock) {
            Debug.warn('Texture#unlock: Attempting to unlock a texture that is not locked.', this);
        } else if (lock.mode === TEXTURELOCK_WRITE && !this.array) {
            const options = this.cubemap ? { face: lock.face } : {};

            // mip level 0 generates the mipmaps, unless more mip levels are supplied
            if (lock.level > 0 || this.cpuLevelCount > 1) {
                options.mipLevel = lock.level;
            }
            this.write(lock.data, options);
        }
        state.lock = null;
    });

    Object.defineProperty(Texture.prototype, 'lockedMode', {
        get: function () {
            return states.get(this)?.lock?.mode ?? TEXTURELOCK_NONE;
        },
        configurable: true
    });

    defineMethod('setSource', function (source, mipLevel = 0) {
        deprecated('setSource');
        Debug.assert(this.samples === 1, 'Cannot set the source of a multisampled texture.', this);
        const device = this.device;
        if (device._isHTMLElementInterface(source)) {
            if (!device.supportsHtmlTextures) {
                Debug.error('Texture#setSource: HTML element textures are not supported on this device. Check device.supportsHtmlTextures before calling setSource with an HTML element.');
                return;
            }
            if (this.cubemap || this.volume) {
                Debug.error('Texture#setSource: HTML element textures can only be used with 2D textures, not cubemaps or volume textures.');
                return;
            }
        }

        // the size of a source: a video once it has one, an HTML element as laid out
        const sizeOf = (src) => {
            if (device._isHTMLElementInterface(src)) {
                const rect = src.getBoundingClientRect();
                return [Math.floor(rect.width) || 1, Math.floor(rect.height) || 1];
            }
            return browserSourceSize(src);
        };

        // a cubemap takes 6 faces of the same size
        const faces = this.cubemap ? source : [source];
        const [width, height] = faces?.[0] ? sizeOf(faces[0]) : [0, 0];
        const valid = faces?.length === (this.cubemap ? 6 : 1) && faces.every((face) => {
            if (!face || !device._isBrowserInterface(face)) {
                return false;
            }
            const [w, h] = sizeOf(face);
            return w === width && h === height;
        });

        if (!valid) {
            Debug.error(`Texture#setSource: invalid source for texture '${this.name}'.`, source);
            this.resize(4, 4);
            return;
        }

        // the texture takes the size of the source, a video once it has its size
        if (mipLevel === 0 && width > 0 && height > 0) {
            this.resize(width, height);
        }

        const state = getState(this);
        state.sources ??= [];
        state.sources[mipLevel] = source;
        writeSource(this, state.sources, mipLevel);
    });

    defineMethod('upload', function () {
        deprecated('upload');
        const state = getState(this);
        const sources = state.sources;
        if (sources) {

            // a video can change its size, which the texture follows. The resize drops the
            // sources, which are kept
            const video = sources[0];
            if (!this.cubemap && typeof HTMLVideoElement !== 'undefined' && video instanceof HTMLVideoElement &&
                isSourceReady(video) && (video.videoWidth !== this.width || video.videoHeight !== this.height)) {
                this.resize(video.videoWidth, video.videoHeight);
                state.sources = sources;
            }
            writeSources(this, sources);
        } else {
            this.restoreContent();
        }
    });

    Object.defineProperty(Texture.prototype, 'pot', {
        get: function () {
            deprecated('pot');
            return math.isPowerOfTwo(this.width) && math.isPowerOfTwo(this.height);
        },
        configurable: true
    });

    // getSource(mipLevel) returns the source set by setSource, or the data of each face of a
    // cubemap or each layer of an array texture as an array. Without an argument, it returns the
    // source set by setSource for mip level 0 as engine V2 did, also without a CPU copy
    wrapMethod('getSource', core => function (options) {
        if (typeof options !== 'number') {
            const source = options === undefined ? states.get(this)?.sources?.[0] : null;
            return source ?? core.call(this, options);
        }
        deprecated('getSource', 'getSource(mipLevel)');
        const mipLevel = options;
        const source = states.get(this)?.sources?.[mipLevel];
        if (source) {
            return source;
        }
        if (!this.cubemap && !this.array) {
            return core.call(this, { mipLevel });
        }
        const level = [];
        const layers = this.cubemap ? 6 : this.arrayLength;
        for (let layer = 0; layer < layers; layer++) {
            level.push(core.call(this, { mipLevel, face: layer, layer }));
        }
        return level.some(Boolean) ? level : null;
    });

    // read(x, y, width, height, options) reads the region passed as numbers
    wrapMethod('read', core => function (options) {
        if (typeof options !== 'number') {
            return core.call(this, options);
        }
        deprecated('read', 'read(x, y, width, height, options)');
        const [x, y, width, height, rest] = arguments;
        return core.call(this, { ...rest, x, y, width, height });
    });

    // a resize drops the sources set by setSource, which no longer fit
    wrapMethod('resize', core => function (width, height, depth = 1) {
        if (this.width !== width || this.height !== height || this.depth !== depth) {
            const state = states.get(this);
            if (state) {
                state.sources = null;
            }
        }
        return core.call(this, width, height, depth);
    });

    // a texture without a CPU copy writes the sources set by setSource again when restored
    wrapMethod('restoreContent', core => function () {
        const sources = states.get(this)?.sources;
        if (!this.keepCpuCopy && sources) {
            writeSources(this, sources);
        } else {
            core.call(this);
        }
    });
};

export { installLegacyTexture };
