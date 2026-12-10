import { Debug } from '../../../core/debug.js';
import { Quat } from '../../../core/math/quat.js';
import { Vec3 } from '../../../core/math/vec3.js';
import { Component } from '../component.js';
import {
    BODYTYPE_STATIC,
    BODYGROUP_DYNAMIC, BODYGROUP_KINEMATIC, BODYGROUP_STATIC,
    BODYMASK_ALL, BODYMASK_NOT_STATIC,
    BODYTYPE_DYNAMIC, BODYTYPE_KINEMATIC
} from './constants.js';

/**
 * @import { PhysicsBody } from '../../physics/physics-body.js'
 */

// Shared math variables to avoid excessive allocation
const _quat1 = new Quat();
const _quat2 = new Quat();
const _quat3 = new Quat();
const _vec3 = new Vec3();
const _position = new Vec3();
const _rotation = new Quat();
const _vecA = new Vec3();
const _vecB = new Vec3();

/**
 * The RigidBodyComponent, when combined with a {@link CollisionComponent}, allows your entities
 * to be simulated using realistic physics. A RigidBodyComponent will fall under gravity and
 * collide with other rigid bodies. Using scripts, you can apply forces and impulses to rigid
 * bodies.
 *
 * You should never need to use the RigidBodyComponent constructor directly. To add a
 * RigidBodyComponent to an {@link Entity}, use {@link Entity#addComponent}:
 *
 * ```javascript
 * // Create a static 1x1x1 box-shaped rigid body
 * const entity = new Entity();
 * entity.addComponent('collision'); // Without options, this defaults to a 1x1x1 box shape
 * entity.addComponent('rigidbody'); // Without options, this defaults to a 'static' body
 * ```
 *
 * To create a dynamic sphere with mass of 10, do:
 *
 * ```javascript
 * const entity = new Entity();
 * entity.addComponent('collision', {
 *     type: 'sphere'
 * });
 * entity.addComponent('rigidbody', {
 *     type: 'dynamic',
 *     mass: 10
 * });
 * ```
 *
 * Once the RigidBodyComponent is added to the entity, you can access it via the
 * {@link Entity#rigidbody} property:
 *
 * ```javascript
 * entity.rigidbody.mass = 10;
 * console.log(entity.rigidbody.mass);
 * ```
 *
 * For player movement, `playcanvas/scripts/esm/first-person-controller.mjs` and
 * `playcanvas/scripts/esm/third-person-controller.mjs` ship complete rigidbody character
 * controllers with capsule collision, damped ground and air movement, sprinting, jumping and
 * camera control. Attach one instead of driving the body by hand.
 *
 * Needs {@link featurePhysicsAmmo}, or {@link featurePhysics} with a physics backend of the
 * application, listed in {@link AppOptions#features}.
 *
 * Relevant Engine API examples:
 *
 * - [Falling shapes](https://playcanvas.github.io/#/physics/falling-shapes)
 * - [Vehicle physics](https://playcanvas.github.io/#/physics/vehicle)
 *
 * @hideconstructor
 * @category Physics
 */
class RigidBodyComponent extends Component {
    /**
     * Fired when a contact occurs between two rigid bodies. The handler is passed a
     * {@link ContactResult} object containing details of the contact between the two rigid bodies.
     *
     * @event
     * @example
     * entity.rigidbody.on('contact', (result) => {
     *    console.log(`Contact between ${entity.name} and ${result.other.name}`);
     * });
     */
    static EVENT_CONTACT = 'contact';

    /**
     * Fired when two rigid bodies start touching. The handler is passed a {@link ContactResult}
     * object containing details of the contact between the two rigid bodies.
     *
     * @event
     * @example
     * entity.rigidbody.on('collisionstart', (result) => {
     *     console.log(`Collision started between ${entity.name} and ${result.other.name}`);
     * });
     */
    static EVENT_COLLISIONSTART = 'collisionstart';

    /**
     * Fired when two rigid bodies stop touching. The handler is passed an {@link Entity} that
     * represents the other rigid body involved in the collision.
     *
     * @event
     * @example
     * entity.rigidbody.on('collisionend', (other) => {
     *     console.log(`${entity.name} stopped touching ${other.name}`);
     * });
     */
    static EVENT_COLLISIONEND = 'collisionend';

    /**
     * Fired when a rigid body enters a trigger volume. The handler is passed an {@link Entity}
     * representing the trigger volume that this rigid body entered.
     *
     * @event
     * @example
     * entity.rigidbody.on('triggerenter', (trigger) => {
     *     console.log(`Entity ${entity.name} entered trigger volume ${trigger.name}`);
     * });
     */
    static EVENT_TRIGGERENTER = 'triggerenter';

    /**
     * Fired when a rigid body exits a trigger volume. The handler is passed an {@link Entity}
     * representing the trigger volume that this rigid body exited.
     *
     * @event
     * @example
     * entity.rigidbody.on('triggerleave', (trigger) => {
     *     console.log(`Entity ${entity.name} exited trigger volume ${trigger.name}`);
     * });
     */
    static EVENT_TRIGGERLEAVE = 'triggerleave';

