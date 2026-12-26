import { expect } from 'chai';

import { Quat } from '../../../../src/core/math/quat.js';
import { Vec3 } from '../../../../src/core/math/vec3.js';
import { INTERPOLATION_LINEAR } from '../../../../src/framework/anim/constants.js';
import { AnimCurve } from '../../../../src/framework/anim/evaluator/anim-curve.js';
import { AnimData } from '../../../../src/framework/anim/evaluator/anim-data.js';
import { AnimSnapshot } from '../../../../src/framework/anim/evaluator/anim-snapshot.js';
import { AnimTrack } from '../../../../src/framework/anim/evaluator/anim-track.js';

describe('AnimTrack', function () {
    const curves = [new AnimCurve(['path/to/entity'], 0, 0, INTERPOLATION_LINEAR)];
    const inputs = [new AnimData(1, [0, 1, 2])];
    const outputs = [new AnimData(3, [0, 0, 0, 1, 2, 3, 2, 4, 6])];
    const animTrack = new AnimTrack('track', 2, inputs, outputs, curves);

    describe('#constructor', function () {

        it('instantiates correctly', function () {
            expect(animTrack).to.be.ok;
            expect(animTrack.name).to.equal('track');
            expect(animTrack.duration).to.equal(2);
            expect(animTrack.inputs).to.equal(inputs);
            expect(animTrack.outputs).to.equal(outputs);
            expect(animTrack.curves).to.equal(curves);
        });

    });

    describe('#eval', function () {

        it('correctly updates a given snapshot', function () {
            const snapshot = new AnimSnapshot(animTrack);
            animTrack.eval(0, snapshot);
            expect(snapshot._results[0]).to.deep.equal([0, 0, 0]);
            animTrack.eval(1, snapshot);
            expect(snapshot._results[0]).to.deep.equal([1, 2, 3]);
            animTrack.eval(1.5, snapshot);
            expect(snapshot._results[0]).to.deep.equal([1.5, 3, 4.5]);
        });

        // the rotation around Y, in degrees, of a track with a rotation key at 0 and one at 1 second
        const evalRotation = (from, to, time) => {
            const path = { entityPath: ['entity'], component: 'graph', propertyPath: ['localRotation'] };
            const curve = new AnimCurve([path], 0, 0, INTERPOLATION_LINEAR);
            const keys = new AnimData(4, [from.x, from.y, from.z, from.w, to.x, to.y, to.z, to.w]);
            const track = new AnimTrack('rotation', 1, [new AnimData(1, [0, 1])], [keys], [curve]);
            const snapshot = new AnimSnapshot(track);
            track.eval(time, snapshot);
            const [, y, , w] = snapshot._results[0];
            return 2 * Math.atan2(y, w) * 180 / Math.PI;
        };

        [10, 29, 31, 90, 170].forEach((angle) => {
            it(`rotates at a constant speed between linear keys ${angle} degrees apart`, function () {
                const from = new Quat();
                const to = new Quat().setFromAxisAngle(Vec3.UP, angle);
                [0, 0.1, 0.25, 0.5, 0.75, 0.9, 1].forEach((time) => {
                    expect(evalRotation(from, to, time)).to.be.closeTo(angle * time, 0.04);
                });
            });
        });

        it('takes the shortest arc between linear rotation keys of opposite sign', function () {
            const from = new Quat();
            const to = new Quat().setFromAxisAngle(Vec3.UP, 90).mulScalar(-1);
            expect(evalRotation(from, to, 0.25)).to.be.closeTo(22.5, 0.04);
        });

        it('interpolates other four component values per component', function () {
            const path = { entityPath: ['entity'], component: 'model', propertyPath: ['material', 'emissive'] };
            const curve = new AnimCurve([path], 0, 0, INTERPOLATION_LINEAR);
            const track = new AnimTrack('color', 1, [new AnimData(1, [0, 1])], [new AnimData(4, [1, 0, 0, 0, 0, 1, 0, 0])], [curve]);
            const snapshot = new AnimSnapshot(track);
            track.eval(0.25, snapshot);
            expect(snapshot._results[0]).to.deep.equal([0.75, 0.25, 0, 0]);
        });

        it('interpolates a single component of a rotation as a number', function () {
            const path = { entityPath: ['entity'], component: 'graph', propertyPath: ['localRotation', 'y'] };
            const curve = new AnimCurve([path], 0, 0, INTERPOLATION_LINEAR);
            const track = new AnimTrack('y', 1, [new AnimData(1, [0, 1])], [new AnimData(1, [0, -1])], [curve]);
            const snapshot = new AnimSnapshot(track);
            track.eval(0.5, snapshot);
            expect(snapshot._results[0]).to.deep.equal([-0.5]);
        });

    });

});

describe('EmptyAnimTrack', function () {
    const emptyAnimTrack = AnimTrack.EMPTY;

    describe('#constructor', function () {

        it('instantiates correctly', function () {
            expect(emptyAnimTrack).to.be.ok;
            expect(emptyAnimTrack.name).to.equal('empty');
            expect(emptyAnimTrack.duration).to.equal(Number.MAX_VALUE);
            expect(emptyAnimTrack.inputs.length).to.equal(0);
            expect(emptyAnimTrack.outputs.length).to.equal(0);
            expect(emptyAnimTrack.curves.length).to.equal(0);
        });

    });

});
