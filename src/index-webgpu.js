// The WebGPU entry point, imported as 'playcanvas/webgpu'. It exports everything the root entry
// point does, with the device-specific names below bound to WebGPU, so that an application built
// from it does not bundle the WebGL device. The other features follow the platform package
// condition: with 'playcanvas-webgpu', the application bundles no GLSL shader chunks either. Its
// createGraphicsDevice has no WebGL fallback, so this entry point is for applications that require
// WebGPU.

// the explicit exports take precedence over the same names of the star export, as intended
/* eslint-disable import/export */
export * from './index.js';
export { createGraphicsDevice } from './platform/graphics/graphics-device-create-webgpu.js';
export { AppOptionsWebgpu as AppOptions } from './framework/app-options.js';
export { featureGsplatWebgpu as featureGsplat } from './framework/features/feature-gsplat.js';
export { featureAllWebgpu as featureAll } from './framework/features/feature-all.js';
