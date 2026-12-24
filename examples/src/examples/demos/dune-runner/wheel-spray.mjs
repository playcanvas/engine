// What a car does to the sand it drives over, as it flies up.
//
// How much of it there is follows from the physics: how deep a wheel is in, the load on it, and how fast its
// tread moves over the sand. It leaves along the tread, somewhere up its rear side. A wheel which only rolls
// has a tread that stands still where it touches the ground, so it lifts the sand and drops it again, while one
// that spins shoots it out backwards, and one that slides pushes it ahead of its side like a bow wave. Coming
// down from a jump, scraping over the ground and the wash of the jet all throw sand as well.

import { Vec3, math } from 'playcanvas';

import { DUST_CLOUD, DUST_SPRAY } from './dust.mjs';

/**
 * @import { Dust } from './dust.mjs'
 * @import { Grains } from './grains.mjs'
 * @import { Ground, VehiclePhysics } from './vehicle-physics.mjs'
 */

const _p = new Vec3();
const _v = new Vec3();
const _back = new Vec3();

// a random number around 0, mostly from -1 to 1
const spread = () => Math.random() + Math.random() + Math.random() - 1.5;

/**
 * The spray of the wheels of a car.
 */
export class WheelSpray {
    /** How much of everything there is. */
    amount = 1;

    /**
     * @param {Dust} dust - The dust.
     * @param {Grains} grains - The grains.
     * @param {Ground} ground - The ground.
     */
    constructor(dust, grains, ground) {
        this._dust = dust;
        this._grains = grains;
        this._ground = ground;

        // what is left over of a puff or a grain, for every wheel
        this._owed = [0, 0, 0, 0].map(() => ({ dust: 0, spray: 0, grains: 0 }));
        this._owedWash = 0;
        this._owedScrape = 0;
    }

    /**
     * Throws what the car throws in a frame.
     *
     * @param {VehiclePhysics} vehicle - The car.
     * @param {number} dt - The time since the last frame, in seconds.
     */
    update(vehicle, dt) {
        vehicle.wheels.forEach((wheel, i) => this._updateWheel(vehicle, i, dt));
        if (vehicle.impact > 1.2) {
            this._land(vehicle);
        }
        this._scrape(vehicle, dt);
        this._wash(vehicle, dt);
    }

    /**
     * @param {VehiclePhysics} vehicle - The car.
     * @param {number} index - The wheel.
     * @param {number} dt - The time, in seconds.
     * @private
     */
    _updateWheel(vehicle, index, dt) {
        const { _dust: dust, _grains: grains, amount } = this;
        const wheel = vehicle.wheels[index];
        const { width, radius } = vehicle.spec.wheels[index];
        const owed = this._owed[index];
        if (wheel.load <= 0) {
            return;
        }
        const { forward, right, normal, velocity, contact } = wheel;
        const rim = wheel.speed * radius;
        const pace = Math.abs(velocity.dot(forward));
        const side = -wheel.slipRight;
        const spin = Math.abs(wheel.slipForward);
        const slide = Math.abs(side);

        // how much sand it moves, in something like kilograms a second
        const press = math.clamp(wheel.load / 3600, 0, 2) * (0.35 + wheel.sink * 9);
        const moved = press * (Math.max(pace - 2, 0) * 0.32 + spin * 1.5 + slide * 1.5) * amount;
        owed.dust = Math.min(owed.dust + Math.min(moved * 2.6, 46) * dt, 8);
        owed.spray = Math.min(owed.spray + Math.min(moved * 6.5, 95) * dt, 12);
        owed.grains = Math.min(owed.grains + Math.min(moved * 60, 900) * dt, 90);

        const sideways = slide / (slide + spin + pace * 0.12 + 0.5);
        const launch = (/** @type {number} */ lively) => {
            // where, over the way the wheel has come in the frame
            const age = Math.random() * dt;
            const across = (Math.random() - 0.5) * width * 1.1;
            _p.copy(contact);
            _p.x += right.x * across - velocity.x * age;
            _p.y += 0.04 + Math.random() * 0.08;
            _p.z += right.z * across - velocity.z * age;

            if (Math.random() < sideways) {
                // pushed along by its side
                const push = side * (0.5 + Math.random() * 0.7) * lively;
                const lift = slide * (0.15 + Math.random() * 0.5) * lively;
                _p.x += right.x * Math.sign(side) * width * 0.5;
                _p.z += right.z * Math.sign(side) * width * 0.5;
                _v.copy(velocity).mulScalar(0.12 + Math.random() * 0.2);
                _v.add(_back.copy(right).mulScalar(push));
                _v.y += lift;
            } else {
                // off its tread, as far up as it stuck to it
                const angle = 0.12 + Math.random() ** 1.6 * 0.95;
                const speed = rim * (0.45 + Math.random() * 0.5) * lively;
                const out = spread() * 0.07 * (Math.abs(rim) + 4);
                _v.copy(velocity).mulScalar(0.45 + Math.random() * 0.45);
                _v.x += -forward.x * Math.cos(angle) * speed + right.x * out;
                _v.y += -forward.y * Math.cos(angle) * speed;
                _v.z += -forward.z * Math.cos(angle) * speed + right.z * out;
                _v.add(_back.copy(normal).mulScalar(Math.sin(angle) * Math.abs(speed) * 0.42 + 0.4));
            }
            return age;
        };

        const dense = math.clamp(0.45 + moved * 0.035, 0, 1.25);
        while (owed.spray >= 1) {
            owed.spray--;
            const age = launch(1);
            dust.emit(DUST_SPRAY, _p.x, _p.y, _p.z, _v.x, _v.y, _v.z, 0.8 + dense * 0.7, dense, age);
        }
        while (owed.dust >= 1) {
            owed.dust--;
            const age = launch(0.6);
            _v.mulScalar(0.75);
            dust.emit(
                DUST_CLOUD,
                _p.x,
                _p.y + 0.15,
                _p.z,
                _v.x,
                _v.y,
                _v.z,
                0.75 + dense * 0.5,
                0.5 + dense * 0.6,
                age
            );
        }
        while (owed.grains >= 1) {
            owed.grains--;
            const age = launch(1.25);
            const size = 0.0018 + Math.random() ** 7 * 0.01;
            grains.emit(
                _p.x,
                _p.y,
                _p.z,
                _v.x + spread() * 0.5,
                _v.y + spread() * 0.6,
                _v.z + spread() * 0.5,
                size,
                age
            );
        }
    }

