import {
    ADDRESS_CLAMP_TO_EDGE,
    AppBase,
    AppOptions,
    Asset,
    AssetListLoader,
    BLEND_NORMAL,
    Color,
    DEVICETYPE_NULL,
    Entity,
    FILLMODE_FILL_WINDOW,
    FILTER_LINEAR,
    FILTER_LINEAR_MIPMAP_LINEAR,
    ImageSky,
    KEY_ESCAPE,
    Keyboard,
    LAYERID_SKYBOX,
    Mouse,
    NullGraphicsDevice,
    PIXELFORMAT_SRGBA8,
    RESOLUTION_AUTO,
    StandardMaterial,
    TEXTURETYPE_RGBP,
    Texture,
    TouchDevice,
    Vec2,
    Vec3,
    WASMMODULE_MESHOPT,
    WasmModule,
    XRSPACE_LOCALFLOOR,
    XRTYPE_VR,
    createGraphicsDevice,
    featureBackground,
    featureGltfAssets,
    featureRender,
    featureScripts,
    featureTextureAssets,
    featureXr
} from 'playcanvas';
import { CameraControls } from 'playcanvas/scripts/esm/camera-controls.mjs';
import { XrControllers } from 'playcanvas/scripts/esm/xr/xr-controllers.mjs';

import { deviceType } from 'examples/context';

import uiCss from './ui.css';
import uiHtml from './ui.html';

/** @import { XrInputSource } from 'playcanvas' */

const canvas = /** @type {HTMLCanvasElement} */ (document.getElementById('application-canvas'));
window.focus();

// The Enter VR button and a line of status
const ui = document.createElement('div');
ui.innerHTML = uiHtml;
document.body.appendChild(ui);
const css = document.createElement('style');
css.innerHTML = uiCss;
document.head.appendChild(css);

const button = /** @type {HTMLButtonElement} */ (document.querySelector('.xr-enter'));

/**
 * @param {string} msg - The message.
 */
const message = (msg) => {
    /** @type {HTMLElement} */ (document.querySelector('.xr-message')).textContent = msg;
};

// The meshes of the Studio are meshopt compressed: the decoder loads with them
WasmModule.setConfig(WASMMODULE_MESHOPT, { url: './assets/wasm/meshopt/meshopt_decoder.mjs' });

const device =
    deviceType === DEVICETYPE_NULL
        ? new NullGraphicsDevice(canvas)
        : await createGraphicsDevice(canvas, { deviceTypes: [deviceType] });
device.maxPixelRatio = Math.min(window.devicePixelRatio, 2);

const createOptions = new AppOptions();
createOptions.graphicsDevice = device;
createOptions.mouse = new Mouse(canvas);
createOptions.touch = new TouchDevice(canvas);
createOptions.keyboard = new Keyboard(window);

createOptions.features = [
    featureTextureAssets,
    featureGltfAssets,
    featureXr,
    featureScripts,
    featureRender,
    featureBackground
];

const app = new AppBase(canvas);
app.init(createOptions);

app.setCanvasFillMode(FILLMODE_FILL_WINDOW);
app.setCanvasResolution(RESOLUTION_AUTO);

// Ensure canvas is resized when window changes size
const resize = () => app.resizeCanvas();
window.addEventListener('resize', resize);
app.on('destroy', () => {
    window.removeEventListener('resize', resize);
    ui.remove();
    css.remove();
});

const assets = {
    studio: new Asset('studio', 'gltf', { url: './assets/models/xr-studio.glb' }),
    envAtlas: new Asset(
        'env-atlas',
        'texture',
        { url: './assets/cubemaps/xr-studio-env-atlas.png' },
        { type: TEXTURETYPE_RGBP, mipmaps: false }
    )
};

await new Promise((resolve) => {
    new AssetListLoader(Object.values(assets), app.assets).load(resolve);
});

app.start();

// The lighting of the Studio is baked into its textures. The controllers are lit by the daylight
// of the Studio too: an environment captured inside it.
app.root.addChild(assets.studio.resource.instantiateRenderEntity());
const sky = new ImageSky({ envLighting: assets.envAtlas.resource });
app.scene.environment.sky = sky;
app.scene.background.sky = sky;

// In VR, the camera follows your head. With the local-floor reference space you stand on the
// floor of the Studio, facing the table and the window wall.
const camera = new Entity('Camera');
camera.addComponent('camera', {
    nearClip: 0.05,
    farClip: 30
});
// the walls hide the environment, so the camera has no need to draw it as a skybox
camera.camera.layers = camera.camera.layers.filter((id) => id !== LAYERID_SKYBOX);
app.root.addChild(camera);

