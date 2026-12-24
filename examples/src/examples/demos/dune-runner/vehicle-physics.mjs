// The physics of a car on loose sand.
//
// The body is a rigid body, carried by four wheels, each of which moves up and down on its own spring and
// damper, and spins on its own. It is worked out in steps of about four milliseconds.
//
// What the wheels do in the sand follows how soil gives way under them. A wheel sinks in until the sand can
// carry its load, less so the faster it rolls on. The sand holds against being sheared, but only takes up the
// full force after it has moved by some centimeters (Janosi and Hanamoto, "The analytical determination of
// drawbar pull as a function of slip for tracked vehicles in deformable soils", 1961), so there is no grip
// without some slip, and none of the sudden loss of it that tires have on a road - the car floats, and drifts
// gently. Rolling on takes work, as the wheels keep climbing out of their own ruts, spinning them digs them in,
// and going sideways pushes a wave of sand along.
//
// In the air the wheels keep turning the body the other way whenever they change their speed, so the throttle
// lifts the nose and the brake drops it, as every dirt biker knows.
//
// The local space of a car has its origin on the ground halfway between its axles, X to its right, Y up, and
// its nose along -Z.

import { Quat, Vec3, math } from 'playcanvas';

/**
 * What the car drives on.
 *
 * @typedef {object} Ground
 * @property {(x: number, z: number) => number} heightAt - Returns the height at a place, in meters.
 * @property {(x: number, z: number, out: Vec3, reach?: number) => Vec3} normalAt - Returns the normal there.
 */

/**
 * What a car is like, in meters, kilograms, seconds and newtons.
 *
 * @typedef {object} VehicleSpec
 * @property {number} mass - Its mass, without the wheels.
 * @property {Vec3} center - Where its center of mass is.
 * @property {Vec3} inertia - Its moments of inertia about X, Y and Z.
 * @property {{ x: number, z: number, radius: number, width: number, steers: boolean, drive: number }[]} wheels -
 * The wheels, the front ones first and the left one of a pair first: where they are, their size, whether they
 * are steered, and their share of the power.
 * @property {number} wheelMass - The mass of a wheel, with what moves along with it.
 * @property {number} wheelInertia - The moment of inertia of a wheel about its axle, with its motor.
 * @property {number} droop - How far a wheel hangs down below its place when lifted.
 * @property {number} bump - How far it can be pushed up above it.
 * @property {number} spring - The rate of the springs.
 * @property {number} springRise - How much stiffer they get, with the third power of the travel.
 * @property {number} compression - The rate of the dampers as a wheel is pushed up.
 * @property {number} rebound - The rate of the dampers as it comes back down.
 * @property {number} antiRoll - The rate of the bars which hold the two wheels of an axle level.
 * @property {number} power - The power of the motors, in watts.
 * @property {number} torque - The most torque on all wheels together, in newton meters.
 * @property {number} brakeTorque - The torque of the brakes on all wheels together.
 * @property {number} steer - How far the wheels turn, in degrees.
 * @property {number} drag - The force of the air, at one meter per second.
 * @property {number} boost - The thrust of the jet.
 * @property {Vec3} nozzle - Where it pushes.
 * @property {Vec3[]} hull - The points of the body which touch the ground first.
 */

/**
 * A buggy with long travel and four driven wheels.
 *
 * @type {VehicleSpec}
 */
export const BUGGY = {
    mass: 1300,
    center: new Vec3(0, 0.62, 0.08),
    inertia: new Vec3(2050, 2250, 760),
    wheels: [
        { x: -0.98, z: -1.5, radius: 0.47, width: 0.32, steers: true, drive: 0.2 },
        { x: 0.98, z: -1.5, radius: 0.47, width: 0.32, steers: true, drive: 0.2 },
        { x: -1, z: 1.5, radius: 0.52, width: 0.42, steers: false, drive: 0.3 },
        { x: 1, z: 1.5, radius: 0.52, width: 0.42, steers: false, drive: 0.3 }
    ],
    wheelMass: 42,
    wheelInertia: 4.5,
    droop: 0.3,
    bump: 0.28,
    spring: 7500,
    springRise: 38000,
    compression: 2100,
    rebound: 3300,
    antiRoll: 4500,
    power: 330000,
    torque: 6200,
    brakeTorque: 9000,
    steer: 32,
    drag: 0.95,
    boost: 13500,
    nozzle: new Vec3(0, 0.75, 2.2),
    hull: [
        new Vec3(-0.75, 0.42, -2.2),
        new Vec3(0.75, 0.42, -2.2),
        new Vec3(-0.7, 0.42, 0),
        new Vec3(0.7, 0.42, 0),
        new Vec3(-0.8, 0.55, 2.15),
        new Vec3(0.8, 0.55, 2.15),
        new Vec3(-1, 0.85, 0),
        new Vec3(1, 0.85, 0),
        new Vec3(-0.5, 1.42, 0.2),
        new Vec3(0.5, 1.42, 0.2),
        new Vec3(-0.6, 1.2, 1.7),
        new Vec3(0.6, 1.2, 1.7)
    ]
};

