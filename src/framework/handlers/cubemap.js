import { Debug } from '../../core/debug.js';
import { path } from '../../core/path.js';
import {
    ADDRESS_CLAMP_TO_EDGE,
    TEXTURETYPE_DEFAULT, TEXTURETYPE_RGBM
} from '../../platform/graphics/constants.js';
import { Texture } from '../../platform/graphics/texture.js';
import { Asset } from '../asset/asset.js';
import { SkyboxFollower } from '../asset/skybox-follower.js';
import { ResourceHandler } from './handler.js';
import { hasFeature } from '../../scene/features/constants.js';
import { FEATURE_CUBEMAP_ASSETS } from '../features/constants.js';

/**
 * @import { AppBase } from '../app-base.js'
 */

// the texture type of the faces and prelit cubemaps, as the data of the cubemap asset specifies it,
// or null when it doesn't
const getAssetDataType = (assetData) => {
    if (assetData.hasOwnProperty('type')) {
        return assetData.type;
    }
    if (assetData.hasOwnProperty('rgbm')) {
        return assetData.rgbm ? TEXTURETYPE_RGBM : TEXTURETYPE_DEFAULT;
    }
    return null;
};

/**
 * Resource handler for the `cubemap` asset type. Assembles a cube map {@link Texture} from six
 * face texture assets, loads a prefiltered environment atlas, or both, and stores the results in
 * {@link Asset#resources}: the cube map first, followed by the environment atlas. Legacy
 * prefiltered cubemap data (a dds file) is converted to an environment atlas.
 *
 * @category Asset
 */
class CubemapHandler extends ResourceHandler {
    /**
     * Makes the sky of the scene from the cubemap asset its settings have.
     *
     * @type {SkyboxFollower}
     * @ignore
     */
    skyboxFollower;

    /**
     * Create a new CubemapHandler instance.
     *
     * @param {AppBase} app - The running {@link AppBase}.
     * @ignore
     */
    constructor(app) {
        super(app, 'cubemap');

        Debug.assert(hasFeature(app, FEATURE_CUBEMAP_ASSETS), 'The cubemap handler needs featureCubemapAssets, listed in AppOptions#features.');

        this._device = app.graphicsDevice;
        this._registry = app.assets;
        this._loader = app.loader;
        this.skyboxFollower = new SkyboxFollower(app);
    }

    load(url, callback, asset) {
        this.loadAssets(asset, callback);
    }

    open(url, data, asset) {
        // caller will set our return value to asset.resources[0]. We've already set resources[0],
        // but we must return it again here so it doesn't get overwritten.
        return asset ? asset.resource : null;
    }

    patch(asset, registry) {
        this.loadAssets(asset, (err, result) => {
            if (err) {
                // fire error event if patch failed
                registry.fire('error', asset);
                registry.fire(`error:${asset.id}`, err, asset);
                asset.fire('error', asset);
            }
            // nothing to do since asset:change would have been raised if
            // resources were changed.
        });
    }

    // get the list of dependent asset ids for the cubemap
    getAssetIds(cubemapAsset) {
        const result = [];

        // prefiltered cubemap is stored at index 0
        result[0] = cubemapAsset.file;

        // faces are stored at index 1..6
        if ((cubemapAsset.loadFaces || !cubemapAsset.file) && cubemapAsset.data && cubemapAsset.data.textures) {
            for (let i = 0; i < 6; ++i) {
                result[i + 1] = cubemapAsset.data.textures[i];
            }
        } else {
            result[1] = result[2] = result[3] = result[4] = result[5] = result[6] = null;
        }

        return result;
    }

    // test whether two assets ids are the same
    compareAssetIds(assetIdA, assetIdB) {
        if (assetIdA && assetIdB) {
            if (parseInt(assetIdA, 10) === assetIdA || typeof assetIdA === 'string') {
                return assetIdA === assetIdB;           // id or url
            }
            // else {
            return assetIdA.url === assetIdB.url;       // file/url structure with url and filename
        }
        // else {
        return (assetIdA !== null) === (assetIdB !== null);
    }