    /** @private */
    _angularDamping = 0;

    /** @private */
    _angularFactor = new Vec3(1, 1, 1);

    /** @private */
    _angularVelocity = new Vec3();

    /**
     * The physics backend body, when created.
     *
     * @type {PhysicsBody|null}
     * @private
     */
    _body = null;

    /** @private */
    _friction = 0.5;

    /** @private */
    _gravityScale = 1;

    /** @private */
    _group = BODYGROUP_STATIC;

    /** @private */
    _linearDamping = 0;

    /** @private */
    _linearFactor = new Vec3(1, 1, 1);

    /** @private */
    _linearVelocity = new Vec3();

    /** @private */
    _mask = BODYMASK_NOT_STATIC;

    /** @private */
    _mass = 1;

    /** @private */
    _restitution = 0;

    /** @private */
    _rollingFriction = 0;

    /** @private */
    _simulationEnabled = false;

    /**
     * @type {typeof BODYTYPE_DYNAMIC|typeof BODYTYPE_KINEMATIC|typeof BODYTYPE_STATIC}
     * @private
     */
    _type = BODYTYPE_STATIC;

    /**
     * Sets the rate at which a body loses angular velocity over time.
     *
     * @type {number}
     */
    set angularDamping(damping) {
        if (this._angularDamping !== damping) {
            this._angularDamping = damping;

            if (this._body) {
                this._body.setDamping(this._linearDamping, damping);
            }
        }
    }

    /**
     * Gets the rate at which a body loses angular velocity over time.
     *
     * @type {number}
     */
    get angularDamping() {
        return this._angularDamping;
    }

    /**
     * Sets the scaling factor for angular movement of the body in each axis. Only valid for rigid
     * bodies of type {@link BODYTYPE_DYNAMIC}. Defaults to 1 in all axes (body can freely rotate).
     *
     * @type {Vec3}
     */
    set angularFactor(factor) {
        if (!this._angularFactor.equals(factor)) {
            this._angularFactor.copy(factor);

            if (this._body && this._type === BODYTYPE_DYNAMIC) {
                this._body.setAngularFactor(factor);
            }
        }
    }

    /**
     * Gets the scaling factor for angular movement of the body in each axis. Use the setter to
     * update the physics body.
     *
     * @type {Readonly<Vec3>}
     */
    get angularFactor() {
        return this._angularFactor;
    }

    /**
     * Sets the rotational speed of the body around each world axis. Only valid for rigid bodies
     * of type {@link BODYTYPE_DYNAMIC}.
     *
     * @type {Vec3}
     */
    set angularVelocity(velocity) {
        if (this._body && this._type === BODYTYPE_DYNAMIC) {
            this._body.activate();
            this._body.setAngularVelocity(velocity);

            this._angularVelocity.copy(velocity);
        }
    }

    /**
     * Gets the rotational speed of the body around each world axis. Use the setter to update the
     * physics body.
     *
     * @type {Readonly<Vec3>}
     */
    get angularVelocity() {
        if (this._body && this._type === BODYTYPE_DYNAMIC) {
            this._body.getAngularVelocity(this._angularVelocity);
        }
        return this._angularVelocity;
    }

    /**
     * @type {*}
     * @ignore
     */
    set body(body) {
        if (this._body !== body) {
            this._body = body;

            if (body && this._simulationEnabled) {
                body.activate();
            }
        }
    }

    /**
     * The physics backend's native body - a btRigidBody with the Ammo backend - or null if the
     * body has not been created or the backend has no native bodies. An unsupported escape hatch
     * for native functionality the component does not expose: code that uses it only works with
     * that physics backend. The setter takes the backend {@link PhysicsBody} and is internal.
     *
     * @type {*}
     * @ignore
     */
    get body() {
        return this._body ? this._body.nativeBody : null;
    }

    /**
     * Sets the friction value used when contacts occur between two bodies. A higher value indicates
     * more friction. Should be set in the range 0 to 1. Defaults to 0.5.
     *
     * @type {number}
     */
    set friction(friction) {
        if (this._friction !== friction) {
            this._friction = friction;

            if (this._body) {
                this._body.setFriction(friction);
            }
        }
    }

    /**
     * Gets the friction value used when contacts occur between two bodies.
     *
     * @type {number}
     */
    get friction() {
        return this._friction;
    }

