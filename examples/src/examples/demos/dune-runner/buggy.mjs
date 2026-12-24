// The car as it is seen - its model, moved by the physics.
//
// The model comes in parts. The wheels turn, steer and go up and down, the arms swing about where they are
// mounted, and the two halves of every shock absorber keep pointing at each other. Its lights brighten as it
// brakes, and the nozzles of the jet glow as it burns.

import { Color, Entity, Mat4, Quat, Vec3, math } from 'playcanvas';

import { applyDesertLight } from './desert-lit.mjs';
import { createLogoPaint } from './paint-logo.mjs';

/**
 * @import { AppBase, GltfResource, GraphNode, StandardMaterial } from 'playcanvas'
 * @import { VehiclePhysics } from './vehicle-physics.mjs'
 */

// the corners of the car, in the order of the wheels of the physics
const CORNERS = ['fl', 'fr', 'rl', 'rr'];

// where the arms hold the hubs, from the middle of the wheel - how far further in, and how high, in meters
const JOINTS = {
    front: { inset: 0.06, upper: 0.15, lower: -0.1 },
    rear: { inset: 0.1, upper: 0.15, lower: -0.1 }
};

// how much dust is on its materials
const DUST = {
    paint: 0.28,
    paint_dark: 0.6,
    carbon: 0.7,
    glass: 0.18,
    metal: 0.6,
    metal_dark: 0.8,
    rubber: 1.05,
    rim: 0.85,
    spring: 0.6,
    trim: 0.7
};

/** @type {import('./paint-logo.mjs').LogoPlace} */
const REAR_LOGO = { from: 'back', at: [0, 1.19, 1.05], height: 0.42 };

/**
 * Where the logo is on its materials - on the doors, on the hood, and on the louvers behind the cabin.
 *
 * @type {Object<string, import('./paint-logo.mjs').LogoPlace[]>}
 */
const LOGOS = {
    paint: [
        { from: 'sides', at: [0, 0.765, -0.14], height: 0.34 },
        { from: 'top', at: [0, 0, -1.35], height: 0.36 }
    ],
    // the louvers are dark on top and bare carbon below
    paint_dark: [REAR_LOGO],
    carbon: [REAR_LOGO]
};
const LOGO_COLOR = new Color(0.85, 0.85, 0.85);

const _v = new Vec3();
const _q = new Quat();
const _steer = new Quat();

/**
 * The car.
 */
export class Buggy {
    /**
     * @param {AppBase} app - The application.
     * @param {GltfResource} model - Its model.
     * @param {Color} dustColor - The color of the dust on it, linear.
     */
    constructor(app, model, dustColor) {
        /** Its place in the world, with the ground between its axles at the origin. */
        this.entity = new Entity('Buggy');
        this._model = model.instantiateRenderEntity({ castShadows: true });
        this.entity.addChild(this._model);
        app.root.addChild(this.entity);

        const find = (/** @type {string} */ name) => {
            const node = this._model.findByName(name);
            if (!node) {
                throw new Error(`Buggy: the model has no part named ${name}.`);
            }
            return node;
        };
        const rest = (/** @type {GraphNode} */ node) => ({ node, place: node.getLocalPosition().clone() });

        this._corners = CORNERS.map((corner) => {
            const wheel = rest(find(`wheel_${corner}`));
            const hub = rest(find(`hub_${corner}`));
            const lower = rest(find(`arm_${corner}_l`));
            const upper = rest(find(`arm_${corner}_u`));
            const top = rest(find(`shock_${corner}_top`));
            const bottom = rest(find(`shock_${corner}_bottom`));
            const joints = corner[0] === 'f' ? JOINTS.front : JOINTS.rear;
            const toJoint = (/** @type {Vec3} */ pivot, /** @type {number} */ height) => ({
                x: Math.abs(wheel.place.x) - joints.inset - Math.abs(pivot.x),
                y: wheel.place.y + height - pivot.y
            });
            return {
                side: Math.sign(wheel.place.x),
                wheel,
                hub,
                lower,
                upper,
                top,
                bottom,
                lowerReach: toJoint(lower.place, joints.lower),
                upperReach: toJoint(upper.place, joints.upper),
                axis: bottom.place.clone().sub(top.place).normalize()
            };
        });

        /** Where the flames of the jet leave the nozzles, in the space of the car. */
        this.nozzles = ['point_nozzle_l', 'point_nozzle_r'].map((name) => find(name).getLocalPosition().clone());

        /** Where the headlights are. */
        this.headlights = ['point_head_l', 'point_head_r'].map((name) => find(name).getLocalPosition().clone());

        /** The parts of it which move on their own, for the motion blur. */
        this.bodies = [
            { node: this.entity, center: new Vec3(0, 0.95, 0), size: new Vec3(1.25, 0.62, 2.6) },
            ...this._corners.map(({ wheel }) => {
                // the origin of the car is on the ground, so the hub of a wheel is one radius up
                const radius = wheel.place.y + 0.02;
                return { node: wheel.node, center: new Vec3(), size: new Vec3(0.23, radius, radius), round: true };
            })
        ];

        /** Its materials by name. */
        this.materials = /** @type {Object<string, StandardMaterial>} */ ({});
        const device = app.graphicsDevice;
        this._model.findComponents('render').forEach((component) => {
            /** @type {import('playcanvas').RenderComponent} */ (component).meshInstances.forEach((meshInstance) => {
                const material = /** @type {StandardMaterial} */ (meshInstance.material);
                this.materials[material.name] = material;
            });
        });
        Object.values(this.materials).forEach((material) => {
            const amount = DUST[/** @type {keyof typeof DUST} */ (material.name)];
            const logos = LOGOS[material.name];
            const paint = logos && createLogoPaint(logos, LOGO_COLOR);
            applyDesertLight(material, amount ? { amount, color: dustColor, paint } : undefined);
        });
        this._glow = this.materials.nozzle_glow;
        this._tail = this.materials.light_rear;
        this._head = this.materials.light_front;

        /** The place of the car in the world, the other way round. */
        this._inverse = new Mat4();
        this._dustObject = device.scope.resolve('dustObject');
        this._heat = 0;
        this._brake = 0;
        this.setGlow(0, 0, 0);
    }