    /**
     * A landing, which throws up sand all around the wheels.
     *
     * @param {VehiclePhysics} vehicle - The car.
     * @private
     */
    _land(vehicle) {
        const { _dust: dust, _grains: grains } = this;
        const hard = Math.min(vehicle.impact, 9);
        vehicle.wheels.forEach((wheel) => {
            if (wheel.load <= 0) {
                return;
            }
            const { contact, velocity } = wheel;
            const throwOne = () => {
                const angle = Math.random() * Math.PI * 2;
                const out = hard * (0.25 + Math.random() * 0.75);
                _v.set(
                    Math.cos(angle) * out + velocity.x * 0.45,
                    hard * (0.15 + Math.random() * 0.55),
                    Math.sin(angle) * out + velocity.z * 0.45
                );
                _p.set(contact.x + Math.cos(angle) * 0.3, contact.y + 0.08, contact.z + Math.sin(angle) * 0.3);
            };
            for (let i = 0; i < hard * 5; i++) {
                throwOne();
                dust.emit(DUST_SPRAY, _p.x, _p.y, _p.z, _v.x, _v.y, _v.z, 1.3, 0.9);
            }
            for (let i = 0; i < hard * 2.5; i++) {
                throwOne();
                dust.emit(DUST_CLOUD, _p.x, _p.y, _p.z, _v.x, _v.y * 0.7, _v.z, 1.1, 0.95);
            }
            for (let i = 0; i < hard * 40; i++) {
                throwOne();
                grains.emit(_p.x, _p.y, _p.z, _v.x * 1.2, _v.y * 1.4, _v.z * 1.2, 0.002 + Math.random() ** 4 * 0.014);
            }
        });
    }

    /**
     * The body scraping over the ground.
     *
     * @param {VehiclePhysics} vehicle - The car.
     * @param {number} dt - The time, in seconds.
     * @private
     */
    _scrape(vehicle, dt) {
        const { scrape, scrapePoint, velocity } = vehicle;
        if (scrape < 1) {
            return;
        }
        this._owedScrape += Math.min(scrape * 8, 130) * dt;
        while (this._owedScrape >= 1) {
            this._owedScrape--;
            _v.copy(velocity).mulScalar(0.3 + Math.random() * 0.4);
            _v.x += spread() * scrape * 0.18;
            _v.y += Math.random() * scrape * 0.2;
            _v.z += spread() * scrape * 0.18;
            const { x, y, z } = scrapePoint;
            this._dust.emit(Math.random() < 0.7 ? DUST_SPRAY : DUST_CLOUD, x, y + 0.05, z, _v.x, _v.y, _v.z, 1.2, 0.9);
            for (let i = 0; i < 6; i++) {
                this._grains.emit(
                    x,
                    y,
                    z,
                    _v.x + spread() * 2,
                    _v.y * (0.5 + Math.random()),
                    _v.z + spread() * 2,
                    0.005
                );
            }
        }
    }

    /**
     * The sand the jet blows away behind the car.
     *
     * @param {VehiclePhysics} vehicle - The car.
     * @param {number} dt - The time, in seconds.
     * @private
     */
    _wash(vehicle, dt) {
        const { thrust, position, rotation, velocity } = vehicle;
        if (thrust < 0.15) {
            return;
        }
        rotation.transformVector(Vec3.BACK, _back);
        this._owedWash += thrust * 85 * dt;
        while (this._owedWash >= 1) {
            this._owedWash--;
            const away = 3.2 + Math.random() * 4.5;
            const x = position.x + _back.x * away + spread() * 0.7;
            const z = position.z + _back.z * away + spread() * 0.7;
            const y = this._ground.heightAt(x, z);
            const high = position.y + _back.y * away - y;
            if (high > 2.2) {
                continue;
            }
            const push = thrust * (9 + Math.random() * 13) * (1 - Math.max(high, 0) / 2.6);
            _v.copy(velocity).mulScalar(0.25);
            _v.x += _back.x * push + spread() * 3.5;
            _v.y = 0.6 + Math.random() * 3;
            _v.z += _back.z * push + spread() * 3.5;
            this._dust.emit(DUST_CLOUD, x, y + 0.15, z, _v.x, _v.y, _v.z, 1.15, 1.05);
            for (let i = 0; i < 4; i++) {
                this._grains.emit(
                    x,
                    y + 0.05,
                    z,
                    _v.x + spread() * 4,
                    _v.y * Math.random() * 1.6,
                    _v.z + spread() * 4,
                    0.004
                );
            }
        }
    }
}