    /**
     * Sets the scale applied to the world gravity ({@link RigidBodyComponentSystem#gravity}) for
     * this body. Only valid for rigid bodies of type {@link BODYTYPE_DYNAMIC}. Defaults to 1, so
     * the body falls under the world gravity. Set to 0 to make the body ignore gravity, or to a
     * negative value to make it rise. To give a body its own gravity direction, set this to 0 and
     * apply the force yourself each frame with {@link applyForce}.
     *
     * @type {number}
     * @example
     * // A balloon that drifts slowly upwards
     * entity.rigidbody.gravityScale = -0.2;
     * @example
     * // A body that orbits a planet at the origin under its own gravity
     * entity.rigidbody.gravityScale = 0;
     * const force = new Vec3();
     * app.on('update', () => {
     *     force.copy(entity.getPosition()).normalize().mulScalar(-entity.rigidbody.mass * 9.81);
     *     entity.rigidbody.applyForce(force);
     * });
     */
    set gravityScale(scale) {
        if (this._gravityScale !== scale) {
            this._gravityScale = scale;

            if (this._body && this._type === BODYTYPE_DYNAMIC) {
                this._body.setGravityScale(scale);
            }
        }
    }

    /**
     * Gets the scale applied to the world gravity for this body.
     *
     * @type {number}
     */
    get gravityScale() {
        return this._gravityScale;
    }

    /**
     * Sets the collision group this body belongs to. Combine the group and the mask to prevent bodies
     * colliding with each other. The default depends on the body {@link RigidBodyComponent#type}:
     * 1 for dynamic bodies, 2 for static bodies and 4 for kinematic bodies. Setting the type
     * resets the group to the default for the new type, so set the group after the type.
     *
     * @type {number}
     */
    set group(group) {
        if (this._group !== group) {
            this._group = group;

            // re-enabling simulation adds rigidbody back into world with new masks
            if (this.enabled && this.entity.enabled) {
                this.disableSimulation();
                this.enableSimulation();
            }
        }
    }

    /**
     * Gets the collision group this body belongs to.
     *
     * @type {number}
     */
    get group() {
        return this._group;
    }

    /**
     * Sets the rate at which a body loses linear velocity over time. Defaults to 0.
     *
     * @type {number}
     */
    set linearDamping(damping) {
        if (this._linearDamping !== damping) {
            this._linearDamping = damping;

            if (this._body) {
                this._body.setDamping(damping, this._angularDamping);
            }
        }
    }

    /**
     * Gets the rate at which a body loses linear velocity over time.
     *
     * @type {number}
     */
    get linearDamping() {
        return this._linearDamping;
    }

    /**
     * Sets the scaling factor for linear movement of the body in each axis. Only valid for rigid
     * bodies of type {@link BODYTYPE_DYNAMIC}. Defaults to 1 in all axes (body can freely move).
     *
     * @type {Vec3}
     */
    set linearFactor(factor) {
        if (!this._linearFactor.equals(factor)) {
            this._linearFactor.copy(factor);

            if (this._body && this._type === BODYTYPE_DYNAMIC) {
                this._body.setLinearFactor(factor);
            }
        }
    }

    /**
     * Gets the scaling factor for linear movement of the body in each axis. Use the setter to
     * update the physics body.
     *
     * @type {Readonly<Vec3>}
     */
    get linearFactor() {
        return this._linearFactor;
    }

    /**
     * Sets the speed of the body in a given direction. Only valid for rigid bodies of type
     * {@link BODYTYPE_DYNAMIC}.
     *
     * @type {Vec3}
     */
    set linearVelocity(velocity) {
        if (this._body && this._type === BODYTYPE_DYNAMIC) {
            this._body.activate();
            this._body.setLinearVelocity(velocity);

            this._linearVelocity.copy(velocity);
        }
    }

    /**
     * Gets the speed of the body in a given direction. Use the setter to update the physics body.
     *
     * @type {Readonly<Vec3>}
     */
    get linearVelocity() {
        if (this._body && this._type === BODYTYPE_DYNAMIC) {
            this._body.getLinearVelocity(this._linearVelocity);
        }
        return this._linearVelocity;
    }

    /**
     * Sets the collision mask sets which groups this body collides with. It is a bit field of 16
     * bits, the first 8 bits are reserved for engine use. The default depends on the body
     * {@link RigidBodyComponent#type}: 65533 for static bodies, which collides with everything
     * except other static bodies, and 65535 for dynamic and kinematic bodies, which collides with
     * everything. Setting the type resets the mask to the default for the new type, so set the
     * mask after the type.
     *
     * @type {number}
     */
    set mask(mask) {
        if (this._mask !== mask) {
            this._mask = mask;

            // re-enabling simulation adds rigidbody back into world with new masks
            if (this.enabled && this.entity.enabled) {
                this.disableSimulation();
                this.enableSimulation();
            }
        }
    }

    /**
     * Gets the collision mask sets which groups this body collides with.
     *
     * @type {number}
     */
    get mask() {
        return this._mask;
    }

    /**
     * Sets the mass of the body. This is only relevant for {@link BODYTYPE_DYNAMIC} bodies, other
     * types have infinite mass. Defaults to 1.
     *
     * @type {number}
     */
    set mass(mass) {
        if (this._mass !== mass) {
            this._mass = mass;

            if (this._body && this._type === BODYTYPE_DYNAMIC) {
                const enabled = this.enabled && this.entity.enabled;
                if (enabled) {
                    this.disableSimulation();
                }

                this._body.setMass(mass);

                if (enabled) {
                    this.enableSimulation();
                }
            }
        }
    }

