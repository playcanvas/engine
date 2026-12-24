// The sound of the car, made from scratch with the Web Audio API.
//
// There are two motors, whose whine follows the wheels, the rush of sand under the tires, the wind, the jet,
// and a thump for landings. All of them but the thump play all the time, and only their volume, their pitch
// and what is filtered out of them changes.

import { math } from 'playcanvas';

/**
 * @import { SoundManager } from 'playcanvas'
 * @import { VehiclePhysics } from './vehicle-physics.mjs'
 */

/**
 * The sound of a car.
 */
export class CarAudio {
    /**
     * @param {SoundManager} soundManager - The sound manager of the application, whose audio context is used.
     */
    constructor(soundManager) {
        const context = /** @type {AudioContext} */ (soundManager.context);
        this.context = context;
        this._muted = false;

        const limiter = context.createDynamicsCompressor();
        limiter.threshold.value = -14;
        limiter.ratio.value = 6;
        this._out = context.createGain();
        this._out.gain.value = 0;
        this._out.connect(limiter).connect(context.destination);

        /** @type {AudioScheduledSourceNode[]} */
        this._sources = [];

        // two seconds of noise, once with as much of every pitch, and once mostly deep
        this._white = this._noise(false);
        this._brown = this._noise(true);

        // the motors: a hum, a tone above it, and the thin whine of their gears
        this._motorFilter = this._filter('lowpass', 900, 0.8);
        this._motor = this._gain(this._motorFilter);
        this._tones = [
            { ratio: 1, tone: this._tone('sawtooth', 0.34) },
            { ratio: 1.006, tone: this._tone('sawtooth', 0.3) },
            { ratio: 0.5, tone: this._tone('square', 0.26) },
            { ratio: 3.02, tone: this._tone('triangle', 0.3) }
        ];
        this._tones.forEach(({ tone }) => tone.gain.connect(this._motorFilter));
        this._whine = this._tone('sine', 1);
        this._whineGain = this._gain(this._whine.gain);

        // sand, wind and the jet
        this._sandFilter = this._filter('bandpass', 900, 0.5);
        this._sand = this._gain(this._play(this._white, 1).connect(this._sandFilter));
        this._rumble = this._gain(this._play(this._brown, 0.7).connect(this._filter('lowpass', 150, 0.6)));
        this._windFilter = this._filter('bandpass', 420, 0.35);
        this._wind = this._gain(this._play(this._white, 0.6).connect(this._windFilter));
        this._jetFilter = this._filter('lowpass', 700, 0.9);
        this._jet = this._gain(this._play(this._white, 0.8).connect(this._jetFilter));
        this._roar = this._gain(this._play(this._brown, 1.25).connect(this._filter('lowpass', 320, 0.7)));
        this._out.gain.setTargetAtTime(0.75, context.currentTime, 0.8);
    }

    /**
     * Whether it is silent.
     *
     * @type {boolean}
     */
    set muted(value) {
        this._muted = value;
        this._set(this._out.gain, value ? 0 : 0.75, 0.08);
    }

    get muted() {
        return this._muted;
    }

    /**
     * @param {boolean} deep - Whether it is mostly deep.
     * @returns {AudioBuffer} Noise, which can be played over and over.
     * @private
     */
    _noise(deep) {
        const { context } = this;
        const { sampleRate } = context;
        const length = sampleRate * 2;
        const overlap = Math.floor(sampleRate * 0.1);
        const values = new Float32Array(length + overlap);
        let last = 0;
        for (let i = 0; i < values.length; i++) {
            const white = Math.random() * 2 - 1;
            last = (last + 0.02 * white) / 1.02;
            values[i] = deep ? last * 3.5 : white * 0.5;
        }

        // its end fades over into its start, so it does not click
        const buffer = context.createBuffer(1, length, sampleRate);
        const data = buffer.getChannelData(0);
        for (let i = 0; i < length; i++) {
            const t = Math.min(i / overlap, 1);
            data[i] = values[i] * Math.sqrt(t) + (i < overlap ? values[length + i] * Math.sqrt(1 - t) : 0);
        }
        return buffer;
    }

    /**
     * @param {AudioBuffer} buffer - What to play over and over.
     * @param {number} rate - How fast.
     * @returns {AudioBufferSourceNode} The source.
     * @private
     */
    _play(buffer, rate) {
        const source = this.context.createBufferSource();
        source.buffer = buffer;
        source.loop = true;
        source.playbackRate.value = rate;
        source.start(0, Math.random() * 2);
        this._sources.push(source);
        return source;
    }

