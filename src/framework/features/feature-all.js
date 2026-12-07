import { DebugHelper } from '../../core/debug.js';
import { Feature } from '../../scene/features/feature.js';
import { featureAnim } from './feature-anim.js';
import { featureBundles } from './feature-bundles.js';
import { featureFontAssetsWebgl, featureFontAssetsWebgpu } from './feature-font-assets.js';
import { featureGltfAssets } from './feature-gltf-assets.js';
import { featureGsplatWebgl, featureGsplatWebgpu } from './feature-gsplat.js';
import { featureI18n } from './feature-i18n.js';
import { featureParticlesWebgl, featureParticlesWebgpu } from './feature-particles.js';
import { featureTextureAssets } from './feature-texture-assets.js';
import { featureAreaLightsWebgl, featureAreaLightsWebgpu } from '../../scene/features/feature-area-lights.js';
import { featureDirectionalShadowsWebgl, featureDirectionalShadowsWebgpu } from '../../scene/features/feature-directional-shadows.js';
import { featureLocalShadowsWebgl, featureLocalShadowsWebgpu } from '../../scene/features/feature-local-shadows.js';

// The features that do not depend on the device, shared by the feature of each device, so that
// they are installed once when a host installs both.
const allCore = /* #__PURE__ */ new Feature({
    requires: [
        featureTextureAssets,
        featureGltfAssets,
        featureAnim,
        featureBundles,
        featureI18n
    ]
});
DebugHelper.setName(allCore, 'all-core');

/**
 * Every feature on a WebGL device: {@link featureAll} with the shader chunks of WebGL only.
 *
 * @type {Feature}
 * @ignore
 */
export const featureAllWebgl = /* #__PURE__ */ new Feature({
    requires: [
        allCore, featureFontAssetsWebgl, featureParticlesWebgl, featureGsplatWebgl,
        featureDirectionalShadowsWebgl, featureLocalShadowsWebgl, featureAreaLightsWebgl
    ]
});
DebugHelper.setName(featureAllWebgl, 'all-webgl');

/**
 * Every feature on a WebGPU device: {@link featureAll} with the shader chunks of WebGPU only.
 *
 * @type {Feature}
 * @ignore
 */
export const featureAllWebgpu = /* #__PURE__ */ new Feature({
    requires: [
        allCore, featureFontAssetsWebgpu, featureParticlesWebgpu, featureGsplatWebgpu,
        featureDirectionalShadowsWebgpu, featureLocalShadowsWebgpu, featureAreaLightsWebgpu
    ]
});
DebugHelper.setName(featureAllWebgpu, 'all-webgpu');

/**
 * Every feature: {@link featureTextureAssets}, {@link featureFontAssets},
 * {@link featureGltfAssets}, {@link featureAnim}, {@link featureGsplat}, {@link featureParticles},
 * {@link featureBundles}, {@link featureI18n}, {@link featureDirectionalShadows},
 * {@link featureLocalShadows} and {@link featureAreaLights}, with the shader chunks of both WebGL
 * and WebGPU devices. Add it to {@link AppOptions#features} to start with
 * everything, and list the individual features instead to bundle only what an application uses.
 * Component systems and the resource handlers not yet brought by a feature are still listed in
 * {@link AppOptions#componentSystems} and {@link AppOptions#resourceHandlers}.
 *
 * @type {Feature}
 * @category Framework
 * @example
 * const options = new AppOptions();
 * options.features = [featureAll];
 */
export const featureAll = /* #__PURE__ */ new Feature({
    requires: [featureAllWebgl, featureAllWebgpu]
});
DebugHelper.setName(featureAll, 'all');