    /**
     * Gets the mass of the body.
     *
     * @type {number}
     */
    get mass() {
        return this._mass;
    }

    /**
     * Sets the value that controls the amount of energy lost when two rigid bodies collide. The
     * calculation multiplies the restitution values for both colliding bodies. A multiplied value
     * of 0 means that all energy is lost in the collision while a value of 1 means that no energy
     * is lost. Should be set in the range 0 to 1. Defaults to 0.
     *
     * @type {number}
     */
    set restitution(restitution) {
        if (this._restitution !== restitution) {
            this._restitution = restitution;

            if (this._body) {
                this._body.setRestitution(restitution);
            }
        }
    }

    /**
     * Gets the value that controls the amount of energy lost when two rigid bodies collide.
     *
     * @type {number}
     */
    get restitution() {
        return this._restitution;
    }

    /**
     * Sets the torsional friction orthogonal to the contact point. Defaults to 0.
     *
     * @type {number}
     */
    set rollingFriction(friction) {
        if (this._rollingFriction !== friction) {
            this._rollingFriction = friction;

            if (this._body) {
                this._body.setRollingFriction(friction);
            }
        }
    }

    /**
     * Gets the torsional friction orthogonal to the contact point.
     *
     * @type {number}
     */
    get rollingFriction() {
        return this._rollingFriction;
    }

    /**
     * Sets the rigid body type determines how the body is simulated. Can be:
     *
     * - {@link BODYTYPE_STATIC}: infinite mass and cannot move.
     * - {@link BODYTYPE_DYNAMIC}: simulated according to applied forces.
     * - {@link BODYTYPE_KINEMATIC}: infinite mass and does not respond to forces (can only be
     * moved by setting the position and rotation of component's {@link Entity}).
     *
     * Defaults to {@link BODYTYPE_STATIC}. Changing the type also resets
     * {@link RigidBodyComponent#group} and {@link RigidBodyComponent#mask} to the defaults for
     * the new type.
     *
     * @type {typeof BODYTYPE_DYNAMIC|typeof BODYTYPE_KINEMATIC|typeof BODYTYPE_STATIC}
     */
    set type(type) {
        if (this._type !== type) {
            this._type = type;

            this.disableSimulation();

            // set group and mask to defaults for type
            switch (type) {
                case BODYTYPE_DYNAMIC:
                    this._group = BODYGROUP_DYNAMIC;
                    this._mask = BODYMASK_ALL;
                    break;
                case BODYTYPE_KINEMATIC:
                    this._group = BODYGROUP_KINEMATIC;
                    this._mask = BODYMASK_ALL;
                    break;
                case BODYTYPE_STATIC:
                default:
                    this._group = BODYGROUP_STATIC;
                    this._mask = BODYMASK_NOT_STATIC;
                    break;
            }

            // Create a new body
            this.createBody();
        }
    }

    /**
     * Gets the rigid body type determines how the body is simulated.
     *
     * @type {typeof BODYTYPE_DYNAMIC|typeof BODYTYPE_KINEMATIC|typeof BODYTYPE_STATIC}
     */
    get type() {
        return this._type;
    }

    /**
     * If the Entity has a Collision shape attached then create a rigid body using this shape. This
     * method destroys the existing body.
     *
     * @private
     */
    createBody() {
        const entity = this.entity;
        let shape;

        if (entity.collision) {
            shape = entity.collision.shape;

            // if a trigger was already created from the collision system
            // destroy it
            if (entity.trigger) {
                entity.trigger.destroy();
                delete entity.trigger;
            }
        }

        const world = this.system.physicsWorld;
        Debug.call(() => {
            if (!world && this.system.app._librariesLoaded) {
                Debug.warnOnce('Rigid bodies are not simulated, as no physics backend is installed. List featurePhysicsAmmo in AppOptions#features and load Ammo.js, or set AppOptions#physicsWorld.');
            }
        });
        if (shape && world) {
            if (this._body) {
                world.removeBody(this._body);
                world.destroyBody(this._body);

                this._body = null;
            }

            const mass = this._type === BODYTYPE_DYNAMIC ? this._mass : 0;

            this._getEntityTransform(_position, _rotation);

            const body = world.createBody({
                type: this._type,
                mass: mass,
                shape: shape,
                position: _position,
                rotation: _rotation,
                entity: entity
            });

            body.setRestitution(this._restitution);
            body.setFriction(this._friction);
            body.setRollingFriction(this._rollingFriction);
            body.setDamping(this._linearDamping, this._angularDamping);

            if (this._type === BODYTYPE_DYNAMIC) {
                body.setLinearFactor(this._linearFactor);
                body.setAngularFactor(this._angularFactor);
            }

            this.body = body;

            if (this.enabled && entity.enabled) {
                this.enableSimulation();
            }
        }
    }

