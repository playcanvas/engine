import {
    AppBase,
    AppOptions,
    Asset,
    AssetListLoader,
    Color,
    DEVICETYPE_NULL,
    Entity,
    FILLMODE_FILL_WINDOW,
    ImageSky,
    KEY_ESCAPE,
    Keyboard,
    LAYERID_SKYBOX,
    Mouse,
    NullGraphicsDevice,
    RESOLUTION_AUTO,
    TEXTURETYPE_RGBP,
    TONEMAP_NEUTRAL,
    TouchDevice,
    Vec2,
    Vec3,
    WASMMODULE_MESHOPT,
    WasmModule,
    XRSPACE_LOCALFLOOR,
    XRTYPE_AR,
    createGraphicsDevice,
    featureBackground,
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

// The Enter AR button and a line of status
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

// The meshes of the chair are meshopt compressed: the decoder loads with them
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
    chair: new Asset('chair', 'gltf', { url: './assets/models/lounge-chair.glb' }),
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

// The daylight of the Studio lights the chair from all around, turned so that its window wall is
// behind your left shoulder, lighting the front of the chair
const sky = new ImageSky({ envLighting: assets.envAtlas.resource });
app.scene.environment.sky = sky;
app.scene.environment.rotation.setFromEulerAngles(0, 150, 0);
app.scene.background.sky = sky;
app.scene.background.rotation.setFromEulerAngles(0, 150, 0);

// The chair stands on the floor 1.5 m in front of where you start, facing you. A soft contact
// shadow comes with it: a transparent square that darkens whatever floor is under it, the real
// one in AR included.
const chair = assets.chair.resource.instantiateRenderEntity();
chair.setPosition(0, 0, -1.5);
app.root.addChild(chair);

// On the desktop, the chair stands in front of a plain backdrop. In AR, the real world shows
// through wherever the clear color is transparent.
const backdrop = new Color(0.9, 0.89, 0.87);
const transparent = new Color(0, 0, 0, 0);

// In AR, the camera follows your head, relative to its parent: the root here. With the local-floor
// reference space, the origin is the floor under where you stood when the session started.
const camera = new Entity('Camera');
camera.addComponent('camera', {
    clearColor: backdrop,
    nearClip: 0.05,
    farClip: 30,
    toneMapping: TONEMAP_NEUTRAL
});

// the environment lights the chair, but neither view shows it as a sky
camera.camera.layers = camera.camera.layers.filter((id) => id !== LAYERID_SKYBOX);
app.root.addChild(camera);

// On the desktop, drag to orbit around the chair. The script leaves the camera alone in AR.
camera.setPosition(0.95, 1.08, -0.15);
camera.addComponent('script');
camera.script.create(CameraControls, {
    properties: {
        focusPoint: new Vec3(0, 0.38, -1.5),
        enableFly: false,
        enablePan: false,
        pitchRange: new Vec2(-70, -3),
        zoomRange: new Vec2(1.2, 4)
    }
});

if (app.xr.supported) {
    const available = () => app.xr.isAvailable(XRTYPE_AR);
    const update = () => {
        button.disabled = !available();
        message(
            available() ? '' : 'Immersive AR is not available. Open this page in the browser of an AR headset or phone.'
        );
    };

    // a browser can find out that AR is available after the page loads, or later stop offering it
    app.xr.on(`available:${XRTYPE_AR}`, update);
    update();

    button.addEventListener('click', () => {
        if (!available()) return;
        camera.camera.startXr(XRTYPE_AR, XRSPACE_LOCALFLOOR, {
            callback: (err) => {
                if (err) message(`Immersive AR failed to start: ${err.message}`);
            }
        });
    });

    app.xr.on('start', () => {
        button.hidden = true;
        camera.camera.clearColor = transparent;
    });
    app.xr.on('end', () => {
        button.hidden = false;
        camera.camera.clearColor = backdrop;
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
