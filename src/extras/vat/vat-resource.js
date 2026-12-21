import { Debug } from '../../core/debug.js';
import { Vec3 } from '../../core/math/vec3.js';
import {
    ADDRESS_CLAMP_TO_EDGE, ADDRESS_REPEAT, FILTER_LINEAR, FILTER_LINEAR_MIPMAP_LINEAR, FILTER_NEAREST,
    PIXELFORMAT_RGBA16U, PIXELFORMAT_SRGBA8, PRIMITIVE_TRIANGLES
} from '../../platform/graphics/constants.js';
import { Texture } from '../../platform/graphics/texture.js';
import { Mesh } from '../../scene/mesh.js';
import { octDecode, readVatContainer } from './vat-container.js';

/**
 * @import { BoundingBox } from '../../core/shape/bounding-box.js'
 * @import { GraphicsDevice } from '../../platform/graphics/graphics-device.js'
 * @import { VatAnimation, VatData } from './vat-container.js'
 */

/**
 * Decodes the albedo image embedded in VAT data, or resolves to null when there is none, or when
 * the environment cannot decode images.
 *
 * @param {VatData} data - The VAT data.
 * @returns {Promise<ImageBitmap|null>} The decoded image.
 * @ignore
 */
const decodeVatAlbedo = (data) => {
    if (!data.albedo || typeof createImageBitmap === 'undefined') {
        return Promise.resolve(null);
    }
    const bytes = /** @type {Uint8Array<ArrayBuffer>} */ (data.albedo.data);
    const blob = new Blob([bytes], { type: data.albedo.mimeType });
    return createImageBitmap(blob);
};

/**
 * Creates the character mesh. Its positions and normals are only a rest pose - the animated values
 * are read from the VAT texture by the vertex shader, which addresses the texture with the vertex
 * index.
 *
 * @param {GraphicsDevice} device - The graphics device.
 * @param {VatData} data - The VAT data.
 * @returns {Mesh} The created mesh.
 */
const createVatMesh = (device, data) => {

    const vertexCount = data.vertexCount;
    const positions = new Float32Array(vertexCount * 3);
    const normals = new Float32Array(vertexCount * 3);
    const vat = /** @type {Uint16Array} */ (data.vat);

    const min = data.bounds.getMin();
    const size = data.bounds.halfExtents;
    const normal = new Vec3();

    for (let i = 0; i < vertexCount; i++) {

        const texel = i * data.frameCount * 4;

        positions[i * 3] = min.x + (vat[texel] / 65535) * size.x * 2;
        positions[i * 3 + 1] = min.y + (vat[texel + 1] / 65535) * size.y * 2;
        positions[i * 3 + 2] = min.z + (vat[texel + 2] / 65535) * size.z * 2;

        const packed = vat[texel + 3];
        octDecode(((packed & 0xff) / 255) * 2 - 1, ((packed >> 8) / 255) * 2 - 1, normal);
        normals[i * 3] = normal.x;
        normals[i * 3 + 1] = normal.y;
        normals[i * 3 + 2] = normal.z;
    }

    const mesh = new Mesh(device);
    mesh.setPositions(positions);
    mesh.setNormals(normals);
    mesh.setUvs(0, /** @type {Float32Array} */ (data.uvs));
    mesh.setIndices(/** @type {Uint16Array|Uint32Array} */ (data.indices));
    mesh.update(PRIMITIVE_TRIANGLES, false);

    // the mesh deforms over the animation, so use the bounds of all frames
    mesh.aabb = data.bounds.clone();

    return mesh;
};

/**
 * The GPU resources of a VAT (Vertex Animation Texture) character: the vertex animation texture,
 * the mesh and the optional albedo texture, together with the description of the animations they
 * hold. This is the resource of an asset of type `vat`, loaded by the {@link VatHandler}, and is
 * rendered by any number of {@link VatRenderer}s. It is immutable once created.
 *
 * Unloading the asset destroys the resource, so destroy the renderers using it first.
 *
 * The `.vat` format stores a single mesh with a single embedded albedo texture. Characters made of
 * several meshes or materials need to be baked per part.
 *
 * @category Graphics
 * @example
 * app.loader.addHandler('vat', new VatHandler(app));
 * const asset = new Asset('character', 'vat', { url: 'character.vat' });
 * asset.ready(() => {
 *     const resource = asset.resource;
 *     console.log(resource.animations.map(animation => animation.name));
 * });
 * app.assets.add(asset);
 * app.assets.load(asset);
 */
