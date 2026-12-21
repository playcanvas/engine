import { TRACEID_RENDER_QUEUE } from '../../../core/constants.js';
import { Debug, DebugHelper } from '../../../core/debug.js';
import { math } from '../../../core/math/math.js';
import {
    pixelFormatInfo, isCompressedPixelFormat, getPixelFormatArrayType,
    ADDRESS_REPEAT, ADDRESS_CLAMP_TO_EDGE, ADDRESS_MIRRORED_REPEAT,
    PIXELFORMAT_DEPTHSTENCIL, isFloat32PixelFormat,
    SAMPLETYPE_UNFILTERABLE_FLOAT, SAMPLETYPE_DEPTH,
    FILTER_NEAREST, FILTER_LINEAR, FILTER_NEAREST_MIPMAP_NEAREST, FILTER_NEAREST_MIPMAP_LINEAR,
    FILTER_LINEAR_MIPMAP_NEAREST, FILTER_LINEAR_MIPMAP_LINEAR, isIntegerPixelFormat, SAMPLETYPE_INT, SAMPLETYPE_UINT,
    BUFFERUSAGE_READ,
    BUFFERUSAGE_COPY_DST
} from '../constants.js';
import { TextureUtils } from '../texture-utils.js';
import { WebgpuDebug } from './webgpu-debug.js';
import { gpuTextureFormats } from './constants.js';

/**
 * @import { Texture } from '../texture.js'
 * @import { TextureView } from '../texture-view.js'
 * @import { WebgpuGraphicsDevice } from './webgpu-graphics-device.js'
 */

// map of ADDRESS_*** to GPUAddressMode
const gpuAddressModes = [];
gpuAddressModes[ADDRESS_REPEAT] = 'repeat';
gpuAddressModes[ADDRESS_CLAMP_TO_EDGE] = 'clamp-to-edge';
gpuAddressModes[ADDRESS_MIRRORED_REPEAT] = 'mirror-repeat';

// map of FILTER_*** to GPUFilterMode for level and mip sampling, and whether only the base level
// is sampled
const gpuFilterModes = [];
gpuFilterModes[FILTER_NEAREST] = { level: 'nearest', mip: 'nearest', baseLevel: true };
gpuFilterModes[FILTER_LINEAR] = { level: 'linear', mip: 'nearest', baseLevel: true };
gpuFilterModes[FILTER_NEAREST_MIPMAP_NEAREST] = { level: 'nearest', mip: 'nearest' };
gpuFilterModes[FILTER_NEAREST_MIPMAP_LINEAR] = { level: 'nearest', mip: 'linear' };
gpuFilterModes[FILTER_LINEAR_MIPMAP_NEAREST] = { level: 'linear', mip: 'nearest' };
gpuFilterModes[FILTER_LINEAR_MIPMAP_LINEAR] = { level: 'linear', mip: 'linear' };

const dummyUse = (thingOne) => {
    // so lint thinks we're doing something with thingOne
};

/**
 * A WebGPU implementation of the Texture.
 *
 * @ignore
 */
class WebgpuTexture {
    /**
     * @type {GPUTexture}
     * @private
     */
    gpuTexture;

    /**
     * @type {GPUTextureView}
     * @private
     */
    view;

    /**
     * An array of samplers, addressed by SAMPLETYPE_*** constant, allowing texture to be sampled
     * using different samplers. Most textures are sampled as interpolated floats, but some can
     * additionally be sampled using non-interpolated floats (raw data) or compare sampling
     * (shadow maps).
     *
     * @type {GPUSampler[]}
     * @private
     */
    samplers = [];

    /**
     * @type {GPUTextureDescriptor}
     * @private
     */
    desc;

    /**
     * @type {GPUTextureFormat}
     * @private
     */
    format;

    /**
     * A cache of texture views keyed by TextureView.key, used for storage texture bindings.
     *
     * @type {Map<number, GPUTextureView>}
     * @private
     */
    viewCache = new Map();

    constructor(texture) {
        /** @type {Texture} */
        this.texture = texture;

        this.format = gpuTextureFormats[texture.format];
        Debug.assert(this.format !== '', `WebGPU does not support texture format ${texture.format} [${pixelFormatInfo.get(texture.format)?.name}] for texture ${texture.name}`, texture);

        if (!texture.device.contextLost) {
            this.create(texture.device);
        }
    }

