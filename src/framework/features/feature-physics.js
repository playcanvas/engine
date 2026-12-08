import { DebugHelper } from '../../core/debug.js';
import { Feature } from '../../scene/features/feature.js';
import { physicsCore } from './feature-physics-core.js';

/**
 * Physics with a backend the application provides: the {@link CollisionComponent},
 * {@link RigidBodyComponent} and {@link JointComponent}, with their component systems, simulated
 * by the {@link PhysicsWorld} set in {@link AppOptions#physicsWorld}. It bundles no physics
 * backend. To simulate with Ammo.js, use {@link featurePhysicsAmmo} instead.
 *
 * @type {Feature}
 * @category Physics
 * @example
 * const options = new AppOptions();
 * options.features = [featurePhysics];
 * options.physicsWorld = new NullPhysicsWorld();
 */
export const featurePhysics = /* #__PURE__ */ new Feature({
    requires: [physicsCore]
});
DebugHelper.setName(featurePhysics, 'physics-custom');
