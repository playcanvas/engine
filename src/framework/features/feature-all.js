import { Feature } from '../../scene/features/feature.js';
import { featureAnim } from './feature-anim.js';
import { featureAreaLightsWebgl, featureAreaLightsWebgpu } from './feature-area-lights.js';
import { featureBatching } from './feature-batching.js';
import { featureBundles } from './feature-bundles.js';
import { featureCubemapAssets } from './feature-cubemap-assets.js';
import { featureFontAssetsWebgl, featureFontAssetsWebgpu } from './feature-font-assets.js';
import { featureGltfAssets } from './feature-gltf-assets.js';
import { featureGsplatWebgl, featureGsplatWebgpu } from './feature-gsplat.js';
import { featureI18n } from './feature-i18n.js';
import { featureParticlesWebgl, featureParticlesWebgpu } from './feature-particles.js';
import { featureProjectAssets } from './feature-project-assets.js';
import { featureRender } from './feature-render.js';
import { featureScripts } from './feature-scripts.js';
import { featureSprites } from './feature-sprites.js';
import { featurePhysicsAmmo } from './feature-physics-ammo.js';
import { featureSound } from './feature-sound.js';
import { featureTextureAssets } from './feature-texture-assets.js';
import { featureTextureAtlasAssets } from './feature-texture-atlas-assets.js';
import { featureUi } from './feature-ui.js';
import { featureZone } from './feature-zone.js';
import { featureLightmapperWebgl, featureLightmapperWebgpu } from './feature-lightmapper.js';
import { featureLightsWebgl, featureLightsWebgpu } from './feature-lights.js';
import { featureModel } from './feature-model.js';
import { featureXrWebgl, featureXrWebgpu } from './feature-xr.js';

// The features that do not depend on the device, shared by the feature of each device, so that
// they are installed once when a host installs both.
const allCore = /* #__PURE__ */ new Feature({
    // #if _DEBUG
    name: 'all-core',
    // #endif
    requires: [
        featureTextureAssets,
        featureGltfAssets,
        featureAnim,
        featureBundles,
        featureI18n,
        featureBatching,
        featureUi,
        featurePhysicsAmmo,
        featureSound,
        featureScripts,
        featureModel,
        featureTextureAtlasAssets,
        featureSprites,
        featureRender,
        featureZone,
        featureProjectAssets,
        featureCubemapAssets
    ]
});

/**
 * Every feature on a WebGL device: {@link featureAll} with the shader chunks of WebGL only.
 *
 * @type {Feature}
 * @ignore
 */
export const featureAllWebgl = /* #__PURE__ */ new Feature({
    // #if _DEBUG
    name: 'all-webgl',
    // #endif
    requires: [
        allCore, featureFontAssetsWebgl, featureParticlesWebgl, featureGsplatWebgl,
        featureLightsWebgl, featureAreaLightsWebgl, featureLightmapperWebgl, featureXrWebgl
    ]
});

/**
 * Every feature on a WebGPU device: {@link featureAll} with the shader chunks of WebGPU only.
 *
 * @type {Feature}
 * @ignore
 */
export const featureAllWebgpu = /* #__PURE__ */ new Feature({
    // #if _DEBUG
    name: 'all-webgpu',
    // #endif
    requires: [
        allCore, featureFontAssetsWebgpu, featureParticlesWebgpu, featureGsplatWebgpu,
        featureLightsWebgpu, featureAreaLightsWebgpu, featureLightmapperWebgpu, featureXrWebgpu
    ]
});

/**
 * Every feature: {@link featureTextureAssets}, {@link featureFontAssets},
 * {@link featureGltfAssets}, {@link featureAnim}, {@link featureGsplat}, {@link featureParticles},
 * {@link featureBundles}, {@link featureI18n}, {@link featureLights}, {@link featureAreaLights},
 * {@link featureLightmapper}, {@link featureBatching}, {@link featureXr}, {@link featureUi},
 * {@link featurePhysicsAmmo}, {@link featureSound}, {@link featureScripts}, {@link featureModel},
 * {@link featureTextureAtlasAssets}, {@link featureSprites}, {@link featureRender},
 * {@link featureProjectAssets} and {@link featureCubemapAssets}, with the shader chunks and the
 * device code of both WebGL and WebGPU devices. Add it to {@link AppOptions#features} to start with
 * everything, and list the individual features instead to bundle only what an application uses.
 * It does not include the deprecated APIs, which {@link featureLegacy} brings.
 *
 * @type {Feature}
 * @category Framework
 * @example
 * const options = new AppOptions();
 * options.features = [featureAll];
 */
export const featureAll = /* #__PURE__ */ new Feature({
    // #if _DEBUG
    name: 'all',
    // #endif
    requires: [featureAllWebgl, featureAllWebgpu]
});