    /**
     * Returns true if the rigid body is currently actively being simulated. I.e. Not 'sleeping'.
     *
     * @returns {boolean} True if the body is active.
     */
    isActive() {
        return this._body ? this._body.isActive() : false;
    }

    /**
     * Forcibly activate the rigid body simulation. Only affects rigid bodies of type
     * {@link BODYTYPE_DYNAMIC}.
     */
    activate() {
        if (this._body) {
            this._body.activate();
        }
    }

    /**
     * Add a body to the simulation.
     *
     * @ignore
     */
    enableSimulation() {
        this.system.enableSimulation(this);
    }

    /**
     * Remove a body from the simulation.
     *
     * @ignore
     */
    disableSimulation() {
        this.system.disableSimulation(this);
    }

    /**
     * Apply a force to the body at a point. By default, the force is applied at the origin of the
     * body. However, the force can be applied at an offset from this point by specifying a world
     * space vector from the body's origin to the point of application. The body's origin is the
     * entity's world position, shifted by the collision component's
     * {@link CollisionComponent#linearOffset}.
     *
     * @overload
     * @param {number} x - X-component of the force in world space.
     * @param {number} y - Y-component of the force in world space.
     * @param {number} z - Z-component of the force in world space.
     * @param {number} [px] - X-component of the relative point at which to apply the force in
     * world space.
     * @param {number} [py] - Y-component of the relative point at which to apply the force in
     * world space.
     * @param {number} [pz] - Z-component of the relative point at which to apply the force in
     * world space.
     * @returns {void}
     * @example
     * // Apply an approximation of gravity at the body's center
     * this.entity.rigidbody.applyForce(0, -10, 0);
     * @example
     * // Apply an approximation of gravity at 1 unit down the world Z from the center of the body
     * this.entity.rigidbody.applyForce(0, -10, 0, 0, 0, 1);
     */
    /**
     * Apply a force to the body at a point. By default, the force is applied at the origin of the
     * body. However, the force can be applied at an offset from this point by specifying a world
     * space vector from the body's origin to the point of application. The body's origin is the
     * entity's world position, shifted by the collision component's
     * {@link CollisionComponent#linearOffset}.
     *
     * @overload
     * @param {Vec3} force - Vector representing the force in world space.
     * @param {Vec3} [relativePoint] - Optional vector representing the relative point at which to
     * apply the force in world space.
     * @returns {void}
     * @example
     * // Calculate a force vector pointing in the world space direction of the entity
     * const force = this.entity.forward.clone().mulScalar(100);
     *
     * // Apply the force at the body's center
     * this.entity.rigidbody.applyForce(force);
     * @example
     * // Apply a force at some relative offset from the body's center
     * // Calculate a force vector pointing in the world space direction of the entity
     * const force = this.entity.forward.clone().mulScalar(100);
     *
     * // Calculate the world space relative offset
     * const relativePoint = new Vec3();
     * const childEntity = this.entity.findByName('Engine');
     * relativePoint.sub2(childEntity.getPosition(), this.entity.getPosition());
     *
     * // Apply the force
     * this.entity.rigidbody.applyForce(force, relativePoint);
     */
    /**
     * @param {number|Vec3} x - X-component of the force in world space or a vector representing
     * the force in world space.
     * @param {number|Vec3} [y] - Y-component of the force in world space or a vector representing
     * the force in world space.
     * @param {number} [z] - Z-component of the force in world space.
     * @param {number} [px] - X-component of the relative point at which to apply the force in
     * world space.
     * @param {number} [py] - Y-component of the relative point at which to apply the force in
     * world space.
     * @param {number} [pz] - Z-component of the relative point at which to apply the force in
     * world space.
     */
    applyForce(x, y, z, px, py, pz) {
        const body = this._body;
        if (body) {
            body.activate();

            if (x instanceof Vec3) {
                _vecA.copy(x);
            } else {
                _vecA.set(x, y, z);
            }

            if (y instanceof Vec3) {
                _vecB.copy(y);
            } else if (px !== undefined) {
                _vecB.set(px, py, pz);
            } else {
                _vecB.set(0, 0, 0);
            }

            body.applyForce(_vecA, _vecB);
        }
    }

    /**
     * Apply torque (rotational force) to the body.
     *
     * @overload
     * @param {number} x - The x-component of the torque force in world space.
     * @param {number} y - The y-component of the torque force in world space.
     * @param {number} z - The z-component of the torque force in world space.
     * @returns {void}
     * @example
     * entity.rigidbody.applyTorque(0, 10, 0);
     */
    /**
     * Apply torque (rotational force) to the body.
     *
     * @overload
     * @param {Vec3} torque - Vector representing the torque force in world space.
     * @returns {void}
     * @example
     * const torque = new Vec3(0, 10, 0);
     * entity.rigidbody.applyTorque(torque);
     */
    /**
     * @param {number|Vec3} x - X-component of the torque force in world space or a vector
     * representing the torque force in world space.
     * @param {number} [y] - Y-component of the torque force in world space.
     * @param {number} [z] - Z-component of the torque force in world space.
     */
    applyTorque(x, y, z) {
        const body = this._body;
        if (body) {
            body.activate();

            if (x instanceof Vec3) {
                _vecA.copy(x);
            } else {
                _vecA.set(x, y, z);
            }
            body.applyTorque(_vecA);
        }
    }

