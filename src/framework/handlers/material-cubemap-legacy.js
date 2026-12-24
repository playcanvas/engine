import { AssetReference } from '../asset/asset-reference.js';

/**
 * @import { Asset } from '../asset/asset.js'
 * @import { AssetRegistry } from '../asset/asset-registry.js'
 * @import { MaterialHandler } from './material.js'
 */

// The cubemap asset a material asset saved by engine V2 references, which featureLegacyMaterials
// installs. Only the feature imports this module, so applications without the feature do not bundle
// it.

const assign = (materialAsset, cubemapAsset) => {
    const material = materialAsset.resource;
    const [cubemap, envAtlas] = cubemapAsset.resources;

    // the primary cubemap texture
    material.cubeMap = cubemap;

    // set the prefiltered env atlas
    if (envAtlas) {
        material.envAtlas = envAtlas;
    }
};

const release = (materialAsset, cubemapAsset) => {
    const material = materialAsset.resource;
    if (!material) {
        return;
    }

    // release each texture the material still holds from this asset, as any of them may
    // have been replaced since the asset assigned them
    const [cubemap, envAtlas] = cubemapAsset.resources;
    let released = false;

    if (cubemap && material.cubeMap === cubemap) {
        material.cubeMap = null;
        released = true;
    }

    if (envAtlas && material.envAtlas === envAtlas) {
        material.envAtlas = null;
        released = true;
    }

    if (released) {
        material.update();
    }
};

/**
 * Binds the cubemap asset the data of a material asset references to the material, and assigns its
 * textures when it is loaded.
 *
 * @param {MaterialHandler} handler - The handler of the material asset.
 * @param {Asset} materialAsset - The material asset.
 * @param {AssetRegistry} assets - The asset registry.
 * @ignore
 */
const bindCubemap = (handler, materialAsset, assets) => {
    const { data, resource: material } = materialAsset;
    const pathMapping = data.mappingFormat === 'path';
    const name = 'cubeMap';

    let assetReference = material._assetReferences[name];

    // the cubemap asset the material referenced so far
    const previousAsset = assetReference?.asset ?? null;

    // data[name] contains an asset id for a cubemap
    if (data[name] || data[name] === 0) {
        if (!assetReference) {
            const onRemoveOrUnload = (parameterName, parent, cubemapAsset) => release(parent, cubemapAsset);
            assetReference = new AssetReference(name, materialAsset, assets, {
                load: (parameterName, parent, cubemapAsset) => {
                    assign(parent, cubemapAsset);
                    handler._parser.initialize(parent.resource, parent.data);
                },
                add: (parameterName, parent, cubemapAsset) => assets.load(cubemapAsset),
                remove: onRemoveOrUnload,
                unload: onRemoveOrUnload
            }, handler);

            material._assetReferences[name] = assetReference;
        }

        if (pathMapping) {
            assetReference.url = data[name];
        } else {
            assetReference.id = data[name];
        }

        // another cubemap asset is referenced now: release the textures the previous one
        // assigned, as the material no longer hears of it unloading and destroying them
        if (previousAsset && previousAsset !== assetReference.asset) {
            release(materialAsset, previousAsset);
        }

        if (assetReference.asset) {
            if (assetReference.asset.loaded) {
                assign(materialAsset, assetReference.asset);
            }

            assets.load(assetReference.asset);
        }
    } else if (assetReference) {
        // the cubemap has been removed: release the textures its asset assigned, such as
        // its env atlas, which the material would otherwise keep reflecting
        if (previousAsset) {
            release(materialAsset, previousAsset);
        }

        if (pathMapping) {
            assetReference.url = null;
        } else {
            assetReference.id = null;
        }
    }
};

export { bindCubemap };
