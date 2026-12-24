import { Texture } from '../platform/graphics/texture.js';
import { DeviceCache } from '../platform/graphics/device-cache.js';
import {
    ADDRESS_CLAMP_TO_EDGE,
    FILTER_LINEAR, FILTER_NEAREST,
    PIXELFORMAT_RGBA16F,
    TEXTURETYPE_DEFAULT
} from '../platform/graphics/constants.js';
import { areaLightLutsData } from './area-light-luts-data.js';

/**
 * @import { GraphicsDevice } from '../platform/graphics/graphics-device.js'
 */

// the width and height of each LUT texture
const LUT_SIZE = 64;

// the number of values in a row of a LUT texture, and in all of it
const ROW_LENGTH = LUT_SIZE * 4;
const TABLE_LENGTH = LUT_SIZE * ROW_LENGTH;

// the digits the LUT data is written in, in the order of their values
const DIGITS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

// class used to hold LUT textures in the device cache
class AreaLightCacheEntry {
    constructor(texture0, texture1) {
        this.texture0 = texture0;
        this.texture1 = texture1;
    }

    destroy() {
        this.texture0.destroy();
        this.texture1.destroy();
    }
}

// device cache storing LUT textures, taking care of their removal when the device is destroyed
const deviceCache = new DeviceCache();

/**
 * The decoded LUT data, both tables as half floats, shared by all devices and decoded on first
 * use.
 *
 * @type {Uint16Array|null}
 */
let lutData = null;

// the format is described next to the data
const decodeLutData = () => {
    if (!lutData) {
        lutData = new Uint16Array(TABLE_LENGTH * 2);

        let position = 0;
        const readNumber = () => {
            let bits = 0;
            let shift = 0;
            let digit;
            do {
                digit = DIGITS.indexOf(areaLightLutsData[position++]);
                bits |= (digit & 31) << shift;
                shift += 5;
            } while (digit >= 32);
            return (bits & 1) ? ~(bits >> 1) : bits >> 1;
        };

        for (let table = 0; table < 2; table++) {
            for (let channel = 0; channel < 4; channel++) {
                for (let row = 0; row < LUT_SIZE; row++) {
                    let difference = 0;
                    for (let column = 0; column < LUT_SIZE; column++) {
                        const index = table * TABLE_LENGTH + row * ROW_LENGTH + column * 4 + channel;
                        const above = row > 0 ? lutData[index - ROW_LENGTH] : 0;
                        difference += readNumber();
                        lutData[index] = above + difference;
                    }
                }
            }
        }
    }
    return lutData;
};

const createTexture = (device, data) => {
    return new Texture(device, {
        name: 'AreaLightLUT',
        width: LUT_SIZE,
        height: LUT_SIZE,
        format: PIXELFORMAT_RGBA16F,
        addressU: ADDRESS_CLAMP_TO_EDGE,
        addressV: ADDRESS_CLAMP_TO_EDGE,
        type: TEXTURETYPE_DEFAULT,
        magFilter: FILTER_LINEAR,
        minFilter: FILTER_NEAREST,
        anisotropy: 1,
        mipmaps: false,
        levels: [data]
    });
};

// static class managing LUT tables for the area lights
class AreaLightLuts {
    /**
     * Creates the LUT textures of area lights for a device, once, and sets them as uniforms.
     *
     * @param {GraphicsDevice} device - The graphics device.
     */
    static create(device) {
        const entry = deviceCache.get(device, () => {
            const data = decodeLutData();
            return new AreaLightCacheEntry(
                createTexture(device, data.subarray(0, TABLE_LENGTH)),
                createTexture(device, data.subarray(TABLE_LENGTH))
            );
        });

        device.scope.resolve('areaLightsLutTex1').setValue(entry.texture0);
        device.scope.resolve('areaLightsLutTex2').setValue(entry.texture1);
    }
}

export { AreaLightLuts };