    /**
     * Apply an impulse (instantaneous change of velocity) to the body at a point. By default, the
     * impulse is applied at the origin of the body. However, the impulse can be applied at an
     * offset from this point by specifying a world space vector from the body's origin to the
     * point of application. The body's origin is the entity's world position, shifted by the
     * collision component's {@link CollisionComponent#linearOffset}.
     *
     * @overload
     * @param {number} x - X-component of the impulse in world space.
     * @param {number} y - Y-component of the impulse in world space.
     * @param {number} z - Z-component of the impulse in world space.
     * @param {number} [px] - X-component of the relative point at which to apply the impulse in
     * world space.
     * @param {number} [py] - Y-component of the relative point at which to apply the impulse in
     * world space.
     * @param {number} [pz] - Z-component of the relative point at which to apply the impulse in
     * world space.
     * @returns {void}
     * @example
     * // Apply an impulse along the world space positive y-axis at the body's origin
     * entity.rigidbody.applyImpulse(0, 10, 0);
     * @example
     * // Apply an impulse along the world space positive y-axis at 1 unit along the world space
     * // positive z-axis from the body's origin
     * entity.rigidbody.applyImpulse(0, 10, 0, 0, 0, 1);
     */
    /**
     * Apply an impulse (instantaneous change of velocity) to the body at a point. By default, the
     * impulse is applied at the origin of the body. However, the impulse can be applied at an
     * offset from this point by specifying a world space vector from the body's origin to the
     * point of application. The body's origin is the entity's world position, shifted by the
     * collision component's {@link CollisionComponent#linearOffset}.
     *
     * @overload
     * @param {Vec3} impulse - Vector representing the impulse in world space.
     * @param {Vec3} [relativePoint] - Optional vector representing the relative point at which to
     * apply the impulse in world space.
     * @returns {void}
     * @example
     * // Apply an impulse along the world space positive y-axis at the body's origin
     * const impulse = new Vec3(0, 10, 0);
     * entity.rigidbody.applyImpulse(impulse);
     * @example
     * // Apply an impulse along the world space positive y-axis at 1 unit along the world space
     * // positive z-axis from the body's origin
     * const impulse = new Vec3(0, 10, 0);
     * const relativePoint = new Vec3(0, 0, 1);
     * entity.rigidbody.applyImpulse(impulse, relativePoint);
     * @example
     * // Apply an impulse at an offset given in the entity's local space, by first rotating the
     * // offset into world space
     * const impulse = new Vec3(0, 10, 0);
     * const relativePoint = entity.getRotation().transformVector(new Vec3(0, 0, 1));
     * entity.rigidbody.applyImpulse(impulse, relativePoint);
     */
    /**
     * @param {number|Vec3} x - X-component of the impulse in world space or a vector representing
     * the impulse in world space.
     * @param {number|Vec3} [y] - Y-component of the impulse in world space or a vector representing
     * the relative point at which to apply the impulse in world space.
     * @param {number} [z] - Z-component of the impulse in world space.
     * @param {number} [px] - X-component of the relative point at which to apply the impulse in
     * world space.
     * @param {number} [py] - Y-component of the relative point at which to apply the impulse in
     * world space.
     * @param {number} [pz] - Z-component of the relative point at which to apply the impulse in
     * world space.
     */
    applyImpulse(x, y, z, px, py, pz) {
        const body = this._body;
        if (body) {
            body.activate();

            if (x instanceof Vec3) {
                _vecA.copy(x);
            } else {
                _vecA.set(x, y, z);
            }

            if (y instanceof Vec3) {
                _vecB.copy(y);
            } else if (px !== undefined) {
                _vecB.set(px, py, pz);
            } else {
                _vecB.set(0, 0, 0);
            }

            body.applyImpulse(_vecA, _vecB);
        }
    }

    /**
     * Apply a torque impulse (rotational force applied instantaneously) to the body.
     *
     * @overload
     * @param {number} x - X-component of the torque impulse in world space.
     * @param {number} y - Y-component of the torque impulse in world space.
     * @param {number} z - Z-component of the torque impulse in world space.
     * @returns {void}
     * @example
     * entity.rigidbody.applyTorqueImpulse(0, 10, 0);
     */
    /**
     * Apply a torque impulse (rotational force applied instantaneously) to the body.
     *
     * @overload
     * @param {Vec3} torque - Vector representing the torque impulse in world space.
     * @returns {void}
     * @example
     * const torque = new Vec3(0, 10, 0);
     * entity.rigidbody.applyTorqueImpulse(torque);
     */
    /**
     * @param {number|Vec3} x - X-component of the torque impulse in world space or a vector
     * representing the torque impulse in world space.
     * @param {number} [y] - Y-component of the torque impulse in world space.
     * @param {number} [z] - Z-component of the torque impulse in world space.
     */
    applyTorqueImpulse(x, y, z) {
        const body = this._body;
        if (body) {
            body.activate();

            if (x instanceof Vec3) {
                _vecA.copy(x);
            } else {
                _vecA.set(x, y, z);
            }

            body.applyTorqueImpulse(_vecA);
        }
    }