    // update the cubemap resources given a newly loaded set of assets with their corresponding ids
    update(cubemapAsset, assetIds, assets) {
        const assetData = cubemapAsset.data || {};
        const oldAssets = cubemapAsset._handlerState.assets;
        const oldResources = cubemapAsset._resources;
        let tex, mip, i;

        // faces, prefiltered env atlas
        const resources = [null, null];

        const type = getAssetDataType(assetData);

        // handle the prelit data
        if (!cubemapAsset.loaded || assets[0] !== oldAssets[0]) {
            // prelit asset changed
            if (assets[0]) {
                tex = assets[0].resource;
                if (tex.cubemap) {
                    // legacy prefiltered cubemap data, which only a dds file holds, converted to an
                    // env atlas by the dds parser, assuming it has the same encoding as the faces
                    // asset. The parser is found by its method, as importing it would bundle it,
                    // with the conversion, in applications without the dds feature
                    const parsers = this._app.loader.getHandler('texture').parsers;
                    const ddsParser = parsers.find(parser => parser.convertPrefilteredCubemap);
                    if (ddsParser) {
                        resources[1] = ddsParser.convertPrefilteredCubemap(this._device, tex, type || tex.type, `${cubemapAsset.name}_envAtlas`);
                    } else {
                        Debug.error(`Cubemap asset [${cubemapAsset.name}] has prefiltered cubemap data which is not a dds file, and is not supported.`);
                    }
                } else {
                    // prefiltered data is an env atlas
                    resources[1] = tex;
                }
            }
        } else {
            // prelit asset didn't change so keep the existing env atlas
            resources[1] = oldResources[1] || null;
        }

        const faceAssets = assets.slice(1);
        if (!cubemapAsset.loaded || !this.cmpArrays(faceAssets, oldAssets.slice(1))) {
            // face assets have changed
            if (faceAssets.indexOf(null) === -1) {
                // extract cubemap level data from face textures
                const faceTextures = faceAssets.map((asset) => {
                    return asset.resource;
                });

                // the cubemap is built from the CPU copy of the face textures
                Debug.call(() => {
                    faceAssets.forEach((asset) => {
                        if (!asset.resource.getSource()) {
                            Debug.errorOnce(`Cubemap asset '${cubemapAsset.name}' is built from the CPU copy of its face textures, which face texture asset '${asset.name}' does not keep. Keep Texture#keepCpuCopy enabled on the face textures.`);
                        }
                    });
                });
                const faceLevels = [];
                for (mip = 0; mip < faceTextures[0].cpuLevelCount; ++mip) {
                    faceLevels.push(faceTextures.map((faceTexture) => {  // eslint-disable-line no-loop-func
                        return faceTexture.getSource({ mipLevel: mip });
                    }));
                }

                const faces = new Texture(this._device, {
                    name: `${cubemapAsset.name}_faces`,
                    cubemap: true,
                    type: type || faceTextures[0].type,
                    width: faceTextures[0].width,
                    height: faceTextures[0].height,
                    format: faceTextures[0].format,
                    mipmaps: assetData.mipmaps ?? true,
                    levels: faceLevels,
                    minFilter: assetData.hasOwnProperty('minFilter') ? assetData.minFilter : faceTextures[0].minFilter,
                    magFilter: assetData.hasOwnProperty('magFilter') ? assetData.magFilter : faceTextures[0].magFilter,
                    anisotropy: assetData.hasOwnProperty('anisotropy') ? assetData.anisotropy : 1,
                    addressU: ADDRESS_CLAMP_TO_EDGE,
                    addressV: ADDRESS_CLAMP_TO_EDGE
                });

                resources[0] = faces;
            }
        } else {
            // no faces changed so keep existing faces cubemap
            resources[0] = oldResources[0] || null;
        }

        // check if any resource changed
        if (!this.cmpArrays(resources, oldResources)) {
            // set the new resources, change events will fire
            cubemapAsset.resources = resources;
            cubemapAsset._handlerState.assetIds = assetIds;
            cubemapAsset._handlerState.assets = assets;

            // destroy the old cubemap resources that are not longer needed
            for (i = 0; i < oldResources.length; ++i) {
                if (oldResources[i] !== null && resources.indexOf(oldResources[i]) === -1) {
                    oldResources[i].destroy();
                }
            }
        }

        // destroy old assets which have been replaced
        for (i = 0; i < oldAssets.length; ++i) {
            if (oldAssets[i] !== null && assets.indexOf(oldAssets[i]) === -1) {
                oldAssets[i].unload();
            }
        }
    }

    cmpArrays(arr1, arr2) {
        if (arr1.length !== arr2.length) {
            return false;
        }
        for (let i = 0; i < arr1.length; ++i) {
            if (arr1[i] !== arr2[i]) {
                return false;
            }
        }
        return true;
    }

