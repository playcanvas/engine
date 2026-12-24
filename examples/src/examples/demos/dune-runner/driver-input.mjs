// What the driver does, from the keyboard, a gamepad or touch.

import {
    KEY_A,
    KEY_D,
    KEY_DOWN,
    KEY_LEFT,
    KEY_RIGHT,
    KEY_S,
    KEY_SHIFT,
    KEY_SPACE,
    KEY_UP,
    KEY_W,
    PAD_FACE_1,
    PAD_FACE_2,
    PAD_L_SHOULDER_2,
    PAD_L_STICK_X,
    PAD_R_SHOULDER_2,
    math
} from 'playcanvas';

/**
 * @import { AppBase } from 'playcanvas'
 */

/**
 * What a driver does at a moment, as the physics takes it.
 *
 * @typedef {object} DriverControls
 * @property {number} throttle - From -1, which brakes and reverses, to 1.
 * @property {number} steer - From -1 to 1, which is to the right.
 * @property {boolean} handbrake - Whether the handbrake is pulled.
 * @property {boolean} boost - Whether the jet burns.
 */

/**
 * The driver.
 */
export class DriverInput {
    /** @type {DriverControls} */
    controls = { throttle: 0, steer: 0, handbrake: false, boost: false };

    /** For how long nothing has been touched, in seconds. */
    idle = 1000;

    /**
     * @param {AppBase} app - The application.
     * @param {HTMLElement} element - The element touched to drive, with the left half of it steering.
     */
    constructor(app, element) {
        this._app = app;
        this._steer = 0;

        /** @type {Map<number, { x: number, y: number, dx: number, dy: number, left: boolean, tapped: number }>} */
        this._touches = new Map();
        this._lastTap = 0;

        /** @type {[string, (event: any) => void][]} */
        this._listeners = [
            ['touchstart', (event) => this._onTouch(event, true)],
            ['touchmove', (event) => this._onTouch(event, true)],
            ['touchend', (event) => this._onTouch(event, false)],
            ['touchcancel', (event) => this._onTouch(event, false)]
        ];
        this._element = element;
        this._listeners.forEach(([name, handler]) => element.addEventListener(name, handler, { passive: false }));
    }

    /**
     * @param {TouchEvent} event - The event.
     * @param {boolean} down - Whether the finger is on the screen.
     * @private
     */
    _onTouch(event, down) {
        event.preventDefault();
        for (const touch of event.changedTouches) {
            if (!down) {
                this._touches.delete(touch.identifier);
                continue;
            }
            const known = this._touches.get(touch.identifier);
            if (known) {
                known.dx = touch.clientX - known.x;
                known.dy = touch.clientY - known.y;
            } else {
                const now = performance.now();
                this._touches.set(touch.identifier, {
                    x: touch.clientX,
                    y: touch.clientY,
                    dx: 0,
                    dy: 0,
                    left: touch.clientX < this._element.clientWidth / 2,
                    tapped: now - this._lastTap < 300 ? 2 : 1
                });
                this._lastTap = now;
            }
        }
    }

    /**
     * Reads what the driver does.
     *
     * @param {number} dt - The time since the last frame, in seconds.
     * @returns {DriverControls} The controls.
     */
    update(dt) {
        const { keyboard, gamepads } = this._app;
        const pressed = (/** @type {number[]} */ ...keys) => keys.some((key) => keyboard?.isPressed(key));
        let throttle = (pressed(KEY_W, KEY_UP) ? 1 : 0) - (pressed(KEY_S, KEY_DOWN) ? 1 : 0);
        let steer = (pressed(KEY_D, KEY_RIGHT) ? 1 : 0) - (pressed(KEY_A, KEY_LEFT) ? 1 : 0);
        let handbrake = pressed(KEY_SPACE);
        let boost = pressed(KEY_SHIFT);
        let direct = false;

        // a gamepad
        const pad = gamepads?.current[0];
        if (pad) {
            const stick = gamepads?.getAxis(0, PAD_L_STICK_X) ?? 0;
            const go = pad.getValue?.(PAD_R_SHOULDER_2) ?? 0;
            const stop = pad.getValue?.(PAD_L_SHOULDER_2) ?? 0;
            if (Math.abs(stick) > 0.12) {
                steer = Math.sign(stick) * ((Math.abs(stick) - 0.12) / 0.88) ** 1.5;
                direct = true;
            }
            if (go > 0.05 || stop > 0.05) {
                throttle = go - stop;
            }
            boost ||= !!gamepads?.isPressed(0, PAD_FACE_1);
            handbrake ||= !!gamepads?.isPressed(0, PAD_FACE_2);
        }

        // the left thumb steers, and the right one drives, or brakes when pulled down
        for (const touch of this._touches.values()) {
            if (touch.left) {
                steer = math.clamp(touch.dx / 70, -1, 1);
                direct = true;
            } else {
                throttle = touch.dy > 50 ? -1 : 1;
                boost ||= touch.dy < -50 || touch.tapped === 2;
            }
        }

        const { controls } = this;
        this.idle = throttle || steer || handbrake || boost ? 0 : this.idle + dt;

        // a key is all or nothing, which a hand on a wheel is not
        const rate = steer === 0 || Math.sign(steer) !== Math.sign(this._steer) ? 6 : 3.2;
        this._steer = direct ? steer : this._steer + math.clamp(steer - this._steer, -rate * dt, rate * dt);
        controls.throttle = throttle;
        controls.steer = this._steer;
        controls.handbrake = handbrake;
        controls.boost = boost;
        return controls;
    }

    destroy() {
        this._listeners.forEach(([name, handler]) => this._element.removeEventListener(name, handler));
    }
}