    create(device) {

        const texture = this.texture;
        const wgpu = device.wgpu;
        const numLevels = texture.numLevels;

        Debug.assert(texture.width > 0 && texture.height > 0, `Invalid texture dimensions ${texture.width}x${texture.height} for texture ${texture.name}`, texture);

        // Without the 'texture-compression-unaligned' feature, WebGPU requires compressed texture
        // dimensions to be multiples of the block size. All compressed formats currently supported
        // by the engine (BC, ETC2, ASTC 4x4) use 4x4 pixel blocks. If ASTC formats with other block
        // sizes (e.g. 5x4, 6x6, 8x8) are added, this needs to use per-format block dimensions
        // instead of a hardcoded 4.
        if (isCompressedPixelFormat(texture.format) && !device.extCompressedTextureUnaligned &&
            (texture.width % 4 !== 0 || texture.height % 4 !== 0)) {
            Debug.error(`Compressed texture '${texture.name}' [${pixelFormatInfo.get(texture.format)?.name}] dimensions ${texture.width}x${texture.height} ` +
                'are not a multiple of the block size 4. WebGPU requires compressed texture dimensions to be multiples of the block size, ' +
                'unless the device supports the texture-compression-unaligned feature. ' +
                `Rounding up to ${math.roundUp(texture.width, 4)}x${math.roundUp(texture.height, 4)}, which may cause minor rendering artifacts.`, texture);
            texture._width = math.roundUp(texture.width, 4);
            texture._height = math.roundUp(texture.height, 4);
        }

        this.desc = {
            size: {
                width: texture.width,
                height: texture.height,
                depthOrArrayLayers: texture.cubemap ? 6 : (texture.array ? texture.arrayLength : (texture.volume ? texture.depth : 1))
            },
            format: this.format,
            mipLevelCount: numLevels,
            // multisampled textures are constrained at the Texture level: 2d, single mip, no
            // storage; RENDER_ATTACHMENT is required and TEXTURE_BINDING / COPY_* are allowed
            sampleCount: texture.samples,
            dimension: texture.volume ? '3d' : '2d',

            // TODO: use only required usage flags
            // COPY_SRC - probably only needed on render target textures, to support copyRenderTarget (grab pass needs it)
            // RENDER_ATTACHMENT - needed for mipmap generation
            usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.COPY_SRC |
                (isCompressedPixelFormat(texture.format) ? 0 : GPUTextureUsage.RENDER_ATTACHMENT) |
                (texture.storage ? GPUTextureUsage.STORAGE_BINDING : 0)
        };

        WebgpuDebug.validate(device);

        this.gpuTexture = wgpu.createTexture(this.desc);
        DebugHelper.setLabel(this.gpuTexture, `${texture.name}${texture.cubemap ? '[cubemap]' : ''}${texture.volume ? '[3d]' : ''}`);

        // default texture view descriptor
        /** @type {GPUTextureViewDescriptor|undefined} */
        let viewDescr;

        // some format require custom default texture view
        if (this.texture.format === PIXELFORMAT_DEPTHSTENCIL) {
            // we expose the depth part of the format
            viewDescr = {
                format: 'depth24plus',
                aspect: 'depth-only'
            };
        }

        this.view = this.createView(viewDescr);

        WebgpuDebug.end(device, 'Texture creation', {
            desc: this.desc,
            texture
        });

        // Clear any cached views since the GPU texture was recreated
        this.viewCache.clear();
    }

    destroy(device) {
        // defer GPU texture destruction until after command buffer submission
        device.deferDestroy(this.gpuTexture);
        this.gpuTexture = null;
        this.view = null;
        this.viewCache.clear();
        this.samplers.length = 0;
    }

    propertyChanged(flag) {
        // samplers need to be recreated
        this.samplers.length = 0;
    }

    /**
     * Returns a texture view. If a TextureView is provided, returns a cached view for those
     * specific parameters (creating it if needed). Otherwise returns the default view.
     *
     * @param {WebgpuGraphicsDevice} device - The graphics device.
     * @param {TextureView} [textureView] - Optional TextureView specifying view parameters.
     * @returns {GPUTextureView} - Returns the view.
     * @private
     */
    getView(device, textureView) {

        this.uploadImmediate(device, this.texture);

        if (textureView) {
            // Check cache for this view configuration
            let view = this.viewCache.get(textureView.key);
            if (!view) {
                // Create and cache the view
                WebgpuDebug.validate(device);
                view = this.createView({
                    baseMipLevel: textureView.baseMipLevel,
                    mipLevelCount: textureView.mipLevelCount,
                    baseArrayLayer: textureView.baseArrayLayer,
                    arrayLayerCount: textureView.arrayLayerCount
                });
                WebgpuDebug.end(device, 'TextureView creation', { textureView, texture: this.texture });
                this.viewCache.set(textureView.key, view);
            }
            return view;
        }

        Debug.call(() => {
            if (!this.view) {
                Debug.errorOnce('View failed to be created for texture, texture is possibly destroyed', this);
            }
        });

        return this.view;
    }