const GRAVITY = 9.81;

// the longest step, in seconds
const STEP = 1 / 240;

// The sand. How much it holds of the load on it, over what distance it takes up the force, how long the patch
// a tire touches it with is, and the load a meter of depth carries.
const SHEAR_STRENGTH = 0.86;
const SHEAR_LENGTH = 0.028;
const PATCH_LENGTH = 0.36;
const BEARING = 95000;

// how stiff and how damped a tire is
const TIRE_SPRING = 150000;
const TIRE_DAMPING = 1500;

const _up = new Vec3();
const _right = new Vec3();
const _forward = new Vec3();
const _normal = new Vec3();
const _arm = new Vec3();
const _force = new Vec3();
const _torque = new Vec3();
const _velocity = new Vec3();
const _spin = new Vec3();
const _wheelForward = new Vec3();
const _wheelRight = new Vec3();
const _v = new Vec3();
const _q = new Quat();

/**
 * A wheel, as it is at the moment.
 */
export class WheelState {
    /** Where its hub is in the world. */
    position = new Vec3();

    /** Where it touches the ground. */
    contact = new Vec3();

    /** The normal of the ground there. */
    normal = new Vec3(0, 1, 0);

    /** The direction it rolls in along the ground, and the one to its right. */
    forward = new Vec3(0, 0, -1);

    right = new Vec3(1, 0, 0);

    /** How fast the car moves there, in the world. */
    velocity = new Vec3();

    /** How far it is above its place, in meters, and how fast it gets further. */
    travel = 0;

    travelSpeed = 0;

    /** How far it is steered to the left, in radians. */
    steer = 0;

    /** How fast it spins, forward, in radians per second, and how far it has. */
    speed = 0;

    angle = 0;

    /** Whether it is on the ground. */
    grounded = false;

    /** The load on it, in newtons. */
    load = 0;

    /** How deep it is in the sand, in meters. */
    sink = 0;

    /** How fast its tread moves over the sand, backwards and to the right, in meters per second. */
    slipForward = 0;

    slipRight = 0;
}

/**
 * The car.
 */
export class VehiclePhysics {
    /** Where its origin is in the world. */
    position = new Vec3();

    /** How it is turned. */
    rotation = new Quat();

    /** How fast its center of mass moves. */
    velocity = new Vec3();

    /** How fast it turns, in radians per second about the axes of the world. */
    angularVelocity = new Vec3();

    /**
     * What the driver does: `throttle` from -1, which brakes and reverses, to 1, `steer` from -1 to 1, which is
     * to the right, `handbrake` and `boost`.
     */
    input = { throttle: 0, steer: 0, handbrake: false, boost: false };

    /** What is left in the tank of the jet, from 0 to 1. */
    fuel = 1;

    /** How strongly the jet burns, from 0 to 1. */
    thrust = 0;

    /** How fast the body scrapes over the ground, in meters per second, and where. */
    scrape = 0;

    scrapePoint = new Vec3();

    /** How hard the last landing was, in meters per second. It is up to the reader to clear it. */
    impact = 0;

    /** For how long all wheels have been in the air, in seconds. */
    airTime = 0;

    /** How fast it moves along its nose, in meters per second. */
    speed = 0;

    /**
     * @param {Ground} ground - What it drives on.
     * @param {VehicleSpec} spec - What it is like.
     */
    constructor(ground, spec = BUGGY) {
        this.ground = ground;
        this.spec = spec;
        this.wheels = spec.wheels.map(() => new WheelState());

        // where its center of mass is in the world
        this._center = new Vec3();
        this._steer = 0;
        this._reverse = false;
        this._upsideDown = 0;
    }

