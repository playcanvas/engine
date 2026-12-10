import { DebugHelper } from '../../core/debug.js';
import { Feature } from '../../scene/features/feature.js';
import { AmmoPhysicsWorld } from '../physics/ammo/ammo-physics-world.js';
import { FEATURE_PHYSICS_AMMO } from './constants.js';
import { featurePhysics } from './feature-physics.js';

/**
 * @import { AppBase } from '../app-base.js'
 */

/**
 * Physics simulated by Ammo.js: {@link featurePhysics}, which brings the
 * {@link CollisionComponent}, {@link RigidBodyComponent} and {@link JointComponent} with their
 * component systems, and the {@link AmmoPhysicsWorld} backend. The backend is created once the
 * application libraries have loaded, when the Ammo.js library is loaded and
 * {@link AppOptions#physicsWorld} sets no other backend. Load Ammo.js as a {@link WasmModule}. For
 * a different backend, list {@link featurePhysics} on its own instead.
 *
 * @type {Feature}
 * @category Physics
 * @example
 * const options = new AppOptions();
 * options.features = [featurePhysicsAmmo];
 */
export const featurePhysicsAmmo = /* #__PURE__ */ new Feature({
    // creates the Ammo backend once the libraries, which can include Ammo.js, have loaded
    install: (host) => {
        const app = /** @type {AppBase} */ (host);
        app.once('librariesloaded', () => {
            const rigidbody = app.systems.rigidbody;
            if (rigidbody && !rigidbody.physicsWorld && typeof Ammo !== 'undefined') {
                rigidbody.setPhysicsWorld(new AmmoPhysicsWorld());
            }
        });
    },
    requires: [featurePhysics]
});
DebugHelper.setName(featurePhysicsAmmo, FEATURE_PHYSICS_AMMO);