// On the desktop, drag to orbit around the table. The script leaves the camera alone in VR.
camera.setPosition(0.7, 1.55, 0.35);
camera.addComponent('script');
camera.script.create(CameraControls, {
    properties: {
        focusPoint: new Vec3(0, 1.3, -1.25),
        enableFly: false,
        enablePan: false,
        pitchRange: new Vec2(-70, 5),
        zoomRange: new Vec2(1, 3.5)
    }
});

// The model of each controller, and of each hand, comes from the WebXR Input Profiles: the
// script loads the one that matches it, places it where you hold it, and moves its buttons,
// trigger and thumbstick as you use them.
const controllers = new Entity('Controllers');
controllers.addComponent('script');
controllers.script.create(XrControllers);
app.root.addChild(controllers);

// ----- The readout -----

// A panel above the table lists what each controller reports. It's drawn with the canvas 2D API,
// into a texture.
const READOUT_WIDTH = 1024;
const READOUT_HEIGHT = 640;
const readoutCanvas = document.createElement('canvas');
readoutCanvas.width = READOUT_WIDTH;
readoutCanvas.height = READOUT_HEIGHT;
const ctx = /** @type {CanvasRenderingContext2D} */ (readoutCanvas.getContext('2d'));

const readoutTexture = new Texture(device, {
    name: 'readout',
    width: READOUT_WIDTH,
    height: READOUT_HEIGHT,
    format: PIXELFORMAT_SRGBA8,
    mipmaps: true,
    minFilter: FILTER_LINEAR_MIPMAP_LINEAR,
    magFilter: FILTER_LINEAR,
    addressU: ADDRESS_CLAMP_TO_EDGE,
    addressV: ADDRESS_CLAMP_TO_EDGE
});
readoutTexture.write(readoutCanvas);

// the panel shows the canvas as it is, unlit, and see-through where the canvas is
const readoutMaterial = new StandardMaterial();
readoutMaterial.useLighting = false;
readoutMaterial.useEnvironment = false;
readoutMaterial.diffuse = Color.BLACK;
readoutMaterial.emissive = Color.WHITE;
readoutMaterial.emissiveMap = readoutTexture;
readoutMaterial.opacityMap = readoutTexture;
readoutMaterial.opacityMapChannel = 'a';
readoutMaterial.blendType = BLEND_NORMAL;
readoutMaterial.depthWrite = false;
readoutMaterial.update();

// 0.8 by 0.5 m, over the far half of the table, leaning back a little
const readout = new Entity('Readout');
readout.addComponent('render', {
    type: 'plane',
    material: readoutMaterial,
    castShadows: false
});
readout.setLocalPosition(0, 1.42, -1.42);
readout.setLocalEulerAngles(80, 0, 0);
readout.setLocalScale(0.8, 1, 0.5);
app.root.addChild(readout);

const FONT = "'Helvetica Neue', Roboto, Arial, sans-serif";
const MONO = "ui-monospace, Menlo, 'Roboto Mono', monospace";
const WHITE = '#f5f4f1';
const DIM = 'rgba(245, 244, 241, 0.5)';
const TRACK = 'rgba(245, 244, 241, 0.14)';
const ORANGE = '#ff6600';

const COLUMN_WIDTH = 444;
const COLUMN_X = [44, 536];

// Where the WebXR Input Profiles keep a profile for each controller, as XrControllers does
const PROFILES_URL = 'https://cdn.jsdelivr.net/npm/@webxr-input-profiles/assets/dist/profiles';

/**
 * A button, trigger, thumbstick or touchpad of a controller, and where the gamepad of the
 * controller reports it.
 *
 * @typedef {object} Row
 * @property {string} name - What the profile calls it.
 * @property {number} [button] - Its index in the buttons of the gamepad.
 * @property {number} [xAxis] - The index of its x axis in the axes of the gamepad.
 * @property {number} [yAxis] - The index of its y axis in the axes of the gamepad.
 */

/**
 * What the readout knows of an input source: its profile, the rows to list and the state of its
 * haptics.
 *
 * @typedef {object} Source
 * @property {string} profileId - The profile that describes it, or its first one while that loads.
 * @property {Row[]|null} rows - Its rows. Null until its profile loads, or for one with no profile.
 * @property {boolean[]} pressed - Which of its buttons were pressed in the last frame.
 * @property {number} nextPulse - When its trigger can pulse again, in seconds.
 */