    // convert string id to int
    resolveId(value) {
        const valueInt = parseInt(value, 10);
        return ((valueInt === value) || (valueInt.toString() === value)) ? valueInt : value;
    }

    loadAssets(cubemapAsset, callback) {
        // initialize asset structures for tracking load requests
        if (!cubemapAsset.hasOwnProperty('_handlerState')) {
            cubemapAsset._handlerState = {
                // the list of requested asset ids in order of [prelit cubemap, 6 faces]
                assetIds: [null, null, null, null, null, null, null],
                // the dependent (loaded, active) texture assets
                assets: [null, null, null, null, null, null, null]
            };
        }

        const self = this;
        const assetIds = self.getAssetIds(cubemapAsset);
        const assets = [null, null, null, null, null, null, null];
        const loadedAssetIds = cubemapAsset._handlerState.assetIds;
        const loadedAssets = cubemapAsset._handlerState.assets;
        const registry = self._registry;

        // one of the dependent assets has finished loading
        let awaiting = 7;
        const onLoad = function (index, asset) {
            assets[index] = asset;
            awaiting--;

            if (awaiting === 0) {
                // all dependent assets are finished loading, set them as the active resources
                self.update(cubemapAsset, assetIds, assets);
                callback(null, cubemapAsset.resources);
            }
        };

        // handle an asset load failure
        const onError = function (index, err, asset) {
            callback(err);
        };

        // process the texture asset
        const processTexAsset = function (index, texAsset) {
            // the cubemap can share the resource of a dependent texture asset (the env atlas), in
            // which case unloading the cubemap destroys that resource while the dependent asset
            // stays marked as loaded - unload it to force a reload of valid data
            if (texAsset.loaded && texAsset.resource && !texAsset.resource.device) {
                texAsset.unload();
            }

            if (texAsset.loaded) {
                // asset already exists
                onLoad(index, texAsset);
            } else {
                // asset is not loaded, register for load and error events
                registry.once(`load:${texAsset.id}`, onLoad.bind(self, index));
                registry.once(`error:${texAsset.id}`, onError.bind(self, index));
                if (!texAsset.loading) {
                    // kick off load if it's not already
                    registry.load(texAsset);
                }
            }
        };

        let texAsset;
        for (let i = 0; i < 7; ++i) {
            const assetId = this.resolveId(assetIds[i]);

            if (!assetId) {
                // no asset
                onLoad(i, null);
            } else if (self.compareAssetIds(assetId, loadedAssetIds[i])) {
                // asset id hasn't changed from what is currently set
                processTexAsset(i, loadedAssets[i]);
            } else if (parseInt(assetId, 10) === assetId) {
                // assetId is an asset id
                texAsset = registry.get(assetId);
                if (texAsset) {
                    processTexAsset(i, texAsset);
                } else {
                    // if we are unable to find the dependent asset, then we introduce here an
                    // asynchronous step. this gives the caller (for example the scene loader)
                    // a chance to add the dependent scene texture to registry before we attempt
                    // to get the asset again.
                    setTimeout(((index, assetId_) => {
                        const texAsset = registry.get(assetId_);
                        if (texAsset) {
                            processTexAsset(index, texAsset);
                        } else {
                            onError(index, `failed to find dependent cubemap asset=${assetId_}`);
                        }
                    }).bind(null, i, assetId));
                }
            } else {
                // assetId is a url or file object and we're responsible for creating it
                const file = (typeof assetId === 'string') ? {
                    url: assetId,
                    filename: assetId
                } : assetId;

                let data = null;
                if (i === 0) {
                    // if the referenced prefiltered texture is not a dds file, then we're loading an
                    // envAtlas. In this case we must specify the correct texture state.
                    if (path.getExtension(file.url).toLowerCase() !== '.dds') {
                        data = {
                            type: 'rgbp',
                            addressu: 'clamp',
                            addressv: 'clamp',
                            mipmaps: false
                        };
                    }
                } else {
                    // a face is a color image, which is sRGB unless the cubemap specifies an
                    // encoding for it (such as rgbm), as encoded data is decoded from linear values
                    const type = getAssetDataType(cubemapAsset.data || {});
                    data = { srgb: !type || type === TEXTURETYPE_DEFAULT };
                }

                texAsset = new Asset(`${cubemapAsset.name}_part_${i}`, 'texture', file, data);
                registry.add(texAsset);
                processTexAsset(i, texAsset);
            }
        }
    }
}

export { CubemapHandler };
