// The camera which follows the car.
//
// It hangs behind the car on a spring rather than being bolted to it. It turns after the way the car moves
// more than after its nose, so a slide shows, it is left behind when the car takes off, and catches up when it
// brakes. The faster it goes the wider it gets, and it shakes with what the wheels go through. It stays above
// the sand, and out of the way of the dunes.
//
// Next to that view, there are a close one, one from next to a wheel, and a director, which cuts from one shot
// to the next on its own.

import { Quat, Vec3, math } from 'playcanvas';

/**
 * @import { Entity } from 'playcanvas'
 * @import { Ground, VehiclePhysics } from './vehicle-physics.mjs'
 */

/** The views, in the order they are switched through. */
export const CAMERA_VIEWS = ['Chase', 'Close', 'Wheel', 'Director'];

// The shots of the director, with how long each is held in seconds. Those which move along are given in the
// space of the car, without its pitch and its roll, and `ahead` ones stand still where the car is about to be.
const SHOTS = [
    { view: 'Chase', time: 9 },
    { at: new Vec3(-3.4, 0.75, -5.2), look: new Vec3(0, 0.75, 0), fov: 46, drift: new Vec3(0.5, 0.05, 0.2), time: 6 },
    { ahead: 2.1, side: 7, up: 1.1, fov: 34, time: 5.5 },
    { at: new Vec3(5.6, 1, 1.4), look: new Vec3(0, 0.7, -0.4), fov: 48, drift: new Vec3(0, 0, -0.45), time: 6 },
    { view: 'Wheel', time: 5 },
    { at: new Vec3(-2.5, 0.7, 6.4), look: new Vec3(0, 0.9, -1), fov: 50, drift: new Vec3(0.55, 0.12, 0), time: 6.5 },
    { ahead: 2.6, side: -11, up: 3, fov: 28, time: 6 }
];

/**
 * A smooth random value which changes over time.
 *
 * @param {number} t - The time.
 * @param {number} seed - Which one.
 * @returns {number} From -1 to 1.
 */
const wobble = (t, seed) => {
    const hash = (/** @type {number} */ i) => {
        const s = Math.sin(i * 127.1 + seed * 311.7) * 43758.5453;
        return (s - Math.floor(s)) * 2 - 1;
    };
    const i = Math.floor(t);
    const f = t - i;
    return math.lerp(hash(i), hash(i + 1), f * f * (3 - 2 * f));
};

/**
 * How far something closes in on its target in a frame.
 *
 * @param {number} rate - How fast.
 * @param {number} dt - The time of the frame.
 * @returns {number} From 0 to 1.
 */
const ease = (rate, dt) => 1 - Math.exp(-rate * dt);

const _forward = new Vec3();
const _look = new Vec3();
const _at = new Vec3();
const _v = new Vec3();
const _q = new Quat();

/**
 * The camera.
 */
export class ChaseCamera {
    /** Which view it is, an index into {@link CAMERA_VIEWS}. */
    view = 0;

    /** How far the driver has turned it around the car, in degrees. */
    orbit = 0;

    lift = 0;

    /**
     * @param {Entity} entity - The entity of the camera.
     * @param {Ground} ground - The ground it stays above.
     */
    constructor(entity, ground) {
        this.entity = entity;
        this.ground = ground;
        this.position = new Vec3();
        this._heading = 0;
        this._height = 0;
        this._lag = 0;
        this._speed = 0;
        this._shake = 0;
        this._roll = 0;
        this._fov = 60;
        this._time = 0;
        this._orbitIdle = 10;
        this._shot = 0;
        this._shotTime = 0;
        this._stand = new Vec3();
        this._hidden = 0;
        this._away = 0;
        this._cut = true;
    }

    /**
     * @param {Vec3} from - A place.
     * @param {Vec3} to - The place of the car.
     * @returns {boolean} Whether the car can be seen from there, over the sand.
     * @private
     */
    _sees(from, to) {
        for (let i = 1; i < 16; i++) {
            const t = i / 16;
            const height = this.ground.heightAt(math.lerp(from.x, to.x, t), math.lerp(from.z, to.z, t));
            if (height > math.lerp(from.y, to.y + 1.2, t)) {
                return false;
            }
        }
        return true;
    }