    /**
     * Returns true if the rigid body is of type {@link BODYTYPE_STATIC}.
     *
     * @returns {boolean} True if static.
     */
    isStatic() {
        return (this._type === BODYTYPE_STATIC);
    }

    /**
     * Returns true if the rigid body is of type {@link BODYTYPE_STATIC} or {@link BODYTYPE_KINEMATIC}.
     *
     * @returns {boolean} True if static or kinematic.
     */
    isStaticOrKinematic() {
        return (this._type === BODYTYPE_STATIC || this._type === BODYTYPE_KINEMATIC);
    }

    /**
     * Returns true if the rigid body is of type {@link BODYTYPE_KINEMATIC}.
     *
     * @returns {boolean} True if kinematic.
     */
    isKinematic() {
        return (this._type === BODYTYPE_KINEMATIC);
    }

    /**
     * Reads the entity transform (with any collision component offsets applied) but ignoring
     * scale.
     *
     * @param {Vec3} position - The vector to write the world space position to.
     * @param {Quat} rotation - The quaternion to write the world space rotation to.
     * @private
     */
    _getEntityTransform(position, rotation) {
        const entity = this.entity;

        const component = entity.collision;
        if (component) {
            position.copy(component.getShapePosition());
            rotation.copy(component.getShapeRotation());
        } else {
            position.copy(entity.getPosition());
            rotation.copy(entity.getRotation());
        }
    }

    /**
     * Set the rigid body transform to be the same as the Entity transform. This must be called
     * after any Entity transformation functions (e.g. {@link Entity#setPosition}) are called in
     * order to update the rigid body to match the Entity.
     *
     * @private
     */
    syncEntityToBody() {
        const body = this._body;
        if (body) {
            this._getEntityTransform(_position, _rotation);
            body.setTransform(_position, _rotation);
        }
    }

    /**
     * Sets an entity's transform to match that of the world transformation matrix of a dynamic
     * rigid body's motion state.
     *
     * @private
     */
    _updateDynamic() {
        const body = this._body;

        // If a dynamic body is frozen, we can assume its simulated transform is the same as
        // the entity world transform
        if (body.isActive()) {
            const entity = this.entity;

            body.getTransform(_position, _rotation);

            let entityRot = _rotation;

            const component = entity.collision;
            if (component && component._hasOffset) {
                const lo = component.linearOffset;
                const ao = component.angularOffset;

                // Un-rotate the angular offset and then use the new rotation to
                // un-translate the linear offset in local space
                // Order of operations matter here
                const invertedAo = _quat2.copy(ao).invert();
                entityRot = _quat1.copy(_rotation).mul(invertedAo);

                entityRot.transformVector(lo, _vec3);
                _position.sub(_vec3);
            }

            const scale = entity.getLocalScale();
            if (scale.x < 0 || scale.y < 0 || scale.z < 0 || entity.worldScaleSign < 0) {
                this._setMirroredTransform(_position, entityRot);
            } else {
                entity.setPositionAndRotation(_position, entityRot);
            }
        }
    }

    /**
     * Writes a body pose to an entity with a negative local scale or a mirrored world transform.
     * The rotation read from such an entity's world transform is not its rotation: a mirrored
     * basis has its X axis negated to make it a rotation, and a pair of negative scale factors
     * reads as a 180 degree turn. The body was created with that rotation, so writing the body
     * rotation back as the world rotation would bake the correction into the local rotation.
     * Instead, the rotation the body turned through since the entity was last synced is applied
     * to the local rotation.
     *
     * @param {Vec3} position - The world space position of the entity.
     * @param {Quat} rotation - The world space rotation of the body, without angular offset.
     * @private
     */
    _setMirroredTransform(position, rotation) {
        const entity = this.entity;
        const parent = entity.parent;

        // world space rotation from the entity's current rotation to the body's
        const delta = _quat2.copy(entity.getRotation()).invert();
        delta.mul2(rotation, delta);

        if (parent) {
            // express it in the parent's space
            const parentRot = parent.getRotation();
            delta.mul2(_quat3.copy(parentRot).invert(), delta).mul(parentRot);

            // a mirrored parent's rotation is read with its X axis negated, so the parent's space
            // is the mirror image of that rotation's and the delta is reflected through YZ
            if (parent.worldScaleSign < 0) {
                delta.y = -delta.y;
                delta.z = -delta.z;
            }
        }

        entity.setPosition(position);
        entity.setLocalRotation(delta.mul(entity.getLocalRotation()).normalize());
    }

