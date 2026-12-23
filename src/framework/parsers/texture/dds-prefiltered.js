import { Vec4 } from '../../../core/math/vec4.js';
import {
    ADDRESS_CLAMP_TO_EDGE, TEXTUREPROJECTION_EQUIRECT
} from '../../../platform/graphics/constants.js';
import { DebugGraphics } from '../../../platform/graphics/debug-graphics.js';
import { Texture } from '../../../platform/graphics/texture.js';
import { reprojectTexture } from '../../../scene/graphics/reproject-texture.js';

/**
 * @import { GraphicsDevice } from '../../../platform/graphics/graphics-device.js'
 */

// the number of mipmaps of the 512 pixel wide level of the env atlas
const ATLAS_LEVELS = 1 + Math.log2(512);

// render the env atlas from the 6 prefiltered cubemaps of 128, 64, 32, 16, 8 and 4 pixels: the
// mipmaps and the ambient lighting from the first cubemap, and the blurry reflections from the others
const renderAtlas = (sources, target) => {
    const device = target.device;

    DebugGraphics.pushGpuMarker(device, 'genPrefilteredAtlas');
    DebugGraphics.pushGpuMarker(device, 'mipmaps');

    const s = target.width / 512;

    // generate mipmaps
    const rect = new Vec4(0, 0, 512 * s, 256 * s);
    for (let i = 0; i < ATLAS_LEVELS; ++i) {
        reprojectTexture(sources[0], target, {
            numSamples: 1,
            rect: rect,
            seamPixels: s
        });

        rect.x += rect.w;
        rect.y += rect.w;
        rect.z = Math.max(1, Math.floor(rect.z * 0.5));
        rect.w = Math.max(1, Math.floor(rect.w * 0.5));
    }

    DebugGraphics.popGpuMarker(device);
    DebugGraphics.pushGpuMarker(device, 'reflections');

    // copy blurry reflections
    rect.set(0, 256 * s, 256 * s, 128 * s);
    for (let i = 1; i < sources.length; ++i) {
        reprojectTexture(sources[i], target, {
            numSamples: 1,
            rect: rect,
            seamPixels: s
        });
        rect.y += rect.w;
        rect.z = Math.max(1, Math.floor(rect.z * 0.5));
        rect.w = Math.max(1, Math.floor(rect.w * 0.5));
    }

    DebugGraphics.popGpuMarker(device);
    DebugGraphics.pushGpuMarker(device, 'ambient');

    // generate ambient
    rect.set(128 * s, (256 + 128) * s, 64 * s, 32 * s);
    reprojectTexture(sources[0], target, {
        numSamples: 2048,
        distribution: 'lambert',
        rect: rect,
        seamPixels: s
    });

    DebugGraphics.popGpuMarker(device);
    DebugGraphics.popGpuMarker(device);
};

// render the env atlas from the prefiltered cubemap data: a cubemap holding the prefiltered
// cubemaps of 128, 64, 32, 16, 8 and 4 pixels as its mipmaps
const renderAtlasFromData = (source, type, atlas) => {
    const cubemaps = [];
    for (let i = 0; i < 6; ++i) {
        cubemaps.push(new Texture(atlas.device, {
            name: `${atlas.name}_source${source.width >> i}`,
            cubemap: true,
            type: type,
            width: source.width >> i,
            height: source.height >> i,
            format: source.format,
            levels: [[0, 1, 2, 3, 4, 5].map(face => source.getSource({ mipLevel: i, face }))],
            addressU: ADDRESS_CLAMP_TO_EDGE,
            addressV: ADDRESS_CLAMP_TO_EDGE,
            // generate mipmaps on the top level only
            mipmaps: i === 0
        }));
    }

    renderAtlas(cubemaps, atlas);

    // the cubemaps share their data with the source, so it is not released here
    cubemaps.forEach(cubemap => cubemap.destroy());
};

/**
 * Converts the legacy prefiltered cubemap data of cubemap assets, stored in dds files, to env
 * atlases. The content of an atlas is rendered on the GPU, so it is lost with the device, and
 * rendered again when the device is restored.
 *
 * @ignore
 */
class DdsPrefilteredConverter {
    /**
     * The converted env atlases, each mapped to the texture of its prefiltered data and its type.
     *
     * @type {Map<Texture, { source: Texture, type: string }>}
     * @private
     */
    _atlases = new Map();

    /**
     * @param {GraphicsDevice} device - The graphics device.
     */
    constructor(device) {
        this.device = device;
        device.on('devicerestored', this._onDeviceRestored, this);
    }

    /**
     * Converts the prefiltered cubemap data to an env atlas.
     *
     * @param {Texture} source - The cubemap holding the prefiltered cubemaps as its mipmaps.
     * @param {string} type - The texture type of the data, such as rgbm.
     * @param {string} name - The name of the env atlas.
     * @returns {Texture} The env atlas.
     */
    convert(source, type, name) {
        this._releaseDestroyed();

        const atlas = new Texture(this.device, {
            name: name,
            width: 512,
            height: 512,
            format: source.format,
            type: type,
            projection: TEXTUREPROJECTION_EQUIRECT,
            addressU: ADDRESS_CLAMP_TO_EDGE,
            addressV: ADDRESS_CLAMP_TO_EDGE,
            mipmaps: false
        });

        renderAtlasFromData(source, type, atlas);
        this._atlases.set(atlas, { source, type });
        return atlas;
    }

    // forget the atlases destroyed since, with their asset unloaded or its data replaced
    _releaseDestroyed() {
        for (const [atlas, { source }] of this._atlases) {
            if (!atlas.device || !source.device) {
                this._atlases.delete(atlas);
            }
        }
    }

    _onDeviceRestored() {
        this._releaseDestroyed();
        for (const [atlas, { source, type }] of this._atlases) {
            renderAtlasFromData(source, type, atlas);
        }
    }
}

export { DdsPrefilteredConverter };
