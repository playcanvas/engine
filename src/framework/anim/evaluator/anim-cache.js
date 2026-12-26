import { math } from '../../../core/math/math.js';
import { Quat } from '../../../core/math/quat.js';

import { INTERPOLATION_CUBIC, INTERPOLATION_LINEAR, INTERPOLATION_STEP } from '../constants.js';

// Rotation keys up to 30 degrees apart are interpolated with the cheaper lerp, which is less than 0.04
// degrees off slerp there. The value is the dot product of two quaternions 30 degrees apart.
const SLERP_MAX_DOT = Math.cos(15 * math.DEG_TO_RAD);

const quat0 = new Quat();
const quat1 = new Quat();

/**
 * Internal cache data for the evaluation of a single curve timeline.
 *
 * @ignore
 */
class AnimCache {
    /**
     * Create a new AnimCache instance.
     */
    constructor() {
        // these members are calculated per-segment
        this._left = Infinity;      // time of left knot
        this._right = -Infinity;    // time of right knot
        this._len = 0;              // distance between current knots
        this._recip = 0;            // reciprocal len
        this._p0 = 0;               // index of the left knot
        this._p1 = 0;               // index of the right knot

        // these members are calculated per-time evaluation
        this._t = 0;                // normalized time
        this._hermite = {           // hermite weights, calculated on demand
            valid: false,
            p0: 0,
            m0: 0,
            p1: 0,
            m1: 0
        };
    }

    update(time, input) {
        if (time < this._left || time >= this._right) {
            // recalculate knots
            const len = input.length;
            if (!len) {
                // curve is empty
                this._left = -Infinity;
                this._right = Infinity;
                this._len = 0;
                this._recip = 0;
                this._p0 = this._p1 = 0;
            } else {
                if (time < input[0]) {
                    // time falls before the first key
                    this._left = -Infinity;
                    this._right = input[0];
                    this._len = 0;
                    this._recip = 0;
                    this._p0 = this._p1 = 0;
                } else if (time >= input[len - 1]) {
                    // time falls after the last key
                    this._left = input[len - 1];
                    this._right = Infinity;
                    this._len = 0;
                    this._recip = 0;
                    this._p0 = this._p1 = len - 1;
                } else {
                    // time falls within the bounds of the curve
                    const index = this._findKey(time, input);
                    this._left = input[index];
                    this._right = input[index + 1];
                    this._len = this._right - this._left;
                    const diff = 1.0 / this._len;
                    this._recip = (isFinite(diff) ? diff : 0);
                    this._p0 = index;
                    this._p1 = index + 1;
                }
            }
        }

        // calculate normalized time
        this._t = (this._recip === 0) ? 0 : ((time - this._left) * this._recip);
        this._hermite.valid = false;
    }

    _findKey(time, input) {
        // TODO: start the search around the currently selected knots
        let index = 0;
        while (time >= input[index + 1]) {
            index++;
        }
        return index;
    }

    // evaluate the output anim data at the current time
    eval(result, interpolation, output, isRotation = false) {
        const data = output._data;
        const comp = output._components;
        const idx0 = this._p0 * comp;

        if (interpolation === INTERPOLATION_STEP) {
            for (let i = 0; i < comp; ++i) {
                result[i] = data[idx0 + i];
            }
        } else {
            const t = this._t;
            const idx1 = this._p1 * comp;

            switch (interpolation) {
                case INTERPOLATION_LINEAR:
                    if (isRotation) {
                        const dot = data[idx0] * data[idx1] + data[idx0 + 1] * data[idx1 + 1] +
                                    data[idx0 + 2] * data[idx1 + 2] + data[idx0 + 3] * data[idx1 + 3];
                        if (dot < SLERP_MAX_DOT) {
                            quat0.set(data[idx0], data[idx0 + 1], data[idx0 + 2], data[idx0 + 3]);
                            quat1.set(data[idx1], data[idx1 + 1], data[idx1 + 2], data[idx1 + 3]);
                            quat0.slerp(quat0, quat1, t);
                            result[0] = quat0.x;
                            result[1] = quat0.y;
                            result[2] = quat0.z;
                            result[3] = quat0.w;
                            break;
                        }
                    }
                    for (let i = 0; i < comp; ++i) {
                        result[i] = math.lerp(data[idx0 + i], data[idx1 + i], t);
                    }
                    break;

                case INTERPOLATION_CUBIC: {
                    const hermite = this._hermite;

                    if (!hermite.valid) {
                        // cache hermite weights
                        const t2 = t * t;
                        const twot = t + t;
                        const omt = 1 - t;
                        const omt2 = omt * omt;

                        hermite.valid = true;
                        hermite.p0 = (1 + twot) * omt2;
                        hermite.m0 = t * omt2;
                        hermite.p1 = t2 * (3 - twot);
                        hermite.m1 = t2 * (t - 1);
                    }

                    const p0 = (this._p0 * 3 + 1) * comp;     // point at k
                    const m0 = (this._p0 * 3 + 2) * comp;     // out-tangent at k
                    const p1 = (this._p1 * 3 + 1) * comp;     // point at k + 1
                    const m1 = (this._p1 * 3 + 0) * comp;     // in-tangent at k + 1

                    for (let i = 0; i < comp; ++i) {
                        result[i] = hermite.p0 * data[p0 + i] +
                                    hermite.m0 * data[m0 + i] * this._len +
                                    hermite.p1 * data[p1 + i] +
                                    hermite.m1 * data[m1 + i] * this._len;
                    }
                    break;
                }
            }
        }
    }
}

export { AnimCache };