    /**
     * Finds a place next to where the car is about to be, which it can be seen from all the way.
     *
     * @param {VehiclePhysics} vehicle - The car.
     * @param {number} reach - How far ahead, in meters.
     * @param {number} side - How far to the right, in meters.
     * @param {number} up - How high above the sand, in meters.
     * @private
     */
    _standAhead(vehicle, reach, side, up) {
        const { position, velocity } = vehicle;
        _v.copy(velocity).y = 0;
        if (_v.length() < 1) {
            _v.copy(_forward).y = 0;
        }
        _v.normalize();
        this._hidden = 0;
        this._away = 0;
        for (let i = 0; i < 12; i++) {
            // closer and higher up with every try, on either side
            const far = reach * (1 - i * 0.06);
            const across = side * (i % 2 ? -1 : 1) * (1 + i * 0.08);
            const x = position.x + _v.x * far - _v.z * across;
            const z = position.z + _v.z * far + _v.x * across;
            this._stand.set(x, this.ground.heightAt(x, z) + up + i * 0.25, z);
            if (this._sees(this._stand, position)) {
                return;
            }
        }
    }

    /** Goes on to the next view. */
    next() {
        this.view = (this.view + 1) % CAMERA_VIEWS.length;
        this._shot = 0;
        this._shotTime = 0;
        this._cut = true;
    }

    /** Goes straight to its place in the next frame, rather than moving there. */
    cut() {
        this._cut = true;
    }

    /**
     * Turns it around the car.
     *
     * @param {number} dx - To the side, in degrees.
     * @param {number} dy - Up, in degrees.
     */
    turn(dx, dy) {
        this.orbit += dx;
        this.lift = math.clamp(this.lift + dy, -12, 55);
        this._orbitIdle = 0;
    }

