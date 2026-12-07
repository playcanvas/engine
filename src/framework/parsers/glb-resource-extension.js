/**
 * @import { GraphicsDevice } from '../../platform/graphics/graphics-device.js'
 * @import { Mesh } from '../../scene/mesh.js'
 * @import { ResourceLoader } from '../handlers/loader.js'
 */

/**
 * An optional part of glTF parsing, such as a glTF extension or the animations. An extension
 * creates a collection of resources on the parse result, or the meshes of the primitives it
 * handles, or both. Extensions are registered with the resource loader by the features and
 * component systems that use them, so that applications without them do not bundle their code.
 *
 * @typedef {object} GlbResourceExtension
 * @property {string} name - The name the extension is registered with, the glTF extension name for
 * a glTF extension.
 * @property {string} [resourceName] - Name of the property populated on the parsed resources, by
 * `createResources`.
 * @property {(primitive: object) => boolean} [handlesPrimitive] - Returns true when the extension
 * handles the primitive instead of the normal mesh path, and creates no mesh for it.
 * @property {(device: GraphicsDevice, primitive: object, accessors: object[], bufferViews: Uint8Array[], promises: Promise<void>[]) => Mesh|null} [createMesh] -
 * Creates the mesh of a primitive the extension handles, such as a compressed one, in place of the
 * mesh of its uncompressed data, given the graphics device, the glTF primitive, the glTF accessors
 * and the data of the buffer views. A mesh completed later, such as one decoded on a worker, adds
 * the promise of its completion to the promises. Returns null for a primitive the extension does
 * not handle.
 * @property {(gltfBuffer: object) => boolean} [skipBuffer] - Returns true when a glTF buffer is
 * not loaded, such as a buffer of uncompressed fallback data the extension decodes the compressed
 * data of instead.
 * @property {(gltfBufferView: object, buffers: Promise<Uint8Array|null>[]) => Promise<Uint8Array>|null} [decodeBufferView] -
 * Decodes a compressed glTF buffer view, given the promises of the loaded glTF buffers. Returns
 * null for a buffer view the extension does not decode, which then uses its buffer data.
 * @property {(device: GraphicsDevice, gltf: object, bufferViews: Uint8Array[], nodes: object[], options: object) => *} [createResources] -
 * Creates the resources, given the graphics device, the glTF json, the data of its buffer views,
 * the created nodes and the options of the asset.
 * @ignore
 */

/**
 * The extensions registered with each resource loader. The registry lives on the loader rather
 * than on the container handler, so extensions can be registered before or after the handler is
 * added, and code registering them does not need the handler.
 *
 * @type {WeakMap<ResourceLoader, Map<string, GlbResourceExtension>>}
 */
const registries = new WeakMap();

/**
 * Registers a glTF resource extension with a resource loader, for the glTF files it loads.
 *
 * @param {ResourceLoader} loader - The resource loader.
 * @param {GlbResourceExtension} extension - The extension implementation.
 * @ignore
 */
const registerGlbResourceExtension = (loader, extension) => {
    let registry = registries.get(loader);
    if (!registry) {
        registry = new Map();
        registries.set(loader, registry);
    }
    registry.set(extension.name, extension);
};

/**
 * Unregisters a glTF resource extension from a resource loader.
 *
 * @param {ResourceLoader} loader - The resource loader.
 * @param {string} name - The name of the extension.
 * @ignore
 */
const unregisterGlbResourceExtension = (loader, name) => {
    registries.get(loader)?.delete(name);
};

/**
 * Returns the glTF resource extensions registered with a resource loader.
 *
 * @param {ResourceLoader|undefined} loader - The resource loader, undefined for a handler that was
 * not added to one.
 * @returns {GlbResourceExtension[]} The registered extensions.
 * @ignore
 */
const getGlbResourceExtensions = (loader) => {
    const registry = loader && registries.get(loader);
    return registry ? Array.from(registry.values()) : [];
};

export {
    registerGlbResourceExtension,
    unregisterGlbResourceExtension,
    getGlbResourceExtensions
};
