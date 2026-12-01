// Consumer-side type tests for the 'playcanvas/webgl' and 'playcanvas/webgpu' entry points,
// imported by their package names, so that they also check the types conditions of the package
// exports. Both export the names and types of the root entry point.
import {
    AppOptions as WebglAppOptions, DEVICETYPE_WEBGL2, createGraphicsDevice as createWebglDevice,
    featureGsplat as featureGsplatWebgl, featureParticles as featureParticlesWebgl
} from 'playcanvas/webgl';
import {
    DEVICETYPE_WEBGPU, Entity, createGraphicsDevice as createWebgpuDevice,
    featureParticles as featureParticlesWebgpu
} from 'playcanvas/webgpu';
import type { GraphicsDevice } from 'playcanvas/webgpu';

declare const canvas: HTMLCanvasElement;

const webglDevice: Promise<GraphicsDevice> = createWebglDevice(canvas, { deviceTypes: [DEVICETYPE_WEBGL2] });
const webgpuDevice: Promise<GraphicsDevice> = createWebgpuDevice(canvas, { deviceTypes: [DEVICETYPE_WEBGPU], antialias: false });

const options = new WebglAppOptions();
options.features = [featureParticlesWebgl, featureGsplatWebgl];

// classes are shared between the entry points
const entity: Entity = new Entity();
options.features.push(featureParticlesWebgpu);

export { webglDevice, webgpuDevice, entity };