    /**
     * Writes the entity's world transform into the kinematic target of a kinematic body.
     *
     * @private
     */
    _updateKinematic() {
        this._getEntityTransform(_position, _rotation);
        this._body.setKinematicTarget(_position, _rotation);
    }

    /**
     * Teleport an entity to a new world space position, optionally setting orientation. This
     * function should only be called for rigid bodies that are dynamic.
     *
     * @overload
     * @param {number} x - X-coordinate of the new world space position.
     * @param {number} y - Y-coordinate of the new world space position.
     * @param {number} z - Z-coordinate of the new world space position.
     * @param {number} [rx] - X-rotation of the world space Euler angles in degrees.
     * @param {number} [ry] - Y-rotation of the world space Euler angles in degrees.
     * @param {number} [rz] - Z-rotation of the world space Euler angles in degrees.
     * @returns {void}
     * @example
     * // Teleport the entity to the origin
     * entity.rigidbody.teleport(0, 0, 0);
     * @example
     * // Teleport the entity to world space coordinate [1, 2, 3] and reset orientation
     * entity.rigidbody.teleport(1, 2, 3, 0, 0, 0);
     */
    /**
     * Teleport an entity to a new world space position, optionally setting orientation. This
     * function should only be called for rigid bodies that are dynamic.
     *
     * @overload
     * @param {Vec3} position - Vector holding the new world space position.
     * @param {Vec3} [angles] - Vector holding the new world space Euler angles in degrees.
     * @returns {void}
     * @example
     * // Teleport the entity to the origin
     * entity.rigidbody.teleport(Vec3.ZERO);
     * @example
     * // Teleport the entity to world space coordinate [1, 2, 3] and reset orientation
     * const position = new Vec3(1, 2, 3);
     * entity.rigidbody.teleport(position, Vec3.ZERO);
     */
    /**
     * Teleport an entity to a new world space position, optionally setting orientation. This
     * function should only be called for rigid bodies that are dynamic.
     *
     * @overload
     * @param {Vec3} position - Vector holding the new world space position.
     * @param {Quat} [rotation] - Quaternion holding the new world space rotation.
     * @returns {void}
     * @example
     * // Teleport the entity to the origin
     * entity.rigidbody.teleport(Vec3.ZERO);
     * @example
     * // Teleport the entity to world space coordinate [1, 2, 3] and reset orientation
     * const position = new Vec3(1, 2, 3);
     * entity.rigidbody.teleport(position, Quat.IDENTITY);
     */
    /**
     * @param {number|Vec3} x - X-coordinate of the new world space position or a vector holding
     * the new world space position.
     * @param {number|Quat|Vec3} [y] - Y-coordinate of the new world space position or a
     * quaternion holding the new world space rotation or a vector holding the new world space
     * Euler angles in degrees.
     * @param {number} [z] - Z-coordinate of the new world space position.
     * @param {number} [rx] - X-rotation of the new world space Euler angles in degrees.
     * @param {number} [ry] - Y-rotation of the new world space Euler angles in degrees.
     * @param {number} [rz] - Z-rotation of the new world space Euler angles in degrees.
     */
    teleport(x, y, z, rx, ry, rz) {
        if (x instanceof Vec3) {
            this.entity.setPosition(x);
        } else {
            this.entity.setPosition(x, y, z);
        }

        if (y instanceof Quat) {
            this.entity.setRotation(y);
        } else if (y instanceof Vec3) {
            this.entity.setEulerAngles(y);
        } else if (rx !== undefined) {
            this.entity.setEulerAngles(rx, ry, rz);
        }

        this.syncEntityToBody();
    }

    /** @ignore */
    onEnable() {
        if (!this._body) {
            this.createBody();
        }

        this.enableSimulation();
    }

    /** @ignore */
    onDisable() {
        this.disableSimulation();
    }

    /**
     * Sets the rigid body type.
     *
     * @type {string}
     * @ignore
     * @deprecated Use {@link RigidBodyComponent#type} instead.
     */
    set bodyType(type) {
        Debug.deprecated('RigidBodyComponent#bodyType is deprecated. Use RigidBodyComponent#type instead.');
        this.type = type;
    }

    /**
     * Gets the rigid body type.
     *
     * @type {string}
     * @ignore
     * @deprecated Use {@link RigidBodyComponent#type} instead.
     */
    get bodyType() {
        Debug.deprecated('RigidBodyComponent#bodyType is deprecated. Use RigidBodyComponent#type instead.');
        return this.type;
    }

    /**
     * Writes the entity transform into the rigid body.
     *
     * @ignore
     * @deprecated Not public API.
     */
    syncBodyToEntity() {
        Debug.deprecated('RigidBodyComponent#syncBodyToEntity is not public API and should not be used.');
        this._updateDynamic();
    }
}

export { RigidBodyComponent };
