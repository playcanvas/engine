import { DebugHelper } from '../../core/debug.js';
import { Feature } from '../../scene/features/feature.js';
import { CollisionComponentSystem } from '../components/collision/system.js';
import { JointComponentSystem } from '../components/joint/system.js';
import { RigidBodyComponentSystem } from '../components/rigid-body/system.js';
import { FEATURE_PHYSICS } from './constants.js';

/**
 * The physics shared by every physics feature: the collision, rigid body and joint component
 * systems, without a physics backend.
 *
 * @type {Feature}
 * @ignore
 */
export const physicsCore = /* #__PURE__ */ new Feature({
    componentSystems: [CollisionComponentSystem, RigidBodyComponentSystem, JointComponentSystem]
});
DebugHelper.setName(physicsCore, FEATURE_PHYSICS);
