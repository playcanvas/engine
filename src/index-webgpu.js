// The WebGPU entry point, imported as 'playcanvas/webgpu'. It exports everything the root entry
// point does, with the device-specific names below bound to WebGPU, so that an application built
// from it does not bundle the WebGL device, nor any GLSL shader chunks. Its
// createGraphicsDevice has no WebGL fallback, so this entry point is for applications that require
// WebGPU.

// the explicit exports take precedence over the same names of the star export, as intended
/* eslint-disable import/export */
export * from './index.js';
export { createGraphicsDevice } from './platform/graphics/graphics-device-create-webgpu.js';
export { AppOptionsWebgpu as AppOptions } from './framework/app-options.js';
export { featureParticlesWebgpu as featureParticles } from './framework/features/feature-particles.js';
export { featureGsplatWebgpu as featureGsplat } from './framework/features/feature-gsplat.js';
export { featureFontAssetsWebgpu as featureFontAssets } from './framework/features/feature-font-assets.js';
export { featureAllWebgpu as featureAll } from './framework/features/feature-all.js';
export { featureLightsWebgpu as featureLights } from './framework/features/feature-lights.js';
export { featureLightmapperWebgpu as featureLightmapper } from './framework/features/feature-lightmapper.js';
export { featureXrWebgpu as featureXr } from './framework/features/feature-xr.js';
export { featureLightsBasicWebgpu as featureLightsBasic } from './framework/features/feature-lights-basic.js';
export { featureClusteredLightsWebgpu as featureClusteredLights } from './framework/features/feature-clustered-lights.js';
export { featureDirectionalShadowsWebgpu as featureDirectionalShadows } from './framework/features/feature-directional-shadows.js';
export { featureDirectionalPcfWebgpu as featureDirectionalPcf } from './framework/features/feature-directional-pcf.js';
export { featureDirectionalPcssWebgpu as featureDirectionalPcss } from './framework/features/feature-directional-pcss.js';
export { featureDirectionalVsmWebgpu as featureDirectionalVsm } from './framework/features/feature-directional-vsm.js';
export { featureLocalShadowsWebgpu as featureLocalShadows } from './framework/features/feature-local-shadows.js';
export { featureAreaLightsWebgpu as featureAreaLights } from './framework/features/feature-area-lights.js';