    /**
     * Creates a view of the texture.
     *
     * @param {GPUTextureViewDescriptor} [viewDescr] - The view parameters. Any that are not
     * specified are taken from the texture.
     * @returns {GPUTextureView} The view.
     * @private
     */
    createView(viewDescr) {

        const options = viewDescr ?? {};
        const textureDescr = this.desc;
        const texture = this.texture;

        // '1d', '2d', '2d-array', 'cube', 'cube-array', '3d'
        const defaultViewDimension = () => {
            if (texture.cubemap) return 'cube';
            if (texture.volume) return '3d';
            if (texture.array) return '2d-array';
            return '2d';
        };

        /** @type {GPUTextureViewDescriptor} */
        const desc = {
            format: options.format ?? textureDescr.format,
            dimension: options.dimension ?? defaultViewDimension(),
            aspect: options.aspect ?? 'all',
            baseMipLevel: options.baseMipLevel ?? 0,
            mipLevelCount: options.mipLevelCount ?? textureDescr.mipLevelCount,
            baseArrayLayer: options.baseArrayLayer ?? 0,
            // the depth slices of a 3d texture are not array layers, a 3d view has a single layer
            arrayLayerCount: options.arrayLayerCount ?? (texture.volume ? 1 : textureDescr.depthOrArrayLayers)
        };

        const view = this.gpuTexture.createView(desc);
        DebugHelper.setLabel(view, `${viewDescr ? `CustomView${JSON.stringify(viewDescr)}` : 'DefaultView'}:${this.texture.name}`);

        return view;
    }

    // TODO: share a global map of samplers. Possibly even use shared samplers for bind group,
    // or maybe even have some attached in view bind group and use globally

    /**
     * @param {any} device - The Graphics Device.
     * @param {number} [sampleType] - A sample type for the sampler, SAMPLETYPE_*** constant. If not
     * specified, the sampler type is based on the texture format / texture sampling type.
     * @returns {any} - Returns the sampler.
     */
    getSampler(device, sampleType) {
        let sampler = this.samplers[sampleType];
        if (!sampler) {

            const texture = this.texture;
            let label;

            /** @type GPUSamplerDescriptor */
            const desc = {
                addressModeU: gpuAddressModes[texture.addressU],
                addressModeV: gpuAddressModes[texture.addressV],
                addressModeW: gpuAddressModes[texture.addressW]
            };

            // default for compare sampling of texture
            if (!sampleType && texture.compareOnRead) {
                sampleType = SAMPLETYPE_DEPTH;
            }

            if (sampleType === SAMPLETYPE_DEPTH || sampleType === SAMPLETYPE_INT || sampleType === SAMPLETYPE_UINT) {

                // depth compare sampling
                desc.compare = 'less';
                desc.magFilter = 'linear';
                desc.minFilter = 'linear';
                label = 'Compare';

            } else if (sampleType === SAMPLETYPE_UNFILTERABLE_FLOAT) {

                desc.magFilter = 'nearest';
                desc.minFilter = 'nearest';
                desc.mipmapFilter = 'nearest';
                label = 'Unfilterable';

            } else {

                // 32-bit float formats are only filterable with the float32-filterable feature,
                // 16-bit float formats are always filterable
                const forceNearest = !device.textureFloatFilterable && isFloat32PixelFormat(texture.format);

                if (forceNearest || this.texture.format === PIXELFORMAT_DEPTHSTENCIL || isIntegerPixelFormat(this.texture.format)) {
                    desc.magFilter = 'nearest';
                    desc.minFilter = 'nearest';
                    desc.mipmapFilter = 'nearest';
                    label = 'Nearest';
                } else {
                    const minFilterMode = gpuFilterModes[texture.minFilter];
                    desc.magFilter = gpuFilterModes[texture.magFilter].level;
                    desc.minFilter = minFilterMode.level;
                    desc.mipmapFilter = minFilterMode.mip;

                    // filters without mipmapping sample only the base level of a texture with
                    // mipmaps, as on WebGL. A clamp just above zero, rather than zero, still selects
                    // the min filter when the texture is minified
                    if (minFilterMode.baseLevel) {
                        desc.lodMaxClamp = 0.25;
                    }

                    Debug.call(() => {
                        label = `Texture:${texture.magFilter}-${texture.minFilter}-${desc.mipmapFilter}`;
                    });
                }
            }

            // ensure anisotropic filtering is only set when filtering is correctly
            // set up
            const allLinear = (desc.minFilter === 'linear' &&
                               desc.magFilter === 'linear' &&
                               desc.mipmapFilter === 'linear');
            desc.maxAnisotropy = allLinear ?
                math.clamp(Math.round(texture._anisotropy), 1, device.maxTextureAnisotropy) :
                1;

            sampler = device.wgpu.createSampler(desc);
            DebugHelper.setLabel(sampler, label);
            this.samplers[sampleType] = sampler;
        }

        return sampler;
    }

