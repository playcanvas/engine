import { particleChunks } from '#chunks/particle';
import { Feature } from '../../scene/features/feature.js';
import { ParticleSystemComponentSystem } from '../components/particle-system/system.js';
import { FEATURE_PARTICLES } from './constants.js';

/**
 * Particle systems with the {@link ParticleSystemComponent}: the
 * {@link ParticleSystemComponentSystem} and the shader chunks of particles. Add it to
 * {@link AppOptions#features} to use particle system components.
 *
 * The shader chunks come from `#chunks/particle`, which the bundler resolves by package condition:
 * an application bundled with the `playcanvas-webgl` condition gets the GLSL chunks only, one
 * bundled with `playcanvas-webgpu` the WGSL chunks only, and one bundled with neither gets both,
 * so it runs on either device.
 *
 * @type {Feature}
 * @category Graphics
 * @example
 * const options = new AppOptions();
 * options.features = [featureParticles];
 */
export const featureParticles = /* #__PURE__ */ new Feature({
    // #if _DEBUG
    name: FEATURE_PARTICLES,
    // #endif
    chunks: particleChunks,
    componentSystems: [ParticleSystemComponentSystem]
});