/** @type {Map<XrInputSource, Source>} */
const sources = new Map();

/**
 * Turns the name of a component in a profile into a label: 'xr-standard-trigger' into 'Trigger'
 * and 'a-button' into 'A'.
 *
 * @param {string} id - The name of the component.
 * @returns {string} The label.
 */
const labelOf = (id) => {
    const name = id.replace('xr-standard-', '').replace('-button', '').replace(/-/g, ' ');
    return name.charAt(0).toUpperCase() + name.slice(1);
};

/**
 * Loads the rows of an input source from the first of its profiles that the repository has. The
 * gamepad of a controller only gives numbered buttons and axes: its profile says which is which.
 *
 * @param {XrInputSource} inputSource - The input source.
 * @param {number} [index] - The profile to try, among those of the input source.
 * @returns {Promise<{ profileId: string, rows: Row[] }|null>} Its profile and rows, or null.
 */
const loadRows = async (inputSource, index = 0) => {
    const profileId = inputSource.profiles[index];
    if (!profileId) return null;

    const profile = await fetch(`${PROFILES_URL}/${profileId}/profile.json`)
        .then((response) => (response.ok ? response.json() : null))
        .catch(() => null);
    const layout = profile?.layouts[inputSource.handedness];
    if (!layout) return loadRows(inputSource, index + 1);

    /** @type {Row[]} */
    const rows = Object.entries(layout.components).map(([id, component]) => ({
        name: labelOf(id),
        ...component.gamepadIndices
    }));
    rows.sort((a, b) => (a.button ?? a.xAxis ?? 0) - (b.button ?? b.xAxis ?? 0));
    return { profileId, rows };
};

/**
 * Makes rows for a gamepad that no profile describes: each button by its number, and its axes in
 * pairs.
 *
 * @param {Gamepad} gamepad - The gamepad.
 * @returns {Row[]} The rows.
 */
const rowsOfGamepad = (gamepad) => {
    /** @type {Row[]} */
    const rows = gamepad.buttons.map((b, i) => ({ name: `Button ${i}`, button: i }));
    for (let i = 0; i + 1 < gamepad.axes.length; i += 2) {
        rows.push({ name: `Axes ${i} and ${i + 1}`, xAxis: i, yAxis: i + 1 });
    }
    return rows;
};

/**
 * @param {number} value - The value.
 * @returns {string} The value with two decimals, and a minus sign that takes the room of a digit.
 */
const format = (value) => (value < -0.005 ? '−' : '') + Math.abs(value).toFixed(2);

/**
 * Draws a row: a dot for its state (a ring at rest, white when touched, orange when pressed), its
 * name, where the gamepad reports it, and its value as a bar, or as a dot in a circle for a
 * thumbstick or a touchpad.
 *
 * @param {Row} row - The row.
 * @param {Gamepad} gamepad - The gamepad that reports it.
 * @param {number} x - The left of its column.
 * @param {number} y - The baseline of its name.
 * @returns {number} Its height.
 */
