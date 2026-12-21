import { Feature } from '../../scene/features/feature.js';
import { featureAnim } from './feature-anim.js';
import { featureAreaLights } from './feature-area-lights.js';
import { featureBackground } from './feature-background.js';
import { featureBatching } from './feature-batching.js';
import { featureBundles } from './feature-bundles.js';
import { featureCubemapAssets } from './feature-cubemap-assets.js';
import { featureDefaultMaterial } from './feature-default-material.js';
import { featureFontAssets } from './feature-font-assets.js';
import { featureGpuProfiler } from './feature-gpu-profiler.js';
import { featureGltfAssets } from './feature-gltf-assets.js';
import { featureGsplat } from './feature-gsplat.js';
import { featureI18n } from './feature-i18n.js';
import { featureParticles } from './feature-particles.js';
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
import { featureLightmapper } from './feature-lightmapper.js';
import { featureLights } from './feature-lights.js';
import { featureModel } from './feature-model.js';
import { featureXr } from './feature-xr.js';

/**
 * Every feature: {@link featureDefaultMaterial}, {@link featureTextureAssets}, {@link featureFontAssets},
 * {@link featureGltfAssets}, {@link featureAnim}, {@link featureGsplat}, {@link featureParticles},
 * {@link featureBundles}, {@link featureI18n}, {@link featureLights}, {@link featureAreaLights},
 * {@link featureLightmapper}, {@link featureBatching}, {@link featureXr},
 * {@link featureGpuProfiler}, {@link featureUi},
 * {@link featurePhysicsAmmo}, {@link featureSound}, {@link featureScripts}, {@link featureModel},
 * {@link featureTextureAtlasAssets}, {@link featureSprites}, {@link featureRender},
 * {@link featureProjectAssets}, {@link featureCubemapAssets} and {@link featureBackground}, with the shader chunks and the
 * device code of the platform package condition, or of both WebGL and WebGPU devices without one. Add it to {@link AppOptions#features} to start with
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
    requires: [
        featureDefaultMaterial,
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
        featureCubemapAssets,
        featureFontAssets,
        featureGsplat,
        featureParticles,
        featureLights,
        featureAreaLights,
        featureLightmapper,
        featureXr,
        featureGpuProfiler,
        featureBackground
    ]
});
