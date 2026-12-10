// The WebGL entry point, imported as 'playcanvas/webgl'. It exports everything the root entry point
// does, with the device-specific names below bound to WebGL, so that an application built from it
// does not bundle the WebGPU device, nor any WGSL shader chunks.

// the explicit exports take precedence over the same names of the star export, as intended
/* eslint-disable import/export */
export * from './index.js';
export { createGraphicsDevice } from './platform/graphics/graphics-device-create-webgl.js';
export { AppOptionsWebgl as AppOptions } from './framework/app-options.js';
export { featureParticlesWebgl as featureParticles } from './framework/features/feature-particles.js';
export { featureGsplatWebgl as featureGsplat } from './framework/features/feature-gsplat.js';
export { featureFontAssetsWebgl as featureFontAssets } from './framework/features/feature-font-assets.js';
export { featureAllWebgl as featureAll } from './framework/features/feature-all.js';
export { featureLightsWebgl as featureLights } from './framework/features/feature-lights.js';
export { featureLightmapperWebgl as featureLightmapper } from './framework/features/feature-lightmapper.js';
export { featureXrWebgl as featureXr } from './framework/features/feature-xr.js';
export { featureLightsBasicWebgl as featureLightsBasic } from './framework/features/feature-lights-basic.js';
export { featureClusteredLightsWebgl as featureClusteredLights } from './framework/features/feature-clustered-lights.js';
export { featureDirectionalShadowsWebgl as featureDirectionalShadows } from './framework/features/feature-directional-shadows.js';
export { featureDirectionalPcfWebgl as featureDirectionalPcf } from './framework/features/feature-directional-pcf.js';
export { featureDirectionalPcssWebgl as featureDirectionalPcss } from './framework/features/feature-directional-pcss.js';
export { featureDirectionalVsmWebgl as featureDirectionalVsm } from './framework/features/feature-directional-vsm.js';
export { featureLocalShadowsWebgl as featureLocalShadows } from './framework/features/feature-local-shadows.js';
export { featureAreaLightsWebgl as featureAreaLights } from './framework/features/feature-area-lights.js';