    /**
     * @param {OscillatorType} type - The shape of the wave.
     * @param {number} volume - How loud it is.
     * @returns {{ oscillator: OscillatorNode, gain: GainNode }} The tone.
     * @private
     */
    _tone(type, volume) {
        const oscillator = this.context.createOscillator();
        oscillator.type = type;
        oscillator.frequency.value = 50;
        const gain = this.context.createGain();
        gain.gain.value = volume;
        oscillator.connect(gain);
        oscillator.start();
        this._sources.push(oscillator);
        return { oscillator, gain };
    }

    /**
     * @param {BiquadFilterType} type - The type.
     * @param {number} frequency - The frequency.
     * @param {number} q - How narrow it is.
     * @returns {BiquadFilterNode} The filter.
     * @private
     */
    _filter(type, frequency, q) {
        const filter = this.context.createBiquadFilter();
        filter.type = type;
        filter.frequency.value = frequency;
        filter.Q.value = q;
        return filter;
    }

    /**
     * @param {AudioNode} input - What goes into it.
     * @returns {AudioParam} The volume of it, which starts out silent.
     * @private
     */
    _gain(input) {
        const gain = this.context.createGain();
        gain.gain.value = 0;
        input.connect(gain).connect(this._out);
        return gain.gain;
    }

    /**
     * @param {AudioParam} param - What to change.
     * @param {number} value - The new value.
     * @param {number} [time] - How long it takes, in seconds.
     * @private
     */
    _set(param, value, time = 0.05) {
        param.setTargetAtTime(value, this.context.currentTime, time);
    }

    /**
     * @param {VehiclePhysics} vehicle - The car. The impact of its last landing has to be still there.
     */
    update(vehicle) {
        const { wheels, input, thrust } = vehicle;
        const pace = vehicle.velocity.length();
        const spin = wheels.reduce((sum, { speed }) => sum + Math.abs(speed), 0) / wheels.length;
        const slip = wheels.reduce((sum, w) => sum + (w.load > 0 ? Math.hypot(w.slipForward, w.slipRight) : 0), 0) / 4;
        const down = wheels.filter(({ load }) => load > 0).length / wheels.length;
        const effort = Math.abs(input.throttle);

        const pitch = 34 + spin * 1.75;
        this._tones.forEach(({ ratio, tone }) => this._set(tone.oscillator.frequency, pitch * ratio, 0.04));
        this._set(this._motorFilter.frequency, 260 + effort * 900 + spin * 9, 0.08);
        this._set(this._motor, 0.05 + effort * 0.13 + math.clamp(spin / 90, 0, 1) * 0.04, 0.07);
        this._set(this._whine.oscillator.frequency, 160 + spin * 15.5, 0.04);
        this._set(this._whineGain, math.clamp(spin / 60, 0, 1) * (0.006 + effort * 0.014), 0.08);

        this._set(this._sand, down * math.clamp(pace * 0.0045 + slip * 0.016, 0, 0.3));
        this._set(this._sandFilter.frequency, 500 + pace * 16 + slip * 60);
        this._set(this._rumble, down * math.clamp(pace * 0.02, 0, 0.75));
        this._set(this._wind, math.clamp((pace / 60) ** 2 * 0.3 + 0.012, 0, 0.34), 0.2);
        this._set(this._windFilter.frequency, 260 + pace * 11, 0.2);

        this._set(this._jet, thrust * 0.3, thrust > 0.5 ? 0.05 : 0.16);
        this._set(this._jetFilter.frequency, 300 + thrust * 2600, 0.12);
        this._set(this._roar, thrust * 0.95, 0.09);
        if (vehicle.impact > 1.5) {
            this._thump(Math.min(vehicle.impact / 8, 1));
        }
    }

    /**
     * A landing.
     *
     * @param {number} hard - How hard it was, from 0 to 1.
     * @private
     */
    _thump(hard) {
        const { context } = this;
        const now = context.currentTime;
        const thump = context.createOscillator();
        const volume = context.createGain();
        thump.frequency.setValueAtTime(95, now);
        thump.frequency.exponentialRampToValueAtTime(34, now + 0.22);
        volume.gain.setValueAtTime(0.75 * hard, now);
        volume.gain.exponentialRampToValueAtTime(0.001, now + 0.42);
        thump.connect(volume).connect(this._out);
        thump.start(now);
        thump.stop(now + 0.45);

        const burst = context.createBufferSource();
        burst.buffer = this._white;
        const filter = this._filter('lowpass', 1100, 0.5);
        const hiss = context.createGain();
        hiss.gain.setValueAtTime(0.4 * hard, now);
        hiss.gain.exponentialRampToValueAtTime(0.001, now + 0.5);
        burst.connect(filter).connect(hiss).connect(this._out);
        burst.start(now, Math.random());
        burst.stop(now + 0.55);
    }

    destroy() {
        this._sources.forEach((source) => source.stop());
        this._out.disconnect();
    }
}
