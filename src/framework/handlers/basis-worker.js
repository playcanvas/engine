// Basis worker
function BasisWorker() {
    // basis compression format enums, reproduced here
    const BASIS_FORMAT = {
        cTFETC1: 0,                         // etc1
        cTFETC2: 1,                         // etc2
        cTFBC1: 2,                          // dxt1
        cTFBC3: 3,                          // dxt5
        cTFASTC_4x4: 10,                    // ASTC
        // uncompressed (fallback) format
        cTFRGBA32: 13                       // rgba 8888
    };

    // map of GPU to basis format for textures without alpha
    const opaqueMapping = {
        astc: BASIS_FORMAT.cTFASTC_4x4,
        dxt: BASIS_FORMAT.cTFBC1,
        etc2: BASIS_FORMAT.cTFETC1,
        none: BASIS_FORMAT.cTFRGBA32
    };

    // map of GPU to basis format for textures with alpha
    const alphaMapping = {
        astc: BASIS_FORMAT.cTFASTC_4x4,
        dxt: BASIS_FORMAT.cTFBC3,
        etc2: BASIS_FORMAT.cTFETC2,
        none: BASIS_FORMAT.cTFRGBA32
    };

    // engine pixel format constants, reproduced here
    const PIXEL_FORMAT = {
        ETC2_RGB: 22,
        ETC2_RGBA: 23,
        DXT1: 8,
        DXT5: 10,
        ASTC_4x4: 28,
        R8_G8_B8_A8: 7
    };

    // map of basis format to engine pixel format
    const basisToEngineMapping = (basisFormat) => {
        switch (basisFormat) {
            case BASIS_FORMAT.cTFETC1: return PIXEL_FORMAT.ETC2_RGB;
            case BASIS_FORMAT.cTFETC2: return PIXEL_FORMAT.ETC2_RGBA;
            case BASIS_FORMAT.cTFBC1: return PIXEL_FORMAT.DXT1;
            case BASIS_FORMAT.cTFBC3: return PIXEL_FORMAT.DXT5;
            case BASIS_FORMAT.cTFASTC_4x4: return PIXEL_FORMAT.ASTC_4x4;
            case BASIS_FORMAT.cTFRGBA32: return PIXEL_FORMAT.R8_G8_B8_A8;
        }
    };

    const performanceNow = () => {
        return (typeof performance !== 'undefined') ? performance.now() : 0;
    };

    // globals, set on worker init
    let basis;
    let rgbPriority;
    let rgbaPriority;

    const chooseTargetFormat = (deviceDetails, hasAlpha, isUASTC) => {
        // attempt to match file compression scheme with runtime compression
        if (isUASTC) {
            if (deviceDetails.formats.astc) {
                return 'astc';
            }
        } else if (deviceDetails.formats.etc2) {
            return 'etc2';
        }

        const testInOrder = (priority) => {
            for (let i = 0; i < priority.length; ++i) {
                const format = priority[i];
                if (deviceDetails.formats[format]) {
                    return format;
                }
            }
            return 'none';
        };

        return testInOrder(hasAlpha ? rgbaPriority : rgbPriority);
    };

    // return true if the texture dimensions are valid for the target format
    const dimensionsValid = (width, height, format, deviceDetails) => {
        const blockAligned = ((width & 0x3) === 0) && ((height & 0x3) === 0);
        switch (format) {
            // etc1, 2, astc
            case BASIS_FORMAT.cTFETC1:
            case BASIS_FORMAT.cTFETC2:
            case BASIS_FORMAT.cTFASTC_4x4:
                // no size restrictions on WebGL, while WebGPU requires multiples of 4 unless it
                // supports unaligned compressed textures
                return blockAligned || !deviceDetails.webgpu || deviceDetails.unalignedCompression;
            // dxt1, 5
            case BASIS_FORMAT.cTFBC1:
            case BASIS_FORMAT.cTFBC3:
                // width and height must be multiple of 4, unless WebGPU supports unaligned
                // compressed textures
                return blockAligned || deviceDetails.unalignedCompression;
        }
        return false;
    };

    // select the basis format for the target format, falling back to uncompressed rgba8888 when the
    // target does not support the image dimensions
    const selectBasisFormat = (format, hasAlpha, width, height, deviceDetails) => {
        const basisFormat = hasAlpha ? alphaMapping[format] : opaqueMapping[format];
        return dimensionsValid(width, height, basisFormat, deviceDetails) ? basisFormat : BASIS_FORMAT.cTFRGBA32;
    };

    const transcodeKTX2 = (url, data, options) => {
        if (!basis.KTX2File) {
            throw new Error('Basis transcoder module does not include support for KTX2.');
        }

        const funcStart = performanceNow();
        const basisFile = new basis.KTX2File(new Uint8Array(data));

        const width = basisFile.getWidth();
        const height = basisFile.getHeight();
        const levels = basisFile.getLevels();
        const hasAlpha = !!basisFile.getHasAlpha();
        const isUASTC = basisFile.isUASTC && basisFile.isUASTC();

        // a six-face file is a cubemap; faces are transcoded into per-mip arrays
        const cubemap = !!options.isCubemap;

        if (!width || !height || !levels) {
            basisFile.close();
            basisFile.delete();
            throw new Error(`Invalid image dimensions url=${url} width=${width} height=${height} levels=${levels}`);
        }

        // choose the target format
        const format = chooseTargetFormat(options.deviceDetails, hasAlpha, isUASTC);

        // select output format based on supported formats and the image dimensions
        const basisFormat = selectBasisFormat(format, hasAlpha, width, height, options.deviceDetails);

        if (!basisFile.startTranscoding()) {
            basisFile.close();
            basisFile.delete();
            throw new Error(`Failed to start transcoding url=${url}`);
        }

        // transcode a single face of a single mip level into a typed array
        const transcodeImage = (mip, face) => {
            const dstSize = basisFile.getImageTranscodedSizeInBytes(mip, 0, face, basisFormat);
            const dst = new Uint8Array(dstSize);

            if (!basisFile.transcodeImage(dst, mip, 0, face, basisFormat, 0, -1, -1)) {
                basisFile.close();
                basisFile.delete();
                throw new Error(`Failed to transcode image url=${url}`);
            }

            return dst;
        };

        const levelData = [];
        for (let mip = 0; mip < levels; ++mip) {
            if (cubemap) {
                // one entry per mip, each holding the six cubemap faces
                const faceData = [];
                for (let face = 0; face < 6; ++face) {
                    faceData.push(transcodeImage(mip, face));
                }
                levelData.push(faceData);
            } else {
                levelData.push(transcodeImage(mip, 0));
            }
        }

        basisFile.close();
        basisFile.delete();

        return {
            format: basisToEngineMapping(basisFormat),
            width: width,
            height: height,
            levels: levelData,
            cubemap: cubemap,
            transcodeTime: performanceNow() - funcStart,
            url: url
        };
    };

    // transcode the basis super-compressed data into one of the runtime gpu native formats
    const transcodeBasis = (url, data, options) => {
        const funcStart = performanceNow();
        const basisFile = new basis.BasisFile(new Uint8Array(data));

        const width = basisFile.getImageWidth(0, 0);
        const height = basisFile.getImageHeight(0, 0);
        const images = basisFile.getNumImages();
        const levels = basisFile.getNumLevels(0);
        const hasAlpha = !!basisFile.getHasAlpha();
        const isUASTC = basisFile.isUASTC && basisFile.isUASTC();

        if (!width || !height || !images || !levels) {
            basisFile.close();
            basisFile.delete();
            throw new Error(`Invalid image dimensions url=${url} width=${width} height=${height} images=${images} levels=${levels}`);
        }

        // choose the target format
        const format = chooseTargetFormat(options.deviceDetails, hasAlpha, isUASTC);

        // select output format based on supported formats and the image dimensions
        const basisFormat = selectBasisFormat(format, hasAlpha, width, height, options.deviceDetails);

        if (!basisFile.startTranscoding()) {
            basisFile.close();
            basisFile.delete();
            throw new Error(`Failed to start transcoding url=${url}`);
        }

        const levelData = [];
        for (let mip = 0; mip < levels; ++mip) {
            const dstSize = basisFile.getImageTranscodedSizeInBytes(0, mip, basisFormat);
            const dst = new Uint8Array(dstSize);

            if (!basisFile.transcodeImage(dst, 0, mip, basisFormat, 0, 0)) {
                if (mip === levels - 1 && dstSize === levelData[mip - 1].buffer.byteLength) {
                    // https://github.com/BinomialLLC/basis_universal/issues/358
                    // there is a regression on iOS/safari 17 where the last mipmap level
                    // fails to transcode. this is a workaround which copies the previous mip
                    // level data instead of failing.
                    dst.set(new Uint8Array(levelData[mip - 1].buffer));
                    console.warn(`Failed to transcode last mipmap level, using previous level instead url=${url}`);
                } else {
                    basisFile.close();
                    basisFile.delete();
                    throw new Error(`Failed to transcode image url=${url}`);
                }
            }

            levelData.push(dst);
        }

        basisFile.close();
        basisFile.delete();

        return {
            format: basisToEngineMapping(basisFormat),
            width: width,
            height: height,
            levels: levelData,
            cubemap: false,
            transcodeTime: performanceNow() - funcStart,
            url: url
        };
    };

    const transcode = (url, data, options) => {
        return options.isKTX2 ? transcodeKTX2(url, data, options) : transcodeBasis(url, data, options);
    };

    // download and transcode the file given the basis module and
    // file url. the job key is returned with the result to identify the job
    const workerTranscode = (key, url, data, options) => {
        try {
            const result = transcode(url, data, options);

            // replace typed arrays with their backing buffers for transfer. cubemap levels
            // are arrays of six faces, all other levels are a single image.
            const transfer = [];
            result.levels = result.levels.map((level) => {
                if (Array.isArray(level)) {
                    return level.map((face) => {
                        transfer.push(face.buffer);
                        return face.buffer;
                    });
                }
                transfer.push(level.buffer);
                return level.buffer;
            });

            self.postMessage({ key: key, url: url, data: result }, transfer);
        } catch (err) {
            self.postMessage({ key: key, url: url, err: err }, null);
        }
    };

    const workerInit = (config, callback) => {
        // initialize the wasm module
        const instantiateWasmFunc = (imports, successCallback) => {
            WebAssembly.instantiate(config.module, imports)
            .then((result) => {
                successCallback(result);
            })
            .catch((reason) => {
                console.error(`instantiate failed + ${reason}`);
            });
            return {};
        };

        // the fallback script has no compiled module, so it gets an empty config: its factory
        // parameter defaults only for undefined, and null would fail it
        self.BASIS(config.module ? { instantiateWasm: instantiateWasmFunc } : {})
        .then((instance) => {
            instance.initializeBasis();

            // set globals
            basis = instance;
            rgbPriority = config.rgbPriority;
            rgbaPriority = config.rgbaPriority;

            callback(null);
        });
    };

    // handle incoming worker requests
    const queue = [];
    self.onmessage = (message) => {
        const data = message.data;
        switch (data.type) {
            case 'init':
                workerInit(data.config, () => {
                    for (let i = 0; i < queue.length; ++i) {
                        workerTranscode(queue[i].key, queue[i].url, queue[i].data, queue[i].options);
                    }
                    queue.length = 0;
                });
                break;
            case 'transcode':
                if (basis) {
                    workerTranscode(data.key, data.url, data.data, data.options);
                } else {
                    queue.push(data);
                }
                break;
        }
    };
}

export {
    BasisWorker
};
