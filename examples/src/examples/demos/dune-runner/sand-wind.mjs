// The wind in the desert, which carries sand along the ground and blows it off the crests of the dunes.
//
// There is only so much dust to go around, so it is where the camera sees it: in wisps on the open sand all
// around, and in plumes at the edges of the dunes, which it finds by looking for places with a drop behind.

import { Vec3 } from 'playcanvas';

import { DUST_CLOUD, DUST_WISP } from './dust.mjs';

/**
 * @import { Dust } from './dust.mjs'
 * @import { Grains } from './grains.mjs'
 * @import { Ground } from './vehicle-physics.mjs'
 */

const _spot = new Vec3();

/**
 * The sand in the wind.
 */
export class SandWind {
    /** How fast the sand is carried along, against the wind the dust drifts in. */
    speed = 3.2;

    /** How many wisps there are every second. */
    rate = 34;

    /**
     * @param {Dust} dust - The dust, which has the wind.
     * @param {Grains} grains - The grains.
     * @param {Ground} ground - The ground.
     */
    constructor(dust, grains, ground) {
        this._dust = dust;
        this._grains = grains;
        this._ground = ground;
        this._owed = 0;
        this._search = 0;
        this._time = 0;

        /** @type {{ x: number, z: number, left: number }[]} */
        this._crests = [];
    }

    /**
     * @param {number} dt - The time since the last frame, in seconds.
     * @param {Vec3} eye - Where the camera is.
     * @param {Vec3} forward - Where it looks.
     */
    update(dt, eye, forward) {
        const { _dust: dust, _grains: grains, _ground: ground } = this;
        const { wind } = dust;
        const force = Math.hypot(wind.x, wind.z) || 1;
        const wx = wind.x / force;
        const wz = wind.z / force;
        this._time += dt;

        // it comes in gusts
        const gust = 0.65 + 0.35 * Math.sin(this._time * 0.7) + 0.3 * Math.sin(this._time * 1.9 + 1);
        this._owed = Math.min(this._owed + this.rate * gust * dt, 6);
        const speed = force * this.speed * (0.8 + gust * 0.3);
        while (this._owed >= 1) {
            this._owed--;
            const reach = 5 + Math.random() ** 1.6 * 55;
            const side = (Math.random() - 0.5) * 2;
            _spot.set(
                eye.x + forward.x * reach - forward.z * side * reach * 0.8,
                0,
                eye.z + forward.z * reach + forward.x * side * reach * 0.8
            );
            const y = ground.heightAt(_spot.x, _spot.z);
            const scale = 0.7 + reach * 0.03;
            dust.emit(
                DUST_WISP,
                _spot.x,
                y + 0.12 * scale,
                _spot.z,
                wx * speed,
                0,
                wz * speed,
                scale,
                0.5 + gust * 0.5
            );
        }

        // a few places at a time, for where the ground ahead drops off with the wind
        for (let i = 0; i < 14; i++) {
            const reach = 15 + Math.random() * 130;
            const side = (Math.random() - 0.5) * 1.8;
            const x = eye.x + forward.x * reach - forward.z * side * reach;
            const z = eye.z + forward.z * reach + forward.x * side * reach;
            const here = ground.heightAt(x, z);
            if (
                here - ground.heightAt(x + wx * 2.5, z + wz * 2.5) > 1 &&
                here - ground.heightAt(x - wx * 2, z - wz * 2) > -0.15
            ) {
                this._crests.push({ x, z, left: 0.8 + Math.random() * 1.5 });
            }
        }
        this._crests = this._crests.filter((crest) => {
            crest.left -= dt;
            if (Math.random() < dt * 9 * gust) {
                const along = (Math.random() - 0.5) * 3;
                const x = crest.x - wz * along;
                const z = crest.z + wx * along;
                const y = ground.heightAt(x, z);
                dust.emit(DUST_CLOUD, x, y + 0.2, z, wx * speed * 1.3, 0.5, wz * speed * 1.3, 0.6, 0.34);
            }
            if (Math.hypot(crest.x - eye.x, crest.z - eye.z) < 50) {
                for (let i = 0; i < 2; i++) {
                    const along = (Math.random() - 0.5) * 4;
                    const x = crest.x - wz * along;
                    const z = crest.z + wx * along;
                    const fast = speed * (0.8 + Math.random() * 0.8);
                    grains.emit(
                        x,
                        ground.heightAt(x, z) + 0.05,
                        z,
                        wx * fast,
                        0.5 + Math.random() * 1.2,
                        wz * fast,
                        0.0025
                    );
                }
            }
            return crest.left > 0;
        });
        if (this._crests.length > 24) {
            this._crests.splice(0, this._crests.length - 24);
        }
    }
}