    /**
     * Puts it down somewhere, standing still.
     *
     * @param {number} x - The x coordinate.
     * @param {number} z - The z coordinate.
     * @param {number} heading - Where its nose points, in degrees to the left of -Z.
     * @param {number} [drop] - How high above the ground, in meters.
     */
    place(x, z, heading, drop = 0.1) {
        const { ground, spec, rotation } = this;
        ground.normalAt(x, z, _normal, 1.5);
        rotation.setFromEulerAngles(0, heading, 0);
        rotation.transformVector(Vec3.UP, _up);
        rotation.mul2(_q.setFromDirections(_up, _normal), rotation);
        this.position.set(x, ground.heightAt(x, z) + drop, z);
        rotation.transformVector(spec.center, this._center).add(this.position);
        this.velocity.set(0, 0, 0);
        this.angularVelocity.set(0, 0, 0);
        this._steer = 0;
        this._upsideDown = 0;
        this.airTime = 0;
        this.wheels.forEach((wheel) => {
            wheel.travel = 0;
            wheel.travelSpeed = 0;
            wheel.speed = 0;
            wheel.sink = 0;
        });
        this._place();
    }

    /**
     * Turns it back onto its wheels where it is.
     */
    upright() {
        this.rotation.transformVector(Vec3.FORWARD, _v);
        this.place(this.position.x, this.position.z, Math.atan2(-_v.x, -_v.z) * math.RAD_TO_DEG, 0.8);
    }

    /**
     * Moves on by a frame.
     *
     * @param {number} dt - The time since the last one, in seconds.
     */
    update(dt) {
        const time = Math.min(dt, 0.05);
        if (time < 1e-5) {
            return;
        }
        const steps = Math.ceil(time / STEP);
        this.scrape = 0;
        for (let i = 0; i < steps; i++) {
            this._step(time / steps);
        }

        // back on its wheels after a while on its roof
        this.rotation.transformVector(Vec3.UP, _up);
        const helpless = _up.y < 0.35 && this.velocity.length() < 2.5;
        this._upsideDown = helpless ? this._upsideDown + dt : 0;
        if (this._upsideDown > 1.6) {
            this.upright();
        }
    }

    /**
     * Works out where the origin and the hubs are.
     *
     * @private
     */
    _place() {
        const { spec, rotation, position, _center, wheels } = this;
        rotation.transformVector(spec.center, _arm);
        position.sub2(_center, _arm);
        spec.wheels.forEach((at, i) => {
            const wheel = wheels[i];
            _v.set(at.x, at.radius + wheel.travel, at.z);
            rotation.transformVector(_v, wheel.position).add(position);
        });
    }

    /**
     * Adds a force to the body.
     *
     * @param {Vec3} force - The force.
     * @param {Vec3} at - Where it pulls, in the world.
     * @private
     */
    _push(force, at) {
        _force.add(force);
        _arm.sub2(at, this._center);
        _torque.x += _arm.y * force.z - _arm.z * force.y;
        _torque.y += _arm.z * force.x - _arm.x * force.z;
        _torque.z += _arm.x * force.y - _arm.y * force.x;
    }

    /**
     * How fast a point of the body moves.
     *
     * @param {Vec3} at - The point, in the world.
     * @param {Vec3} out - Receives the velocity.
     * @returns {Vec3} The velocity.
     * @private
     */
    _velocityAt(at, out) {
        _arm.sub2(at, this._center);
        const w = this.angularVelocity;
        return out.set(
            this.velocity.x + w.y * _arm.z - w.z * _arm.y,
            this.velocity.y + w.z * _arm.x - w.x * _arm.z,
            this.velocity.z + w.x * _arm.y - w.y * _arm.x
        );
    }

    /**
     * Steers, with less lock the faster it goes, and into a slide by itself as a driver would.
     *
     * @param {number} dt - The time, in seconds.
     * @private
     */
    _updateSteer(dt) {
        const { spec, input, velocity } = this;
        const lock = spec.steer * math.DEG_TO_RAD;
        const speed = Math.max(this.speed, 0);
        const most = lock * math.lerp(1, 0.3, math.clamp((speed - 6) / 36, 0, 1));
        let target = -input.steer * most;
        const sideways = velocity.dot(_right);
        if (speed > 5) {
            target += -Math.atan2(sideways, speed) * 0.55;
        }
        target = math.clamp(target, -lock, lock);
        const rate = 3.4 * dt;
        this._steer += math.clamp(target - this._steer, -rate, rate);
    }

