// Drives the car while nobody else does.
//
// It keeps to a general direction, swinging to either side of it, and looks at the ground ahead in a fan of
// directions to stay off what is too steep to climb. It slides through some of its turns, lights the jet on
// long clear stretches, and lifts off before the edge of a dune it would jump off too fast.

import { Vec3, math } from 'playcanvas';

/**
 * @import { DriverControls } from './driver-input.mjs'
 * @import { Ground, VehiclePhysics } from './vehicle-physics.mjs'
 */

const _forward = new Vec3();

/**
 * The autopilot.
 */
export class Autopilot {
    /** @type {DriverControls} */
    controls = { throttle: 0, steer: 0, handbrake: false, boost: false };

    /**
     * @param {Ground} ground - The ground.
     * @param {number} bearing - The direction it keeps to, in radians, as the angle of the nose from -Z.
     */
    constructor(ground, bearing) {
        this.ground = ground;
        this.bearing = bearing;
        this._time = Math.random() * 100;
        this._heading = bearing;
        this._look = 0;
        this._boost = 0;
        this._rest = 4;
        this._stuck = 0;
    }

    /**
     * How hard it is to go in a direction - up, down or along a steep slope.
     *
     * @param {VehiclePhysics} vehicle - The car.
     * @param {number} heading - The direction.
     * @returns {number} The cost.
     * @private
     */
    _cost(vehicle, heading) {
        const { ground } = this;
        const { x, z } = vehicle.position;
        const dx = -Math.sin(heading);
        const dz = -Math.cos(heading);
        const reach = 12 + Math.max(vehicle.speed, 0) * 1.6;
        let last = ground.heightAt(x, z);
        let cost = 0;
        for (let i = 1; i <= 6; i++) {
            const step = reach / 6;
            const height = ground.heightAt(x + dx * step * i, z + dz * step * i);
            const climb = (height - last) / step;
            const left = ground.heightAt(x + dx * step * i + dz * 2, z + dz * step * i - dx * 2);
            const right = ground.heightAt(x + dx * step * i - dz * 2, z + dz * step * i + dx * 2);
            const tilt = Math.abs(left - right) / 4;
            cost += Math.max(climb - 0.2, 0) * 6 + Math.max(-climb - 0.42, 0) * 3 + Math.max(tilt - 0.28, 0) * 3.5;
            last = height;
        }
        return cost;
    }

    /**
     * Decides what to do.
     *
     * @param {VehiclePhysics} vehicle - The car.
     * @param {number} dt - The time since the last frame, in seconds.
     * @returns {DriverControls} The controls.
     */
    update(vehicle, dt) {
        const { controls } = this;
        this._time += dt;
        vehicle.rotation.transformVector(Vec3.FORWARD, _forward);
        const nose = Math.atan2(-_forward.x, -_forward.z);

        // a new look at the ground now and then
        this._look -= dt;
        if (this._look <= 0) {
            this._look = 0.2;
            const weave = Math.sin(this._time * 0.31) * 0.55 + Math.sin(this._time * 0.83) * 0.3;
            let best = Infinity;
            for (let i = -5; i <= 5; i++) {
                const heading = this.bearing + weave + i * 0.2;
                const off = Math.abs(Math.atan2(Math.sin(heading - nose), Math.cos(heading - nose)));
                const cost = this._cost(vehicle, heading) + Math.abs(i) * 0.12 + off * 0.2;
                if (cost < best) {
                    best = cost;
                    this._heading = heading;
                }
            }
        }
        const turn = Math.atan2(Math.sin(this._heading - nose), Math.cos(this._heading - nose));
        controls.steer = math.clamp(-turn * 2.2, -1, 1);

        // no faster than the turn and the next drop allow
        const { ground, position, speed } = vehicle;
        const ahead = Math.max(speed, 5) * 0.9;
        const x = position.x + _forward.x * ahead;
        const z = position.z + _forward.z * ahead;
        const drop = (ground.heightAt(x, z) - ground.heightAt(x + _forward.x * 9, z + _forward.z * 9)) / 9;
        const most = math.lerp(33, 17, math.clamp(Math.abs(turn) * 1.4, 0, 1)) - math.clamp(drop - 0.3, 0, 0.35) * 26;
        controls.throttle = speed < most ? 1 : speed > most + 9 ? -0.4 : 0.15;
        controls.handbrake = Math.abs(turn) > 0.8 && speed > 14;

        // the jet, on a clear stretch
        this._rest -= dt;
        if (this._rest <= 0 && Math.abs(turn) < 0.15 && drop < 0.15 && speed > 16 && vehicle.fuel > 0.9) {
            this._boost = 2.4;
            this._rest = 14;
        }
        this._boost = drop > 0.35 || Math.abs(turn) > 0.5 ? 0 : Math.max(this._boost - dt, 0);
        controls.boost = this._boost > 0;

        // back out of where it got stuck
        this._stuck =
            Math.abs(speed) < 1.5 && vehicle.airTime === 0 ? this._stuck + dt : Math.max(this._stuck - dt * 0.5, 0);
        if (this._stuck > 2.5) {
            controls.throttle = -1;
            controls.steer *= -1;
            controls.boost = false;
            if (this._stuck > 4) {
                this._stuck = 0;
                this.bearing += 0.4;
            }
        }
        return controls;
    }
}