    loseContext() {
        this.gpuTexture = null;
        this.view = null;
        this.viewCache.clear();
        this.samplers.length = 0;
    }

    /**
     * @param {WebgpuGraphicsDevice} device - The graphics device.
     * @param {Texture} texture - The texture.
     */
    uploadImmediate(device, texture) {

        // Downloads can finish while a replacement device is still being requested.
        if (device.contextLost || device._destroyed) return;

        if (texture._needsUpload || texture._needsMipmapsUpload) {
            Debug.assert(!device.insideRenderPass,
                `Texture.upload() for "${texture.name}" was called while inside a render pass, which is not currently supported. ` +
                'Move texture updates to the before() or after() function of the RenderPass.');

            WebgpuDebug.validate(device);
            this.uploadData(device);
            WebgpuDebug.end(device, 'Texture upload', { texture });

            texture._needsUpload = false;
            texture._needsMipmapsUpload = false;
        }
    }

    /**
     * @param {WebgpuGraphicsDevice} device - The graphics
     * device.
     */
    uploadData(device) {

        const texture = this.texture;

        // If texture dimensions have changed, recreate the GPU texture (for example loading external texture
        // with different dimensions)
        if (this.desc && (this.desc.size.width !== texture.width || this.desc.size.height !== texture.height)) {
            Debug.warnOnce(`Texture '${texture.name}' is being recreated due to dimension change from ${this.desc.size.width}x${this.desc.size.height} to ${texture.width}x${texture.height}. Consider creating the texture with correct dimensions to avoid recreation.`);

            device.deferDestroy(this.gpuTexture);
            this.create(device);

            // Notify bind groups that this texture has changed and needs rebinding
            texture.renderVersionDirty = device.renderVersion;
        }

        if (texture._levels) {

            // upload texture data if any
            let anyUploads = false;
            let anyLevelMissing = false;
            const requiredMipLevels = texture.numLevels;
            for (let mipLevel = 0; mipLevel < requiredMipLevels; mipLevel++) {

                const mipObject = texture._levels[mipLevel];
                if (mipObject) {

                    if (texture.cubemap) {

                        for (let face = 0; face < 6; face++) {

                            const faceSource = mipObject[face];
                            if (faceSource) {
                                if (this.isExternalImage(faceSource)) {

                                    this.uploadExternalImage(device, faceSource, mipLevel, face);
                                    anyUploads = true;

                                } else if (ArrayBuffer.isView(faceSource)) { // typed array

                                    this.uploadTypedArrayData(device, faceSource, mipLevel, face);
                                    anyUploads = true;

                                } else {

                                    Debug.error('Unsupported texture source data for cubemap face', faceSource);
                                }
                            } else {
                                anyLevelMissing = true;
                            }
                        }

                    } else if (texture._volume) { // 3d texture

                        if (ArrayBuffer.isView(mipObject)) {

                            // typed array holding all depth slices of the mip level
                            this.uploadTypedArrayData(device, mipObject, mipLevel, 0);
                            anyUploads = true;

                        } else {

                            Debug.error('Unsupported texture source data for a volume texture, only typed arrays are supported', mipObject);
                        }

                    } else if (texture.array) { // texture array

                        if (texture.arrayLength === mipObject.length) {

                            for (let index = 0; index < texture._arrayLength; index++) {
                                const arraySource = mipObject[index];

                                if (this.isExternalImage(arraySource)) {

                                    this.uploadExternalImage(device, arraySource, mipLevel, index);
                                    anyUploads = true;

                                } else if (ArrayBuffer.isView(arraySource)) { // typed array

                                    this.uploadTypedArrayData(device, arraySource, mipLevel, index);
                                    anyUploads = true;

                                } else {

                                    Debug.error('Unsupported texture source data for texture array entry', arraySource);
                                }
                            }
                        } else {
                            anyLevelMissing = true;
                        }

                    } else { // 2d texture

                        if (device._isHTMLElementInterface(mipObject) && device.supportsHtmlTextures) {

                            // generic HTML element via the HTML-in-Canvas API
                            this.uploadElementImage(device, mipObject, mipLevel, 0);
                            anyUploads = true;

                        } else if (this.isExternalImage(mipObject)) {

                            this.uploadExternalImage(device, mipObject, mipLevel, 0);
                            anyUploads = true;

                        } else if (ArrayBuffer.isView(mipObject)) { // typed array

                            this.uploadTypedArrayData(device, mipObject, mipLevel, 0);
                            anyUploads = true;

                        } else {

                            Debug.error('Unsupported texture source data', mipObject);
                        }
                    }
                } else {
                    anyLevelMissing = true;
                }
            }

            if (anyUploads && anyLevelMissing && texture.mipmaps && !isCompressedPixelFormat(texture.format) && !isIntegerPixelFormat(texture.format)) {
                device.mipmapRenderer.generate(this);
            }

            // update vram stats
            if (texture._gpuSize) {
                texture.adjustVramSizeTracking(device._vram, -texture._gpuSize);
            }

            texture._gpuSize = texture.gpuSize;
            texture.adjustVramSizeTracking(device._vram, texture._gpuSize);

            if (texture.releaseSourceAfterUpload) {
                texture.releaseSources();
            }
        }
    }