    /**
     * Works out a wheel, and what it does to the body.
     *
     * @param {number} index - Which one.
     * @param {number} dt - The time, in seconds.
     * @returns {number} The torque which spins it up, which the body feels the other way round.
     * @private
     */
    _updateWheel(index, dt) {
        const { spec, ground, input } = this;
        const at = spec.wheels[index];
        const wheel = this.wheels[index];
        const other = this.wheels[index ^ 1];
        const { position, contact, normal } = wheel;

        // the way the inner and the outer wheel turn differs
        wheel.steer = at.steers ? this._steer * (1 + this._steer * at.x * 0.24) : 0;

        // the spring, the bump stop, the damper and the bar
        const length = wheel.travel + spec.droop;
        let spring = spec.spring * length + spec.springRise * length * length * length;
        const past = wheel.travel - (spec.bump - 0.05);
        if (past > 0) {
            spring += past * 160000 + Math.max(wheel.travelSpeed, 0) * 5000;
        }
        spring += wheel.travelSpeed * (wheel.travelSpeed > 0 ? spec.compression : spec.rebound);
        spring += (wheel.travel - other.travel) * spec.antiRoll;

        // how deep it is in the ground, whose surface is where the sand gives in to the load
        ground.normalAt(position.x, position.z, normal, 0.3);
        const height = position.y - ground.heightAt(position.x, position.z);
        const depth = at.radius - height * normal.y;
        this._velocityAt(position, wheel.velocity);
        _velocity.copy(wheel.velocity).add(_v.copy(_up).mulScalar(wheel.travelSpeed));
        const pressed = depth - wheel.sink;
        wheel.grounded = depth > 0;
        let load = 0;
        if (pressed > 0) {
            load = Math.max(pressed * TIRE_SPRING - Math.min(_velocity.dot(normal), 0) * TIRE_DAMPING, 0);
            load = Math.min(load, 60000);
        }
        wheel.load = load;
        contact.copy(position).sub(_v.copy(normal).mulScalar(at.radius));

        // the directions along the ground
        _wheelForward.copy(_forward).mulScalar(Math.cos(wheel.steer));
        _wheelForward.add(_v.copy(_right).mulScalar(-Math.sin(wheel.steer)));
        _wheelForward.sub(_v.copy(normal).mulScalar(_wheelForward.dot(normal))).normalize();
        _wheelRight.cross(_wheelForward, normal).normalize();
        wheel.forward.copy(_wheelForward);
        wheel.right.copy(_wheelRight);

        const forwardSpeed = _velocity.dot(_wheelForward);
        const rightSpeed = _velocity.dot(_wheelRight);
        const pace = Math.abs(forwardSpeed);

        // the motor, which has only so much power, and eases off when the wheel runs away
        const throttle = input.throttle;
        const braking = (throttle < 0 && !this._reverse) || (throttle > 0 && this._reverse && this.speed < -1);
        let motor = 0;
        const rim = wheel.speed * at.radius;
        if (!braking && throttle !== 0) {
            const most = Math.min(spec.torque * at.drive, (spec.power * at.drive) / Math.max(Math.abs(wheel.speed), 1));
            const away = Math.abs(rim) - pace;
            motor = throttle * most * math.clamp(1 - (away - 9) / 9, 0, 1);
            if (this._reverse) {
                motor *= math.clamp((14 + this.speed) / 6, 0, 1);
            }
        }
        const share = at.steers ? 0.3 : 0.2;
        let brake = braking ? spec.brakeTorque * share * Math.abs(throttle) : 0;
        if (input.handbrake && !at.steers) {
            brake = Math.max(brake, spec.brakeTorque * 0.45);
            motor = 0;
        }

        // Rolling on through the sand takes work, more so the deeper it is in. There is a little of it in the
        // bearings as well.
        const rolling = load * (0.035 + wheel.sink * 1.35);

        // how much the sand holds against the tread moving over it, as a force for every meter per second
        const slipSpeed = Math.hypot(rim - forwardSpeed, rightSpeed);
        const travel = Math.max(pace, Math.abs(rim), 2);
        const sheared = ((slipSpeed / travel) * PATCH_LENGTH) / SHEAR_LENGTH;
        const taken = sheared < 0.01 ? sheared * 0.5 : 1 - (1 - Math.exp(-sheared)) / sheared;
        const hold = load * SHEAR_STRENGTH * taken;
        const grip =
            slipSpeed > 1e-3 ? hold / slipSpeed : (load * SHEAR_STRENGTH * PATCH_LENGTH) / (SHEAR_LENGTH * 2 * travel);

        // the spin, worked out from where it ends up, as the grip is far too stiff for a step otherwise
        const { radius } = at;
        const inertia = spec.wheelInertia;
        const before = wheel.speed;
        let speed =
            (before + (dt / inertia) * (motor + radius * grip * forwardSpeed)) /
            (1 + (dt / inertia) * radius * radius * grip);
        const slow = (dt / inertia) * (brake + 6);
        speed = Math.abs(speed) <= slow ? 0 : speed - Math.sign(speed) * slow;
        wheel.speed = speed;
        wheel.angle = (wheel.angle + speed * dt) % (Math.PI * 2);

        // the forces of the ground
        const drive = grip * (speed * radius - forwardSpeed) - Math.sign(forwardSpeed) * Math.min(rolling, pace * 2000);
        let side = -grip * rightSpeed;
        side -=
            Math.sign(rightSpeed) *
            load *
            math.clamp(wheel.sink / 0.09, 0, 1) *
            0.45 *
            Math.min(Math.abs(rightSpeed) / 3, 1);
        wheel.slipForward = speed * radius - forwardSpeed;
        wheel.slipRight = -rightSpeed;

        // how far it sinks in, which takes some way or some time, and how it digs itself in
        const rest = (load / BEARING) * (0.32 / at.width) * (0.45 + 0.55 / (1 + pace * 0.06));
        const dig = Math.min(slipSpeed * 0.014, 0.13) / (1 + pace * 0.12);
        const target = load > 0 ? Math.min(rest + dig, 0.24) : 0;
        wheel.sink += (target - wheel.sink) * (1 - Math.exp(-(pace * 3 + 5) * dt));

        // The spring carries the body, and everything across the way the wheel can move is passed on to it.
        _v.copy(normal).mulScalar(load);
        _v.x += _wheelForward.x * drive + _wheelRight.x * side;
        _v.y += _wheelForward.y * drive + _wheelRight.y * side;
        _v.z += _wheelForward.z * drive + _wheelRight.z * side;
        const lift = _v.dot(_up);
        wheel.travelSpeed += ((lift - spring) / spec.wheelMass - GRAVITY * _up.y) * dt;
        wheel.travel += wheel.travelSpeed * dt;
        if (wheel.travel < -spec.droop) {
            wheel.travel = -spec.droop;
            wheel.travelSpeed = Math.max(wheel.travelSpeed, 0);
        } else if (wheel.travel > spec.bump) {
            wheel.travel = spec.bump;
            wheel.travelSpeed = Math.min(wheel.travelSpeed, 0);
        }
        _spin.copy(_up).mulScalar(spring - lift);
        this._push(_v.add(_spin), contact);
        return ((speed - before) / dt) * inertia;
    }

