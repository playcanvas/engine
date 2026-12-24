// What is shown over the picture while driving: how fast the car goes, how much is left in the tank of the jet,
// and what the keys do, until the driver knows.

import { math } from 'playcanvas';

/**
 * @import { VehiclePhysics } from './vehicle-physics.mjs'
 */

const STYLE = `
.dr-root {
    position: absolute;
    inset: 0;
    pointer-events: none;
    color: #fff;
    font-family: Inter, system-ui, -apple-system, 'Segoe UI', sans-serif;
    font-variant-numeric: tabular-nums;
    text-shadow: 0 1px 10px rgba(60, 20, 0, 0.45);
    user-select: none;
    -webkit-font-smoothing: antialiased;
}
.dr-dash {
    position: absolute;
    right: max(36px, env(safe-area-inset-right));
    bottom: 30px;
    width: 190px;
    text-align: right;
}
.dr-speed {
    font-size: 68px;
    font-weight: 200;
    line-height: 1;
    letter-spacing: -0.03em;
}
.dr-unit {
    margin-left: 6px;
    font-size: 13px;
    font-weight: 500;
    letter-spacing: 0.08em;
    opacity: 0.75;
}
.dr-tank {
    position: relative;
    height: 4px;
    margin-top: 12px;
    border-radius: 2px;
    background: rgba(255, 255, 255, 0.25);
    overflow: hidden;
}
.dr-fuel {
    position: absolute;
    inset: 0;
    border-radius: 2px;
    background: #fff;
    transform-origin: right;
}
.dr-burning .dr-fuel {
    background: #ff8a3c;
    box-shadow: 0 0 12px #ff6a1c;
}
.dr-label {
    display: flex;
    justify-content: space-between;
    margin-top: 7px;
    font-size: 11px;
    font-weight: 500;
    letter-spacing: 0.06em;
    opacity: 0.75;
}
.dr-keys {
    position: absolute;
    left: 50%;
    bottom: 32px;
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 6px 22px;
    width: max-content;
    max-width: calc(100% - 560px);
    font-size: 13px;
    transform: translateX(-50%);
    transition: opacity 0.8s;
}
.dr-keys b {
    margin-right: 7px;
    font-weight: 600;
}
.dr-note {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 15%;
    text-align: center;
    font-size: 17px;
    font-weight: 500;
    opacity: 0;
    transition: opacity 0.35s;
}
@media (max-width: 960px) {
    .dr-keys {
        left: 18px;
        bottom: 130px;
        flex-direction: column;
        gap: 4px;
        max-width: none;
        white-space: nowrap;
        transform: none;
    }
}
@media (max-width: 720px) {
    .dr-speed { font-size: 46px; }
    .dr-dash { right: 18px; bottom: 18px; width: 140px; }
}
`;

const KEYS = [
    ['W A S D', 'drive'],
    ['Shift', 'jet boost'],
    ['Space', 'handbrake'],
    ['Drag', 'look around'],
    ['C', 'camera'],
    ['R', 'back on its wheels'],
    ['M', 'sound']
];

const TOUCH = [
    ['Left thumb', 'steer'],
    ['Right thumb', 'drive, down to brake'],
    ['Right thumb up', 'jet boost']
];

/**
 * The display of the car.
 */
export class DriveHud {
    /**
     * @param {HTMLElement} parent - The element it goes into.
     * @param {boolean} touch - Whether the car is driven by touch.
     */
    constructor(parent, touch) {
        this.element = document.createElement('div');
        this.element.className = 'dr-root';
        const rows = (touch ? TOUCH : KEYS).map(([key, what]) => `<span><b>${key}</b>${what}</span>`).join('');
        this.element.innerHTML = `
            <style>${STYLE}</style>
            <div class="dr-note"></div>
            <div class="dr-keys">${rows}</div>
            <div class="dr-dash">
                <div><span class="dr-speed">0</span><span class="dr-unit">km/h</span></div>
                <div class="dr-tank"><div class="dr-fuel"></div></div>
                <div class="dr-label"><span>Jet</span><span class="dr-left"></span></div>
            </div>`;
        parent.appendChild(this.element);
        const find = (/** @type {string} */ name) =>
            /** @type {HTMLElement} */ (this.element.querySelector(`.dr-${name}`));
        this._speed = find('speed');
        this._fuel = find('fuel');
        this._left = find('left');
        this._dash = find('dash');
        this._keys = find('keys');
        this._note = find('note');
        this._noteTime = 0;
        this._driven = 0;
        this._shown = '';
        this._jump = 0;
    }

    /**
     * Shows a line of text for a moment.
     *
     * @param {string} text - The text.
     */
    say(text) {
        this._note.textContent = text;
        this._noteTime = 1.6;
    }

    /**
     * @param {VehiclePhysics} vehicle - The car.
     * @param {boolean} driving - Whether somebody drives it, rather than it driving on its own.
     * @param {number} dt - The time since the last frame, in seconds.
     */
    update(vehicle, driving, dt) {
        const speed = Math.round(vehicle.velocity.length() * 3.6);
        const fuel = math.clamp(vehicle.fuel, 0, 1);
        const shown = `${speed} ${Math.round(fuel * 190)} ${vehicle.thrust > 0.2}`;
        if (shown !== this._shown) {
            this._shown = shown;
            this._speed.textContent = `${speed}`;
            this._fuel.style.transform = `scaleX(${fuel})`;
            this._left.textContent = fuel > 0.99 ? 'ready' : `${Math.round(fuel * 100)}%`;
            this._dash.classList.toggle('dr-burning', vehicle.thrust > 0.2);
        }

        // how long a jump was, once it is over
        if (vehicle.airTime > 0) {
            this._jump = vehicle.airTime;
        } else if (this._jump > 0) {
            if (this._jump > 1.2 && driving) {
                this.say(`${this._jump.toFixed(1)} s in the air`);
            }
            this._jump = 0;
        }

        // the keys, until they have been used for a while
        this._driven = driving ? this._driven + dt : 0;
        this._keys.style.opacity = this._driven > 9 ? '0' : '1';
        this._noteTime -= dt;
        this._note.style.opacity = this._noteTime > 0 ? '1' : '0';
    }

    destroy() {
        this.element.remove();
    }
}