    // image types supported by copyExternalImageToTexture
    isExternalImage(image) {
        return (typeof ImageBitmap !== 'undefined' && image instanceof ImageBitmap) ||
            (typeof HTMLVideoElement !== 'undefined' && image instanceof HTMLVideoElement) ||
            (typeof HTMLCanvasElement !== 'undefined' && image instanceof HTMLCanvasElement) ||
            (typeof OffscreenCanvas !== 'undefined' && image instanceof OffscreenCanvas);
    }

    uploadExternalImage(device, image, mipLevel, index) {

        Debug.assert(mipLevel < this.desc.mipLevelCount, `Accessing mip level ${mipLevel} of texture with ${this.desc.mipLevelCount} mip levels`, this);

        const src = {
            source: image,
            origin: [0, 0],
            flipY: false
        };

        const dst = {
            texture: this.gpuTexture,
            mipLevel: mipLevel,
            origin: [0, 0, index],
            aspect: 'all',  // can be: "all", "stencil-only", "depth-only"
            premultipliedAlpha: this.texture._premultiplyAlpha
        };

        const copySize = {
            width: this.desc.size.width,
            height: this.desc.size.height,
            depthOrArrayLayers: 1   // single layer
        };

        // submit existing scheduled commands to the queue before copying to preserve the order
        device.submit();

        // create 2d context so webgpu can upload the texture
        dummyUse(typeof HTMLCanvasElement !== 'undefined' && image instanceof HTMLCanvasElement && image.getContext('2d'));

        Debug.trace(TRACEID_RENDER_QUEUE, `IMAGE-TO-TEX: mip:${mipLevel} index:${index} ${this.texture.name}`);
        device.wgpu.queue.copyExternalImageToTexture(src, dst, copySize);
    }

    // upload a generic HTML element via the HTML-in-Canvas API
    uploadElementImage(device, element, mipLevel, index) {

        Debug.assert(mipLevel < this.desc.mipLevelCount, `Accessing mip level ${mipLevel} of texture with ${this.desc.mipLevelCount} mip levels`, this);

        const dst = {
            texture: this.gpuTexture,
            mipLevel: mipLevel,
            origin: [0, 0, index],
            aspect: 'all',  // can be: "all", "stencil-only", "depth-only"
            premultipliedAlpha: this.texture._premultiplyAlpha
        };

        // texture dimensions at the specified mip level
        const width = TextureUtils.calcLevelDimension(this.texture.width, mipLevel);
        const height = TextureUtils.calcLevelDimension(this.texture.height, mipLevel);

        // submit existing scheduled commands to the queue before copying to preserve the order
        device.submit();

        Debug.trace(TRACEID_RENDER_QUEUE, `ELEMENT-TO-TEX: mip:${mipLevel} index:${index} ${this.texture.name}`);

        // scale the element's rendered image to the mip level's dimensions
        const source = { source: element };
        const queue = device.wgpu.queue;
        if (queue.drawElementImageToTexture) {
            queue.drawElementImageToTexture(source, { ...dst, size: { width, height } });
        } else {
            // Chrome 154 and earlier
            queue.copyElementImageToTexture(source, { destination: dst, width, height });
        }
    }

