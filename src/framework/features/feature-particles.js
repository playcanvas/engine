import { Feature } from '../../scene/features/feature.js';
import { particleChunksGLSL } from '../../scene/shader-lib/glsl/collections/particle-chunks-glsl.js';
import { particleChunksWGSL } from '../../scene/shader-lib/wgsl/collections/particle-chunks-wgsl.js';
import { ParticleSystemComponentSystem } from '../components/particle-system/system.js';
import { FEATURE_PARTICLES } from './constants.js';

// The device independent part of particle systems, shared by the feature for each device, so that
// the component system is added once however many of them an application installs.
const particlesCore = /* #__PURE__ */ new Feature({
    // #if _DEBUG
    name: FEATURE_PARTICLES,
    // #endif
    componentSystems: [ParticleSystemComponentSystem]
});

/**
 * Particle systems on a WebGL device: {@link featureParticles} with the shader chunks of WebGL
 * only.
 *
 * @type {Feature}
 * @ignore
 */
export const featureParticlesWebgl = /* #__PURE__ */ new Feature({
    // #if _DEBUG
    name: 'particles-webgl',
    // #endif
    chunks: particleChunksGLSL,
    requires: [particlesCore]
});

/**
 * Particle systems on a WebGPU device: {@link featureParticles} with the shader chunks of WebGPU
 * only.
 *
 * @type {Feature}
 * @ignore
 */
export const featureParticlesWebgpu = /* #__PURE__ */ new Feature({
    // #if _DEBUG
    name: 'particles-webgpu',
    // #endif
    chunks: particleChunksWGSL,
    requires: [particlesCore]
});

/**
 * Particle systems with the {@link ParticleSystemComponent}: the
 * {@link ParticleSystemComponentSystem}, and the shader chunks of particles for both WebGL and
 * WebGPU devices. Add it to {@link AppOptions#features} to use particle system components.
 *
 * @type {Feature}
 * @category Graphics
 * @example
 * const options = new AppOptions();
 * options.features = [featureParticles];
 */
export const featureParticles = /* #__PURE__ */ new Feature({
    // #if _DEBUG
    name: 'particles-all',
    // #endif
    requires: [featureParticlesWebgl, featureParticlesWebgpu]
});
