import {
    AppBase,
    AppOptions,
    Asset,
    AssetListLoader,
    DEVICETYPE_NULL,
    Entity,
    FILLMODE_FILL_WINDOW,
    KEY_ESCAPE,
    Keyboard,
    Mouse,
    NullGraphicsDevice,
    RESOLUTION_AUTO,
    TouchDevice,
    Vec2,
    Vec3,
    WASMMODULE_MESHOPT,
    WasmModule,
    XRSPACE_LOCALFLOOR,
    XRTYPE_VR,
    createGraphicsDevice,
    featureGltfAssets,
    featureRender,
    featureScripts,
    featureTextureAssets,
    featureXr
} from 'playcanvas';
import { CameraControls } from 'playcanvas/scripts/esm/camera-controls.mjs';

import { deviceType } from 'examples/context';

import uiCss from './ui.css';
import uiHtml from './ui.html';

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

createOptions.features = [featureTextureAssets, featureGltfAssets, featureXr, featureScripts, featureRender];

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
    studio: new Asset('studio', 'container', { url: './assets/models/xr-studio.glb' })
};

await new Promise((resolve) => {
    new AssetListLoader(Object.values(assets), app.assets).load(resolve);
});

app.start();

// The Studio's lighting is baked into its textures, so the scene needs no lights
app.root.addChild(assets.studio.resource.instantiateRenderEntity());

// In VR, the camera follows your head, relative to its parent: the root here. With the local-floor
// reference space, the origin is the floor under where you stood when the session started, so you
// stand in the middle of the Studio facing the window wall, with the table in front of you.
const camera = new Entity('Camera');
camera.addComponent('camera', {
    nearClip: 0.05,
    farClip: 30
});
app.root.addChild(camera);

// On the desktop, drag to orbit around the table, within the walls. The script leaves the camera
// alone in VR.
camera.setPosition(2.1, 1.6, 1.55);
camera.addComponent('script');
camera.script.create(CameraControls, {
    properties: {
        focusPoint: new Vec3(0, 0.95, -1.1),
        enableFly: false,
        enablePan: false,
        pitchRange: new Vec2(-70, 5),
        zoomRange: new Vec2(1.5, 3.5)
    }
});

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
    });
    app.xr.on('end', () => {
        button.hidden = false;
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