    uploadTypedArrayData(device, data, mipLevel, index) {

        const texture = this.texture;
        const wgpu = device.wgpu;

        /** @type {GPUTexelCopyTextureInfo} */
        const dest = {
            texture: this.gpuTexture,
            origin: [0, 0, index],
            mipLevel: mipLevel
        };

        // texture dimensions at the specified mip level, a volume texture uploads all its depth slices
        const width = TextureUtils.calcLevelDimension(texture.width, mipLevel);
        const height = TextureUtils.calcLevelDimension(texture.height, mipLevel);
        const depth = texture.volume ? TextureUtils.calcLevelDimension(texture.depth, mipLevel) : 1;

        // data sizes
        const byteSize = TextureUtils.calcLevelGpuSize(width, height, depth, texture.format);
        Debug.assert(byteSize === data.byteLength,
            `Error uploading data to texture, the data byte size of ${data.byteLength} does not match required ${byteSize}`, texture);

        const formatInfo = pixelFormatInfo.get(texture.format);
        Debug.assert(formatInfo);

        /** @type {GPUTexelCopyBufferLayout} */
        let dataLayout;
        let size;

        if (formatInfo.size) {
            // uncompressed format
            dataLayout = {
                offset: 0,
                bytesPerRow: formatInfo.size * width,
                rowsPerImage: height
            };
            size = {
                width: width,
                height: height,
                depthOrArrayLayers: depth
            };
        } else if (formatInfo.blockSize) {
            // compressed format
            const blockDim = (size) => {
                return Math.floor((size + 3) / 4);
            };
            dataLayout = {
                offset: 0,
                bytesPerRow: formatInfo.blockSize * blockDim(width),
                rowsPerImage: blockDim(height)
            };
            // WebGPU requires the copy size to be a multiple of the block size, so round it up to
            // cover the partial blocks of mip levels that are not a multiple of the block size,
            // for example the 8x6 level of a 1024x768 texture
            size = {
                width: math.roundUp(width, 4),
                height: math.roundUp(height, 4),
                depthOrArrayLayers: depth
            };
        } else {
            Debug.assert(false, `WebGPU does not yet support texture format ${formatInfo.name} for texture ${texture.name}`, texture);
        }

        // submit existing scheduled commands to the queue before copying to preserve the order
        device.submit();

        Debug.trace(TRACEID_RENDER_QUEUE, `WRITE-TEX: mip:${mipLevel} index:${index} ${this.texture.name}`);
        wgpu.queue.writeTexture(dest, data, dataLayout, size);
    }

    /**
     * Writes a typed array to a region of the texture, see {@link Texture#write}.
     *
     * @param {WebgpuGraphicsDevice} device - The graphics device.
     * @param {ArrayBufferView} data - The pixel data of the region.
     * @param {{ mipLevel: number, layer: number, x: number, y: number, z: number, width: number, height: number, depth: number }} region - The
     * region to write. The layer is the cubemap face or the array layer, and z the first depth
     * slice of a volume texture.
     */
    writeData(device, data, region) {
        const texture = this.texture;
        const { mipLevel, layer, x, y, z, width, height, depth } = region;
        const formatInfo = pixelFormatInfo.get(texture.format);

        /** @type {GPUTexelCopyBufferLayout} */
        let dataLayout;
        let copyWidth = width;
        let copyHeight = height;

        if (formatInfo.blockSize) {
            // compressed format: rows of 4x4 blocks. The copy size must be a multiple of the block
            // size, so a region reaching the edge of a mip level which is not a multiple of it is
            // rounded up to cover its partial blocks
            const blocksX = Math.floor((width + 3) / 4);
            const blocksY = Math.floor((height + 3) / 4);
            dataLayout = { offset: 0, bytesPerRow: formatInfo.blockSize * blocksX, rowsPerImage: blocksY };
            copyWidth = blocksX * 4;
            copyHeight = blocksY * 4;
        } else {
            dataLayout = { offset: 0, bytesPerRow: formatInfo.size * width, rowsPerImage: height };
        }

        /** @type {GPUTexelCopyTextureInfo} */
        const dest = {
            texture: this.gpuTexture,
            mipLevel: mipLevel,
            origin: [x, y, texture.volume ? z : layer]
        };

        // submit existing scheduled commands to the queue before writing to preserve the order
        device.submit();

        Debug.trace(TRACEID_RENDER_QUEUE, `WRITE-TEX: mip:${mipLevel} layer:${layer} ${texture.name}`);
        device.wgpu.queue.writeTexture(dest, data, dataLayout, {
            width: copyWidth,
            height: copyHeight,
            depthOrArrayLayers: depth
        });
    }