    /**
     * Follows the car.
     *
     * @param {VehiclePhysics} vehicle - The car.
     * @param {number} dt - The time since the last frame, in seconds.
     */
    update(vehicle, dt) {
        this._time += dt;
        const { velocity } = vehicle;
        const speed = velocity.length();
        vehicle.rotation.transformVector(Vec3.FORWARD, _forward);

        // where the car is going, more than where it points
        const flat = Math.hypot(velocity.x, velocity.z);
        const share = math.clamp((flat - 3) / 9, 0, 0.62) * (vehicle.speed > 0 ? 1 : 0);
        const x = _forward.x * (1 - share) + (velocity.x / Math.max(flat, 0.1)) * share;
        const z = _forward.z * (1 - share) + (velocity.z / Math.max(flat, 0.1)) * share;
        const wanted = Math.atan2(-x, -z);
        const turn = Math.atan2(Math.sin(wanted - this._heading), Math.cos(wanted - this._heading));
        const gain = (speed - this._speed) / Math.max(dt, 1e-3);
        this._speed = speed;
        if (this._cut) {
            this._heading = wanted;
            this._height = vehicle.position.y;
            this._lag = 0;
            this._speed = speed;
        } else {
            this._heading += turn * ease(5, dt);
            this._height += (vehicle.position.y - this._height) * ease(13, dt);
            this._lag += (math.clamp(gain, -14, 16) * 0.075 - this._lag) * ease(3.2, dt);
        }
        this._roll += (math.clamp(turn, -0.4, 0.4) * -7 - this._roll) * ease(4, dt);

        // it goes back behind the car once it is let go
        this._orbitIdle += dt;
        if (this._orbitIdle > 1.6 && speed > 3) {
            this.orbit -= this.orbit * ease(2.2, dt);
            this.lift -= this.lift * ease(2.2, dt);
        }

        // what the wheels go through
        const rough = vehicle.wheels.reduce((sum, wheel) => sum + Math.abs(wheel.travelSpeed), 0) * 0.02;
        const shake =
            Math.min(rough, 0.35) + vehicle.thrust * 0.4 + Math.min(vehicle.impact * 0.12, 1.2) + speed * 0.0022;
        this._shake += (shake - this._shake) * ease(shake > this._shake ? 26 : 5, dt);

        let name = CAMERA_VIEWS[this.view];
        let shot = null;
        if (name === 'Director') {
            shot = SHOTS[this._shot];
            this._shotTime += dt;
            let passed = false;
            if (shot.ahead) {
                // no longer than the car can be seen from there
                this._hidden = this._sees(this._stand, vehicle.position) ? 0 : this._hidden + dt;
                const away = this._stand.distance(vehicle.position);
                passed = this._hidden > 0.35 || (this._shotTime > 1.5 && away > 70 && away > this._away);
                this._away = away;
            }
            if (this._shotTime > shot.time || passed) {
                this._shot = (this._shot + 1) % SHOTS.length;
                this._shotTime = 0;
                shot = SHOTS[this._shot];
                this._cut = true;
            }
            if (shot.view) {
                name = shot.view;
                shot = null;
            }
        }

        let fov;
        let steady = 1;
        if (shot) {
            fov = shot.fov ?? 50;
            if (shot.ahead) {
                if (this._cut) {
                    this._standAhead(vehicle, Math.max(speed, 6) * shot.ahead, shot.side ?? 0, shot.up ?? 1);
                }
                this.position.copy(this._stand);
                _look.copy(vehicle.position);
                _look.y += 0.9;
                steady = 0.35;

                // with a longer lens the further away the car is
                fov = math.clamp(
                    2 * Math.atan(4.2 / this.position.distance(vehicle.position)) * math.RAD_TO_DEG,
                    9,
                    52
                );
            } else {
                _q.setFromEulerAngles(0, this._heading * math.RAD_TO_DEG, 0);
                _at.copy(/** @type {Vec3} */ (shot.at));
                _at.add(_v.copy(/** @type {Vec3} */ (shot.drift)).mulScalar(this._shotTime));
                _q.transformVector(_at, this.position).add(vehicle.position);
                this.position.y += this._height - vehicle.position.y;
                _q.transformVector(/** @type {Vec3} */ (shot.look), _look).add(vehicle.position);
            }
        } else if (name === 'Wheel') {
            // next to a rear wheel, looking past it
            vehicle.rotation.transformVector(_v.set(-1.95, 0.72, 2.75), this.position).add(vehicle.position);
            vehicle.rotation.transformVector(_v.set(-0.95, 0.75, -2), _look).add(vehicle.position);
            fov = 66 + vehicle.thrust * 8;
        } else {
            const close = name === 'Close';
            const distance = (close ? 4.7 : 6.6) + Math.min(speed * 0.022, 1.3) + this._lag + vehicle.thrust * 0.7;
            const angle = this._heading + this.orbit * math.DEG_TO_RAD;
            const pitch = ((close ? 11 : 13) + this.lift) * math.DEG_TO_RAD;
            this.position.set(
                vehicle.position.x + Math.sin(angle) * Math.cos(pitch) * distance,
                this._height + 0.85 + Math.sin(pitch) * distance,
                vehicle.position.z + Math.cos(angle) * Math.cos(pitch) * distance
            );
            _look.set(vehicle.position.x, this._height + (close ? 1.1 : 1.25), vehicle.position.z);
            const lead = Math.min(speed * 0.05, 1.8) * Math.max(Math.cos(this.orbit * math.DEG_TO_RAD), 0);
            _look.x -= Math.sin(this._heading) * lead;
            _look.z -= Math.cos(this._heading) * lead;
            fov = 56 + Math.min(speed * 0.3, 15) + vehicle.thrust * 11;
        }

        // above the sand, and high enough to see the car over it
        const { ground, position } = this;
        let floor = ground.heightAt(position.x, position.z) + (name === 'Wheel' && !shot ? 0.25 : 0.55);
        if (!shot?.ahead) {
            for (let i = 1; i < 4; i++) {
                const t = i / 4;
                const height =
                    ground.heightAt(math.lerp(position.x, _look.x, t), math.lerp(position.z, _look.z, t)) + 0.3;
                floor = Math.max(floor, (height - _look.y * t) / (1 - t));
            }
        }
        position.y = Math.max(position.y, floor);

        this._fov = this._cut ? fov : this._fov + (fov - this._fov) * ease(fov > this._fov ? 5.5 : 2.4, dt);
        this._cut = false;

        // the shake turns it, more than it moves it
        const t = this._time * 13;
        const strength = this._shake * steady;
        this.entity.setPosition(
            position.x + wobble(t, 1) * strength * 0.035,
            position.y + wobble(t, 2) * strength * 0.045,
            position.z + wobble(t, 3) * strength * 0.035
        );
        this.entity.lookAt(_look);
        this.entity.rotateLocal(
            wobble(t, 4) * strength * 0.75,
            wobble(t, 5) * strength * 0.6,
            wobble(t, 6) * strength * 0.8 + (shot ? 0 : this._roll)
        );
        const camera = /** @type {import('playcanvas').CameraComponent} */ (this.entity.camera);
        camera.fov = this._fov;
    }
}