class VatResource {
    /**
     * The graphics device the resource was created on.
     *
     * @type {GraphicsDevice}
     * @readonly
     */
    device;

    /**
     * The rate at which the source animations were sampled, in frames per second.
     *
     * @type {number}
     * @readonly
     */
    fps;

    /**
     * The number of vertices of the character.
     *
     * @type {number}
     * @readonly
     */
    vertexCount;

    /**
     * The total number of frames stored per vertex, across all animations.
     *
     * @type {number}
     * @readonly
     */
    frameCount;

    /**
     * The animations stored in the resource.
     *
     * @type {VatAnimation[]}
     * @readonly
     */
    animations;

    /**
     * The local space bounds of the character, covering all frames of all animations.
     *
     * @type {BoundingBox}
     * @readonly
     */
    bounds;

    /**
     * The vertex animation texture, holding the quantized position and the encoded normal of every
     * vertex for every frame.
     *
     * @type {Texture}
     * @readonly
     */
    vatTexture;

    /**
     * The albedo (base color) texture embedded in the data, or null when there is none.
     *
     * @type {Texture|null}
     * @readonly
     */
    albedoTexture;

    /**
     * The mesh of the character.
     *
     * @type {Mesh}
     * @readonly
     */
    mesh;

    /**
     * Create a new VatResource. This is normally created by the {@link VatHandler}, or by
     * {@link VatResource.fromArrayBuffer} for data generated at runtime.
     *
     * @param {GraphicsDevice} device - The graphics device.
     * @param {VatData} data - The parsed VAT data.
     * @param {ImageBitmap|null} [albedoImage] - The decoded albedo image, if the data embeds one.
     * @ignore
     */
    constructor(device, data, albedoImage = null) {

        this.device = device;
        this.fps = data.fps;
        this.vertexCount = data.vertexCount;
        this.frameCount = data.frameCount;
        this.animations = data.animations;
        this.bounds = data.bounds;

        Debug.assert((data.width & (data.width - 1)) === 0, 'VatResource: the texture width must be a power of two');

        const levels = /** @type {any} */ ([data.vat]);
        this.vatTexture = new Texture(device, {
            name: 'vatMap',
            width: data.width,
            height: data.height,
            format: PIXELFORMAT_RGBA16U,
            mipmaps: false,
            minFilter: FILTER_NEAREST,
            magFilter: FILTER_NEAREST,
            addressU: ADDRESS_CLAMP_TO_EDGE,
            addressV: ADDRESS_CLAMP_TO_EDGE,
            levels: levels
        });

        this.albedoTexture = albedoImage ? new Texture(device, {
            name: 'vatAlbedo',
            width: albedoImage.width,
            height: albedoImage.height,
            format: PIXELFORMAT_SRGBA8,
            mipmaps: true,
            minFilter: FILTER_LINEAR_MIPMAP_LINEAR,
            magFilter: FILTER_LINEAR,
            addressU: ADDRESS_REPEAT,
            addressV: ADDRESS_REPEAT,
            anisotropy: 8,
            levels: [albedoImage]
        }) : null;

        // the resource owns the mesh - the reference keeps it alive while renderers come and go, as
        // a mesh instance destroys its mesh when it releases the last reference
        this.mesh = createVatMesh(device, data);
        this.mesh.incRefCount();
    }

    /**
     * Creates a resource from a VAT container held in memory, for example one just generated by
     * {@link VatBaker#bake}.
     *
     * @param {GraphicsDevice} device - The graphics device.
     * @param {ArrayBuffer} buffer - The VAT container.
     * @returns {Promise<VatResource>} The created resource.
     */
    static async fromArrayBuffer(device, buffer) {
        const data = readVatContainer(buffer);
        const albedoImage = await decodeVatAlbedo(data);
        return new VatResource(device, data, albedoImage);
    }

    /**
     * Returns the index of the animation of the given name, or -1 when not found.
     *
     * @param {string} name - The name of the animation.
     * @returns {number} The index of the animation.
     */
    getAnimationIndex(name) {
        return this.animations.findIndex(animation => animation.name === name);
    }

    /**
     * Destroys the textures and the mesh of the resource.
     */
    destroy() {
        this.vatTexture?.destroy();
        this.albedoTexture?.destroy();

        const mesh = this.mesh;
        if (mesh) {
            mesh.decRefCount();
            if (mesh.refCount < 1) {
                mesh.destroy();
            }
        }

        const self = /** @type {any} */ (this);
        self.vatTexture = null;
        self.albedoTexture = null;
        self.mesh = null;
    }
}

export { VatResource, decodeVatAlbedo };
