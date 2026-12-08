import { Debug } from '../../../core/debug.js';
import { SYSTEMORDER_JOINT } from '../constants.js';
import { FEATURE_PHYSICS } from '../../features/constants.js';
import { hasFeature } from '../../../scene/features/constants.js';
import { ComponentSystem } from '../system.js';
import { JointComponent } from './component.js';

/**
 * @import { AppBase } from '../../app-base.js'
 * @import { Entity } from '../../entity.js'
 */

const _properties = [
    'type',
    'enableCollision', 'breakImpulse',
    'enableLimits', 'limits', 'motorSpeed', 'maxMotorForce',
    'swingLimitY', 'swingLimitZ', 'twistLimit',
    'linearMotionX', 'linearMotionY', 'linearMotionZ',
    'linearLimitsX', 'linearLimitsY', 'linearLimitsZ',
    'linearStiffness', 'linearDamping', 'linearEquilibrium',
    'angularMotionX', 'angularMotionY', 'angularMotionZ',
    'angularLimitsX', 'angularLimitsY', 'angularLimitsZ',
    'angularStiffness', 'angularDamping', 'angularEquilibrium',
    // entity references are assigned last so the constraint is created with full configuration
    'entityA', 'entityB'
];

/**
 * Manages the {@link JointComponent}s of an application. Reach it through `app.systems.joint`;
 * components are created with {@link Entity#addComponent}, never by calling the system directly.
 *
 * @category Physics
 * @alpha
 */
class JointComponentSystem extends ComponentSystem {
    /** @ignore */
    static order = SYSTEMORDER_JOINT;

    /**
     * Joints waiting for their rigid bodies to enter the simulation.
     *
     * @type {Set<JointComponent>}
     * @private
     */
    _pending = new Set();

    /**
     * Joints with an active constraint and a finite break impulse.
     *
     * @type {Set<JointComponent>}
     * @private
     */
    _breakable = new Set();

    /**
     * Create a new JointComponentSystem instance.
     *
     * @param {AppBase} app - The application.
     * @ignore
     */
    constructor(app) {
        super(app);

        this.id = 'joint';

        Debug.assert(hasFeature(app.graphicsDevice, FEATURE_PHYSICS), 'The joint component system is installed by featurePhysics or featurePhysicsAmmo. Add one to AppOptions#features instead of listing the system in AppOptions#componentSystems.');

        this.ComponentType = JointComponent;

        this.on('beforeremove', this.onBeforeRemove, this);

        // pending joints are created in the update phase, before the physicsUpdate phase steps the
        // physics, and broken joints are detected in physicsUpdate, right after the rigid body
        // system steps it, as its order comes before that of the joint system
        this.app.systems.on('update', this.onUpdate, this);
        this.app.systems.on('physicsUpdate', this.onPhysicsUpdate, this);
    }

    initializeComponentData(component, data, properties) {
        // apply the user-supplied properties through the public setters - all constraint
        // creation attempts are gated on _initialized, which is still false here
        for (let i = 0; i < _properties.length; i++) {
            const property = _properties[i];
            if (data[property] !== undefined) {
                component[property] = data[property];
            }
        }

        component._initialized = true;

        super.initializeComponentData(component, data);
    }

    cloneComponent(entity, clone) {
        const c = entity.joint;

        const data = {
            enabled: c.enabled
        };

        for (let i = 0; i < _properties.length; i++) {
            const property = _properties[i];
            data[property] = c[property];
        }

        return this.addComponent(clone, data);
    }

    /**
     * @param {Entity} entity - The entity the component is being removed from.
     * @param {JointComponent} component - The component being removed.
     * @private
     */
    onBeforeRemove(entity, component) {
        component.onBeforeRemove();
    }

    /**
     * @param {number} dt - The frame delta time in seconds.
     * @private
     */
    onUpdate(dt) {
        // retry joints waiting for their rigid bodies to enter the simulation - this runs before
        // the physics step, so newly-ready joints constrain it
        for (const component of this._pending) {
            component._tryCreateConstraint();
        }
    }

    /**
     * @param {number} dt - The frame delta time in seconds.
     * @private
     */
    onPhysicsUpdate(dt) {
        // detect joints broken by the physics step, which the rigid body system has just taken
        for (const component of this._breakable) {
            component._checkBroken();
        }
    }

    destroy() {
        super.destroy();

        this.app.systems.off('update', this.onUpdate, this);
        this.app.systems.off('physicsUpdate', this.onPhysicsUpdate, this);
    }
}

export { JointComponentSystem };
