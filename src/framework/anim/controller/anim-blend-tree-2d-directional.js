import { Vec2 } from '../../../core/math/vec2.js';
import { math } from '../../../core/math/math.js';

import { AnimBlendTree } from './anim-blend-tree.js';

/**
 * An AnimBlendTree that calculates its weights using the 2D directional algorithm from chapter 6 of
 * [Rune Skovbo Johansen's thesis](https://runevision.com/thesis/rune_skovbo_johansen_thesis.pdf).
 *
 * The children's points are treated as directions from the origin, so the weights follow the
 * angle and magnitude of the current parameter point. Use it when the two parameters form a
 * direction, such as a movement vector driving an eight-way locomotion set.
 *
 * @category Animation
 */
class AnimBlendTreeDirectional2D extends AnimBlendTree {
    static _p = new Vec2();

    static _pip = new Vec2();

    pointCache(i, j) {
        const pointKey = i * this._children.length + j;
        if (!this._pointCache[pointKey]) {
            this._pointCache[pointKey] = new Vec2(
                (this._children[j].pointLength - this._children[i].pointLength) / ((this._children[j].pointLength + this._children[i].pointLength) / 2),
                Vec2.angleRad(this._children[i].point, this._children[j].point) * 2.0
            );
        }
        return this._pointCache[pointKey];
    }

    calculateWeights() {
        if (this.updateParameterValues()) return;
        let weightSum, weightedDurationSum;
        AnimBlendTreeDirectional2D._p.set(...this._parameterValues);
        const pLength = AnimBlendTreeDirectional2D._p.length();
        weightSum = 0.0;
        weightedDurationSum = 0.0;
        for (let i = 0; i < this._children.length; i++) {
            const child = this._children[i];
            const pi = child.point;
            const piLength = child.pointLength;
            let minj = Number.MAX_VALUE;
            for (let j = 0; j < this._children.length; j++) {
                if (i === j) continue;
                const pipj = this.pointCache(i, j);
                const pjLength = this._children[j].pointLength;
                AnimBlendTreeDirectional2D._pip.set((pLength - piLength) / ((pjLength + piLength) / 2), Vec2.angleRad(pi, AnimBlendTreeDirectional2D._p) * 2.0);
                const result = math.clamp(1.0 - Math.abs((AnimBlendTreeDirectional2D._pip.dot(pipj) / pipj.lengthSq())), 0.0, 1.0);
                if (result < minj) minj = result;
            }
            child.weight = minj;
            weightSum += minj;
            if (this._syncAnimations) {
                weightedDurationSum += (child.animTrack.duration / child.absoluteSpeed) * child.weight;
            }
        }
        for (let i = 0; i < this._children.length; i++) {
            const child = this._children[i];
            child.weight = child._weight / weightSum;
            if (this._syncAnimations) {
                const weightedChildDuration = (child.animTrack.duration / weightedDurationSum) * weightSum;
                child.weightedSpeed =  child.absoluteSpeed * weightedChildDuration;
            }
        }
    }
}

export { AnimBlendTreeDirectional2D };