    /**
     * Works out a point of the body which may touch the ground.
     *
     * @param {Vec3} local - The point.
     * @private
     */
    _updateHull(local) {
        const { ground, spec, rotation, position } = this;
        rotation.transformVector(local, _spin).add(position);
        const depth = ground.heightAt(_spin.x, _spin.z) - _spin.y;
        if (depth <= 0) {
            return;
        }
        ground.normalAt(_spin.x, _spin.z, _normal, 0.4);
        this._velocityAt(_spin, _velocity);
        const into = _velocity.dot(_normal);
        const press = math.clamp(depth * 70000 - into * 5200, 0, spec.mass * 45);

        // sliding over the sand
        _velocity.sub(_v.copy(_normal).mulScalar(into));
        const speed = _velocity.length();
        if (speed > this.scrape) {
            this.scrape = speed;
            this.scrapePoint.copy(_spin);
        }
        _v.copy(_normal).mulScalar(press);
        if (speed > 0.01) {
            _v.add(_velocity.mulScalar((-press * 0.42 * Math.min(speed / 0.8, 1)) / speed));
        }
        this._push(_v, _spin);
    }

    /**
     * Moves on by a step.
     *
     * @param {number} dt - The time, in seconds.
     * @private
     */
    _step(dt) {
        const { spec, input, rotation, velocity, angularVelocity, wheels, _center } = this;
        rotation.transformVector(Vec3.UP, _up);
        rotation.transformVector(Vec3.RIGHT, _right);
        rotation.transformVector(Vec3.FORWARD, _forward);
        this.speed = velocity.dot(_forward);

        // it goes into reverse once it stands
        if (input.throttle < 0 && this.speed < 0.8) {
            this._reverse = true;
        } else if (input.throttle > 0 && this.speed > -1) {
            this._reverse = false;
        }
        this._updateSteer(dt);

        _force.set(0, -GRAVITY * spec.mass, 0);
        _torque.set(0, 0, 0);

        // the air, which also presses it down a little
        const fast = velocity.length();
        _force.add(_v.copy(velocity).mulScalar(-spec.drag * fast));
        _force.add(_v.copy(_up).mulScalar(-0.35 * this.speed * this.speed));

        // the jet
        const burning = input.boost && this.fuel > 0 ? 1 : 0;
        this.thrust += (burning - this.thrust) * (1 - Math.exp(-dt * (burning ? 9 : 5)));
        this.fuel = math.clamp(this.fuel + (burning ? -dt / 4.5 : input.boost ? 0 : dt / 9), 0, 1);
        if (this.thrust > 0.01) {
            const fade = Math.max(1 - (fast / 95) ** 2, 0);
            rotation.transformVector(spec.nozzle, _spin).add(this.position);
            this._push(_v.copy(_forward).mulScalar(spec.boost * this.thrust * fade), _spin);
        }

        // the wheels
        let down = 0;
        const falling = -velocity.y;
        for (let i = 0; i < wheels.length; i++) {
            const spin = this._updateWheel(i, dt);
            _arm.copy(_right).mulScalar(spin);
            _torque.add(_arm);
            down += wheels[i].load > 0 ? 1 : 0;
        }
        if (down > 0 && this.airTime > 0.25) {
            this.impact = Math.max(this.impact, falling);
        }
        this.airTime = down > 0 ? 0 : this.airTime + dt;
        spec.hull.forEach((local) => this._updateHull(local));

        // A steady hand on the wheel. On the ground, the turning is held close to what the steering asks for,
        // and with wheels in the air, the car is leveled out with the ground it comes down on.
        if (down > 1) {
            const wanted = (this.speed * Math.tan(this._steer)) / 3;
            const most = 7 / Math.max(Math.abs(this.speed), 5);
            const turn = angularVelocity.dot(_up) - math.clamp(wanted, -most * 1.5, most * 1.5);
            _torque.add(_arm.copy(_up).mulScalar(-turn * spec.inertia.y * (input.handbrake ? 0.4 : 1.9)));
        }
        if (down < 3) {
            this.ground.normalAt(_center.x + velocity.x * 0.4, _center.z + velocity.z * 0.4, _normal, 2);
            _normal.lerp(Vec3.UP, _normal, 0.6).normalize();
            _v.cross(_up, _normal).mulScalar(6.5);
            _arm.copy(_up).mulScalar(angularVelocity.dot(_up));
            _v.sub(_arm.sub2(angularVelocity, _arm).mulScalar(2));
            _torque.add(_v.mulScalar(spec.inertia.x * (1 - down * 0.3)));
        }

        // and on
        velocity.add(_force.mulScalar(dt / spec.mass));
        _center.add(_arm.copy(velocity).mulScalar(dt));
        _q.copy(rotation).invert();
        _q.transformVector(_torque, _v);
        _v.x /= spec.inertia.x;
        _v.y /= spec.inertia.y;
        _v.z /= spec.inertia.z;
        rotation.transformVector(_v, _v);
        angularVelocity.add(_v.mulScalar(dt));
        const turning = angularVelocity.length();
        if (turning > 9) {
            angularVelocity.mulScalar(9 / turning);
        }
        if (turning > 1e-6) {
            _q.setFromAxisAngle(_v.copy(angularVelocity).normalize(), Math.min(turning, 9) * dt * math.RAD_TO_DEG);
            rotation.mul2(_q, rotation).normalize();
        }
        this._place();
    }
}
