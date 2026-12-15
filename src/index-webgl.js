// The WebGL entry point, imported as 'playcanvas/webgl'. It exports everything the root entry point
// does, with the device-specific names below bound to WebGL, so that an application built from it
// does not bundle the WebGPU device. The other features follow the platform package condition:
// with 'playcanvas-webgl', the application bundles no WGSL shader chunks either.

// the explicit exports take precedence over the same names of the star export, as intended
/* eslint-disable import/export */
export * from './index.js';
export { createGraphicsDevice } from './platform/graphics/graphics-device-create-webgl.js';
export { AppOptionsWebgl as AppOptions } from './framework/app-options.js';
export { featureGsplatWebgl as featureGsplat } from './framework/features/feature-gsplat.js';
export { featureAllWebgl as featureAll } from './framework/features/feature-all.js';
