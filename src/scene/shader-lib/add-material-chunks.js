import { ShaderChunks } from './shader-chunks.js';

/**
 * @import { GraphicsDevice } from '../../platform/graphics/graphics-device.js'
 * @import { ShaderChunkCollection } from '../../platform/graphics/shader-chunk-collection.js'
 */

// the chunk collections added to each device by the materials that bring their own
const addedCollections = new WeakMap();

/**
 * Adds the shader chunks a material needs to the device, the first time the material builds a
 * shader on it, so that an application bundles the chunks of the lit materials only when it uses
 * them. The chunks are added without replacing existing ones, so chunks the application has
 * overridden are kept.
 *
 * @param {GraphicsDevice} device - The graphics device.
 * @param {ShaderChunkCollection[]} collections - The chunk collections, in the languages of the
 * platform package condition, or in both without one.
 * @ignore
 */
const addMaterialChunks = (device, collections) => {
    let added = addedCollections.get(device);
    if (!added) {
        added = new Set();
        addedCollections.set(device, added);
    }
    for (const collection of collections) {
        if (!added.has(collection)) {
            added.add(collection);
            ShaderChunks.get(device, collection.language).add(collection.chunks, false);
        }
    }
};

export { addMaterialChunks };