    /**
     * Sets how much its lights and its nozzles glow.
     *
     * @param {number} jet - The nozzles, from 0 to 1.
     * @param {number} brake - The brake lights, from 0 to 1.
     * @param {number} time - The time, in seconds.
     */
    setGlow(jet, brake, time) {
        const set = (/** @type {StandardMaterial|undefined} */ material, /** @type {number} */ value) => {
            if (material) {
                material.emissiveIntensity = value;
                material.update();
            }
        };
        set(this._glow, 0.25 + jet * jet * (26 + Math.sin(time * 71) * 3));
        set(this._tail, 3.5 + brake * 22);
        set(this._head, 12);
    }

    /**
     * Moves it to where the physics has it.
     *
     * @param {VehiclePhysics} vehicle - The physics.
     * @param {number} dt - The time since the last frame, in seconds.
     * @param {number} time - The time, in seconds.
     */
    update(vehicle, dt, time) {
        this.entity.setPosition(vehicle.position);
        this.entity.setRotation(vehicle.rotation);
        this._corners.forEach((corner, i) => {
            const state = vehicle.wheels[i];
            const { wheel, hub, lower, upper, top, bottom } = corner;
            const { travel } = state;
            const steer = _steer.setFromEulerAngles(0, state.steer * math.RAD_TO_DEG, 0);

            // the wheel and what carries it
            _v.copy(hub.place);
            _v.y += travel;
            hub.node.setLocalPosition(_v);
            hub.node.setLocalRotation(steer);
            _v.copy(wheel.place);
            _v.y += travel;
            wheel.node.setLocalPosition(_v);
            _q.setFromEulerAngles(-state.angle * math.RAD_TO_DEG, 0, 0);
            wheel.node.setLocalRotation(_q.mul2(steer, _q));

            // the arms, which end at the joints of the hub, and get a little longer or shorter for it
            const swing = (/** @type {GraphNode} */ node, /** @type {{ x: number, y: number }} */ reach) => {
                const y = reach.y + travel;
                const stretch = Math.sqrt(Math.max(reach.x * reach.x + y * y - reach.y * reach.y, 0.01)) / reach.x;
                const angle = (Math.atan2(y, reach.x) - Math.atan2(reach.y, reach.x * stretch)) * corner.side;
                node.setLocalScale(stretch, 1, 1);
                node.setLocalEulerAngles(0, 0, angle * math.RAD_TO_DEG);
                return { stretch, angle };
            };
            swing(upper.node, corner.upperReach);
            const { stretch, angle: low } = swing(lower.node, corner.lowerReach);

            // the shock absorber, whose lower end rides on the lower arm
            const dx = (bottom.place.x - lower.place.x) * stretch;
            const dy = bottom.place.y - lower.place.y;
            _v.set(
                lower.place.x + dx * Math.cos(low) - dy * Math.sin(low),
                lower.place.y + dx * Math.sin(low) + dy * Math.cos(low),
                bottom.place.z
            );
            bottom.node.setLocalPosition(_v);
            _q.setFromDirections(corner.axis, _v.sub(top.place).normalize());
            top.node.setLocalRotation(_q);
            bottom.node.setLocalRotation(_q);
        });

        this._heat += (vehicle.thrust - this._heat) * (1 - Math.exp(-dt * (vehicle.thrust > this._heat ? 7 : 1.6)));
        const braking = vehicle.input.handbrake || (vehicle.input.throttle < 0 && vehicle.speed > 0.5) ? 1 : 0;
        this._brake += (braking - this._brake) * (1 - Math.exp(-dt * 18));
        this.setGlow(this._heat, this._brake, time);

        this._inverse.copy(this.entity.getWorldTransform()).invert();
        this._dustObject.setValue(this._inverse.data);
    }

    destroy() {
        this.entity.destroy();
    }
}