    /**
     * Writes a browser source to a region of the texture, see {@link Texture#write}.
     *
     * @param {WebgpuGraphicsDevice} device - The graphics device.
     * @param {*} source - The image, image bitmap, canvas, video, video frame or image data.
     * @param {{ mipLevel: number, layer: number, x: number, y: number, width: number, height: number }} region - The
     * region to write.
     * @param {number} sourceX - The left edge of the part of the source to write.
     * @param {number} sourceY - The top edge of the part of the source to write.
     * @param {boolean} flipY - True to flip the source vertically.
     * @param {boolean} premultiplyAlpha - True to premultiply the color of the source by its alpha.
     */
    writeImage(device, source, region, sourceX, sourceY, flipY, premultiplyAlpha) {
        const { mipLevel, layer, x, y, width, height } = region;

        // submit existing scheduled commands to the queue before copying to preserve the order
        device.submit();

        // create 2d context so webgpu can upload the texture
        dummyUse(typeof HTMLCanvasElement !== 'undefined' && source instanceof HTMLCanvasElement && source.getContext('2d'));

        Debug.trace(TRACEID_RENDER_QUEUE, `IMAGE-TO-TEX: mip:${mipLevel} layer:${layer} ${this.texture.name}`);
        device.wgpu.queue.copyExternalImageToTexture({
            source: source,
            origin: [sourceX, sourceY],
            flipY: flipY
        }, {
            texture: this.gpuTexture,
            mipLevel: mipLevel,
            origin: [x, y, layer],
            aspect: 'all',
            premultipliedAlpha: premultiplyAlpha
        }, {
            width: width,
            height: height,
            depthOrArrayLayers: 1
        });
    }

    /**
     * Draws an HTML element into a region of the texture, scaled to it, using the HTML-in-Canvas
     * API, see {@link Texture#write}.
     *
     * @param {WebgpuGraphicsDevice} device - The graphics device.
     * @param {HTMLElement} element - The element.
     * @param {{ mipLevel: number, layer: number, x: number, y: number, width: number, height: number }} region - The
     * region to write.
     * @param {boolean} premultiplyAlpha - True to premultiply the color of the element by its alpha.
     */
    writeElement(device, element, region, premultiplyAlpha) {
        const { mipLevel, layer, x, y, width, height } = region;
        const dst = {
            texture: this.gpuTexture,
            mipLevel: mipLevel,
            origin: [x, y, layer],
            aspect: 'all',
            premultipliedAlpha: premultiplyAlpha
        };

        // submit existing scheduled commands to the queue before copying to preserve the order
        device.submit();

        Debug.trace(TRACEID_RENDER_QUEUE, `ELEMENT-TO-TEX: mip:${mipLevel} ${this.texture.name}`);
        const queue = device.wgpu.queue;
        if (queue.drawElementImageToTexture) {
            queue.drawElementImageToTexture({ source: element }, { ...dst, size: { width, height } });
        } else {
            // Chrome 154 and earlier
            queue.copyElementImageToTexture({ source: element }, { destination: dst, width, height });
        }
    }

    /**
     * Generates the mipmaps of the texture from its mip level 0, with the filter the texture
     * specifies by {@link Texture#mipmapFilter}.
     *
     * @param {WebgpuGraphicsDevice} device - The graphics device.
     * @param {number} [layer] - The cubemap face or array layer to generate the mipmaps of. When
     * not specified, they are generated for all of them.
     */
    generateMipmaps(device, layer) {
        device.mipmapRenderer.generate(this, layer, this.texture.mipmapFilter);
    }

