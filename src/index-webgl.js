// The WebGL entry point, imported as 'playcanvas/webgl'. It exports everything the root entry point
// does, with the device-specific names below bound to WebGL, so that an application built from it
// does not bundle the WebGPU device, nor the WGSL shader chunks of these features.

// the explicit exports take precedence over the same names of the star export, as intended
/* eslint-disable import/export */
export * from './index.js';
export { createGraphicsDevice } from './platform/graphics/graphics-device-create-webgl.js';
export { featureParticlesWebgl as featureParticles } from './framework/features/feature-particles.js';
export { featureGsplatWebgl as featureGsplat } from './framework/features/feature-gsplat.js';
export { featureFontAssetsWebgl as featureFontAssets } from './framework/features/feature-font-assets.js';
export { featureAllWebgl as featureAll } from './framework/features/feature-all.js';
export { featureDirectionalShadowsWebgl as featureDirectionalShadows } from './scene/features/feature-directional-shadows.js';
export { featureDirectionalPcfWebgl as featureDirectionalPcf } from './scene/features/feature-directional-pcf.js';
export { featureDirectionalPcssWebgl as featureDirectionalPcss } from './scene/features/feature-directional-pcss.js';
export { featureLocalShadowsWebgl as featureLocalShadows } from './scene/features/feature-local-shadows.js';
export { featureAreaLightsWebgl as featureAreaLights } from './scene/features/feature-area-lights.js';