const drawRow = (row, gamepad, x, y) => {
    const b = row.button !== undefined ? gamepad.buttons[row.button] : undefined;
    const axes = row.xAxis !== undefined && row.yAxis !== undefined;
    const color = b?.pressed ? ORANGE : b?.touched ? WHITE : null;

    // the state
    ctx.beginPath();
    ctx.arc(x + 9, y - 9, 8, 0, Math.PI * 2);
    if (color) {
        ctx.fillStyle = color;
        ctx.fill();
    } else {
        ctx.strokeStyle = DIM;
        ctx.lineWidth = 2;
        ctx.stroke();
    }

    // the name, and where the gamepad reports it
    ctx.textAlign = 'left';
    ctx.fillStyle = WHITE;
    ctx.font = `500 26px ${FONT}`;
    ctx.fillText(row.name, x + 30, y);
    ctx.fillStyle = DIM;
    ctx.font = `18px ${MONO}`;
    if (b) {
        ctx.fillText(`buttons[${row.button}]`, x + 188, y);
    }
    if (axes) {
        ctx.fillText(`axes[${row.xAxis}], [${row.yAxis}]`, x + 188, b ? y + 30 : y);
    }

    ctx.textAlign = 'right';
    ctx.font = `22px ${FONT}`;
    if (axes) {
        // the stick in its circle, forward up
        const ax = gamepad.axes[row.xAxis] ?? 0;
        const ay = gamepad.axes[row.yAxis] ?? 0;
        const cx = x + 334;
        const cy = y + 18;
        const r = 34;
        ctx.strokeStyle = TRACK;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.moveTo(cx - r, cy);
        ctx.lineTo(cx + r, cy);
        ctx.moveTo(cx, cy - r);
        ctx.lineTo(cx, cy + r);
        ctx.stroke();
        ctx.fillStyle = color ?? DIM;
        ctx.beginPath();
        ctx.arc(cx + Math.max(-1, Math.min(1, ax)) * r, cy + Math.max(-1, Math.min(1, ay)) * r, 8, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = WHITE;
        ctx.fillText(`x ${format(ax)}`, x + COLUMN_WIDTH, y);
        ctx.fillText(`y ${format(ay)}`, x + COLUMN_WIDTH, y + 30);
        return 96;
    }

    // the value of a button as a bar
    const value = b?.value ?? 0;
    ctx.fillStyle = TRACK;
    ctx.beginPath();
    ctx.roundRect(x + 300, y - 15, 72, 12, 6);
    ctx.fill();
    if (value > 0) {
        ctx.fillStyle = color ?? WHITE;
        ctx.beginPath();
        ctx.roundRect(x + 300, y - 15, Math.max(12, 72 * Math.min(1, value)), 12, 6);
        ctx.fill();
    }
    ctx.fillStyle = WHITE;
    ctx.fillText(format(value), x + COLUMN_WIDTH, y);
    return 52;
};

/**
 * Draws the column of one hand: what it holds, its profile, its rows, and whether it can pulse.
 *
 * @param {string} side - 'Left' or 'Right'.
 * @param {XrInputSource|undefined} inputSource - The input source in that hand, if any.
 * @param {number} x - The left of the column.
 */
const drawColumn = (side, inputSource, x) => {
    ctx.textAlign = 'left';
    ctx.fillStyle = WHITE;
    ctx.font = `600 34px ${FONT}`;

    if (!inputSource) {
        ctx.fillText(side, x, 84);
        ctx.fillStyle = DIM;
        ctx.font = `24px ${FONT}`;
        ctx.fillText(`Pick up your ${side.toLowerCase()} controller`, x, 140);
        return;
    }

    ctx.fillText(`${side} ${inputSource.hand ? 'hand' : 'controller'}`, x, 84);
    const source = sources.get(inputSource);
    ctx.fillStyle = DIM;
    ctx.font = `20px ${MONO}`;
    ctx.fillText(source?.profileId ?? inputSource.profiles[0] ?? '', x, 118);

    const gamepad = inputSource.gamepad;
    if (!gamepad) {
        ctx.font = `24px ${FONT}`;
        ctx.fillText('No buttons. A pinch is its select.', x, 180);
        return;
    }

    let y = 180;
    for (const row of source?.rows ?? rowsOfGamepad(gamepad)) {
        if (y > READOUT_HEIGHT - 80) break;
        y += drawRow(row, gamepad, x, y);
    }

    ctx.textAlign = 'left';
    ctx.fillStyle = DIM;
    ctx.font = `20px ${FONT}`;
    // a hand reports a gamepad too, whose trigger a pinch presses
    const footer = inputSource.hand
        ? 'A pinch presses the trigger of a hand'
        : gamepad.hapticActuators?.length
          ? 'Pull the trigger or press a button to feel it'
          : 'No haptics';
    ctx.fillText(footer, x, READOUT_HEIGHT - 32);
};

/**
 * @param {string} handedness - 'left' or 'right'.
 * @returns {XrInputSource|undefined} The input source in that hand: the last to arrive.
 */
const sourceIn = (handedness) => {
    const inputSources = app.xr.input.inputSources;
    for (let i = inputSources.length - 1; i >= 0; i--) {
        if (inputSources[i].handedness === handedness) return inputSources[i];
    }
    return undefined;
};

const drawReadout = () => {
    ctx.clearRect(0, 0, READOUT_WIDTH, READOUT_HEIGHT);

    ctx.fillStyle = 'rgba(24, 26, 31, 0.92)';
    ctx.beginPath();
    ctx.roundRect(0, 0, READOUT_WIDTH, READOUT_HEIGHT, 32);
    ctx.fill();

    ctx.fillStyle = TRACK;
    ctx.fillRect(READOUT_WIDTH / 2 - 1, 48, 2, READOUT_HEIGHT - 96);

    const active = app.xr.active;
    drawColumn('Left', active ? sourceIn('left') : undefined, COLUMN_X[0]);
    drawColumn('Right', active ? sourceIn('right') : undefined, COLUMN_X[1]);

    readoutTexture.write(readoutCanvas);
};

// The readout is drawn again only when something on it changes: these are the values it shows
const shown = new Float32Array(256);
const seen = new Float32Array(256);
let layoutChanged = true;

/**
 * @returns {boolean} Whether a value on the readout changed since it was drawn.
 */
const readoutChanged = () => {
    let n = 0;
    for (const inputSource of app.xr.input.inputSources) {
        const gamepad = inputSource.gamepad;
        if (!gamepad) continue;
        for (let i = 0; i < gamepad.buttons.length && n + 2 <= seen.length; i++) {
            const b = gamepad.buttons[i];
            seen[n++] = Math.round(b.value * 100);
            seen[n++] = b.pressed ? 2 : b.touched ? 1 : 0;
        }
        for (let i = 0; i < gamepad.axes.length && n < seen.length; i++) {
            seen[n++] = Math.round(gamepad.axes[i] * 100);
        }
    }

    let changed = layoutChanged;
    for (let i = 0; i < n; i++) {
        if (seen[i] !== shown[i]) {
            changed = true;
            shown[i] = seen[i];
        }
    }
    layoutChanged = false;
    return changed;
};

// ----- Haptics -----

/**
 * The trigger rumbles as hard as it is pulled, and the other buttons tick as they go down.
 *
 * @param {XrInputSource} inputSource - The input source.
 * @param {Source} source - What the readout knows of it.
 * @param {number} time - The time, in seconds.
 */
const pulse = (inputSource, source, time) => {
    const gamepad = inputSource.gamepad;
    const actuator = gamepad?.hapticActuators?.[0];
    if (typeof actuator?.pulse !== 'function') return;

    // the xr-standard mapping puts the trigger first
    const trigger = gamepad.buttons[0]?.value ?? 0;
    if (trigger > 0.05 && time >= source.nextPulse) {
        actuator.pulse(trigger, 60);
        source.nextPulse = time + 0.05;
    }

    for (const row of source.rows ?? []) {
        if (row.button === undefined || row.button === 0) continue;
        const pressed = !!gamepad.buttons[row.button]?.pressed;
        if (pressed && !source.pressed[row.button]) {
            actuator.pulse(0.6, 30);
        }
        source.pressed[row.button] = pressed;
    }
};

// ----- Input sources -----

app.xr.input.on('add', (/** @type {XrInputSource} */ inputSource) => {
    /** @type {Source} */
    const source = { profileId: inputSource.profiles[0] ?? '', rows: null, pressed: [], nextPulse: 0 };
    sources.set(inputSource, source);
    layoutChanged = true;

    loadRows(inputSource).then((result) => {
        if (result) {
            source.profileId = result.profileId;
            source.rows = result.rows;
            layoutChanged = true;
        }
    });
});

app.xr.input.on('remove', (/** @type {XrInputSource} */ inputSource) => {
    sources.delete(inputSource);
    layoutChanged = true;
});

let time = 0;
app.on('update', (dt) => {
    time += dt;

    if (app.xr.active) {
        for (const [inputSource, source] of sources) {
            pulse(inputSource, source, time);
        }
    }

    if (readoutChanged()) {
        drawReadout();
    }
});

// ----- The session -----

if (app.xr.supported) {
    const available = () => app.xr.isAvailable(XRTYPE_VR);
    const update = () => {
        button.disabled = !available();
        message(available() ? '' : 'Immersive VR is not available. Open this page in the browser of a VR headset.');
    };

    // a browser can find out that VR is available after the page loads, or later stop offering it
    app.xr.on(`available:${XRTYPE_VR}`, update);
    update();

    button.addEventListener('click', () => {
        if (!available()) return;
        camera.camera.startXr(XRTYPE_VR, XRSPACE_LOCALFLOOR, {
            callback: (err) => {
                if (err) message(`Immersive VR failed to start: ${err.message}`);
            }
        });
    });

    app.xr.on('start', () => {
        button.hidden = true;
        layoutChanged = true;
    });
    app.xr.on('end', () => {
        button.hidden = false;
        sources.clear();
        layoutChanged = true;
    });

    // Escape ends the session, where the browser lets the page see the key
    app.keyboard.on('keydown', (evt) => {
        if (evt.key === KEY_ESCAPE && app.xr.active) {
            app.xr.end();
        }
    });
} else {
    message('This browser does not support WebXR.');
}