    read(x, y, width, height, options) {

        const mipLevel = options.mipLevel ?? 0;
        const data = options.data ?? null;
        const immediate = options.immediate ?? false;

        const texture = this.texture;
        const formatInfo = pixelFormatInfo.get(texture.format);
        Debug.assert(formatInfo);
        Debug.assert(formatInfo.size);

        // the cubemap face or array layer, or the depth slices of a volume texture - a single
        // slice, or all slices of the mip level
        const layer = texture.volume ? (options.slice ?? 0) : (options.layer ?? options.face ?? 0);
        const layerCount = texture.volume && options.slice === undefined ? TextureUtils.calcLevelDimension(texture.depth, mipLevel) : 1;

        const bytesPerRow = width * formatInfo.size;

        // bytesPerRow must be a multiple of 256
        const paddedBytesPerRow = math.roundUp(bytesPerRow, 256);
        const size = paddedBytesPerRow * height * layerCount;

        // create a temporary staging buffer
        /** @type {WebgpuGraphicsDevice} */
        const device = texture.device;
        const stagingBuffer = device.createBufferImpl(BUFFERUSAGE_READ | BUFFERUSAGE_COPY_DST);
        stagingBuffer.allocate(device, size);

        const src = {
            texture: this.gpuTexture,
            mipLevel: mipLevel,
            origin: [x, y, layer]
        };

        const dst = {
            buffer: stagingBuffer.buffer,
            offset: 0,
            bytesPerRow: paddedBytesPerRow,
            rowsPerImage: height
        };

        const copySize = {
            width,
            height,
            depthOrArrayLayers: layerCount
        };

        // copy the GPU texture to the staging buffer
        const commandEncoder = device.getCommandEncoder();
        commandEncoder.copyTextureToBuffer(src, dst, copySize);

        // async read data from the staging buffer to a temporary array
        return device.readBuffer(stagingBuffer, size, null, immediate).then((temp) => {

            // determine target buffer - use user's data buffer or allocate new
            const ArrayType = getPixelFormatArrayType(texture.format);
            const rowCount = height * layerCount;
            const targetBuffer = data?.buffer ?? new ArrayBuffer(rowCount * bytesPerRow);
            const target = new Uint8Array(targetBuffer, data?.byteOffset ?? 0, rowCount * bytesPerRow);

            // remove the 256 alignment padding from the end of each row, the rows of the slices
            // follow each other
            for (let i = 0; i < rowCount; i++) {
                const srcOffset = i * paddedBytesPerRow;
                const dstOffset = i * bytesPerRow;
                target.set(temp.subarray(srcOffset, srcOffset + bytesPerRow), dstOffset);
            }

            // return user's data or create correctly-typed array view
            return data ?? new ArrayType(targetBuffer);
        });
    }

    /**
     * Copies a region of a source texture into this texture. See {@link Texture#copy}.
     *
     * @param {Texture} source - The source texture.
     * @param {object} options - The copy options.
     * @returns {boolean} True if the copy was successful.
     */
    copy(source, options) {

        /** @type {WebgpuGraphicsDevice} */
        const device = this.texture.device;

        const sourceMipLevel = options.sourceMipLevel ?? 0;
        const destMipLevel = options.destMipLevel ?? 0;

        // the cubemap face or array layer, or the depth slices of volume textures - a single slice,
        // or all slices of the source mip level
        const layer = source.volume ? (options.slice ?? 0) : (options.layer ?? options.face ?? 0);
        const layerCount = source.volume && options.slice === undefined ? TextureUtils.calcLevelDimension(source.depth, sourceMipLevel) : 1;

        const sx = options.sourceX ?? 0;
        const sy = options.sourceY ?? 0;
        const dx = options.destX ?? 0;
        const dy = options.destY ?? 0;
        const w = options.width ?? Math.max(1, source.width >> sourceMipLevel);
        const h = options.height ?? Math.max(1, source.height >> sourceMipLevel);

        // ensure any deferred texture uploads are flushed before recording the copy, as this
        // copy is recorded outside of a render / compute pass (which would otherwise flush them)
        device._uploadDirtyTextures();

        const commandEncoder = device.getCommandEncoder();
        commandEncoder.copyTextureToTexture(
            { texture: source.impl.gpuTexture, mipLevel: sourceMipLevel, origin: [sx, sy, layer] },
            { texture: this.gpuTexture, mipLevel: destMipLevel, origin: [dx, dy, layer] },
            { width: w, height: h, depthOrArrayLayers: layerCount }
        );

        return true;
    }
}

export { WebgpuTexture };
