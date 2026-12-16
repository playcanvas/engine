import { Debug } from '../../core/debug.js';
import { DeviceCache } from '../../platform/graphics/device-cache.js';

/**
 * @import { GraphicsDevice } from '../../platform/graphics/graphics-device.js'
 * @import { Material } from './material.js'
 */

/**
 * The default material of a device.
 */
class DefaultMaterialEntry {
    /** @type {Material|null} */
    material = null;

    destroy() {
        this.material?.destroy();
        this.material = null;
    }
}

// device cache storing the default material
const defaultMaterialDeviceCache = new DeviceCache();

const getEntry = device => defaultMaterialDeviceCache.get(device, () => new DefaultMaterialEntry());

/**
 * Returns the default material of the device, used for meshes without a material: the material of
 * {@link AppOptions#defaultMaterial}, or the {@link StandardMaterial} featureDefaultMaterial
 * creates. Without either there is none, and meshes without a material are not rendered.
 *
 * @param {GraphicsDevice} device - The graphics device used to own the material.
 * @returns {Material|null} The default material, or null.
 */
function getDefaultMaterial(device) {
    return getEntry(device).material;
}

/**
 * Sets the default material of the device, which it destroys when it is destroyed.
 *
 * @param {GraphicsDevice} device - The graphics device used to own the material.
 * @param {Material} material - The default material.
 */
function setDefaultMaterial(device, material) {
    Debug.assert(material);
    getEntry(device).material = material;
}

export { getDefaultMaterial, setDefaultMaterial };
