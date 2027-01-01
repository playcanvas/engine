import { expect } from 'chai';

import { SoundSlot } from '../../../../src/framework/components/sound/slot.js';
import { Sound } from '../../../../src/platform/sound/sound.js';

function createSlot(options = {}) {
    const asset = { resource: new Sound({ duration: 4 }) };
    const component = {
        pitch: 2,
        volume: 0.5,
        system: {
            app: {
                assets: {
                    get: () => asset
                }
            },
            manager: {}
        }
    };

    return new SoundSlot(component, 'Test', { asset: 1, ...options });
}

describe('SoundSlot', function () {
    describe('#play options', function () {
        it('applies the component multipliers to overrides for one overlapping instance', function () {
            const slot = createSlot({ overlap: true, pitch: 0.75, volume: 0.5 });

            const first = slot.play();
            const second = slot.play({ pitch: 1.25, volume: 0.25 });
            const third = slot.play();

            expect(first).to.include({ pitch: 1.5, volume: 0.25 });
            expect(second).to.include({ pitch: 2.5, volume: 0.125 });
            expect(third).to.include({ pitch: 1.5, volume: 0.25 });
            expect(slot).to.include({ pitch: 0.75, volume: 0.5 });
        });

        it('uses the slot value for each omitted option and accepts zero volume without overlap', function () {
            const slot = createSlot({ pitch: 0.75, volume: 0.5 });

            const muted = slot.play({ volume: 0 });
            const next = slot.play({ pitch: 0.25 });

            expect(muted).to.include({ pitch: 1.5, volume: 0 });
            expect(next).to.include({ pitch: 0.5, volume: 0.25 });
            expect(slot.instances).to.deep.equal([next]);
        });
    });

    describe('#duration', function () {
        it('returns the asset duration when no duration is specified', function () {
            expect(createSlot().duration).to.equal(4);
        });

        it('returns a duration shorter than the asset', function () {
            expect(createSlot({ duration: 2 }).duration).to.equal(2);
        });

        it('returns the asset duration when the durations match', function () {
            expect(createSlot({ duration: 4 }).duration).to.equal(4);
        });

        it('clamps a duration longer than the asset', function () {
            expect(createSlot({ duration: 6 }).duration).to.equal(4);
        });

        it('clamps the duration to the time remaining after startTime', function () {
            expect(createSlot({ startTime: 2, duration: 6 }).duration).to.equal(2);
            expect(createSlot({ startTime: 2, duration: 3 }).duration).to.equal(2);
        });

        it('normalizes startTime before clamping the duration', function () {
            expect(createSlot({ startTime: 6, duration: 6 }).duration).to.equal(2);
            expect(createSlot({ startTime: 4, duration: 6 }).duration).to.equal(4);
        });
    });
});
