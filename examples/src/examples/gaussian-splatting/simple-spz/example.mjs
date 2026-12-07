// @config
//
// Basic example showing a Gaussian Splat loaded from an spz file (https://github.com/nianticlabs/spz).
// The spz parser is not part of the engine - it is registered with the gsplat resource handler by
// the application.

import {
    AppBase,
    AppOptions,
    Asset,
    AssetListLoader,
    Color,
    DEVICETYPE_NULL,
    Entity,
    FILLMODE_FILL_WINDOW,
    Mouse,
    NullGraphicsDevice,
    RESOLUTION_AUTO,
    RenderComponentSystem,
    ScriptComponentSystem,
    ScriptHandler,
    TONEMAP_ACES,
    TouchDevice,
    Vec2,
    Vec3,
    WasmModule,
    createGraphicsDevice,
    featureGltfAssets,
    featureGsplat,
    featureTextureAssets
} from 'playcanvas';
import { CameraControls } from 'playcanvas/scripts/esm/camera-controls.mjs';
import { SpzParser } from 'playcanvas/scripts/esm/parsers/spz-parser.mjs';

import { deviceType } from 'examples/context';

const canvas = /** @type {HTMLCanvasElement} */ (document.getElementById('application-canvas'));
window.focus();

// Set up the ZSTD decompression module, used by the spz parser
WasmModule.setConfig('ZstdDecoderModule', {
    glueUrl: './assets/wasm/zstd/zstd.wasm.js',
    wasmUrl: './assets/wasm/zstd/zstd.wasm.wasm'
});

const gfxOptions = {
    deviceTypes: [deviceType],

    // Disable antialiasing as gaussian splats do not benefit from it and it's expensive
    antialias: false
};

const device =
    deviceType === DEVICETYPE_NULL ? new NullGraphicsDevice(canvas) : await createGraphicsDevice(canvas, gfxOptions);
device.maxPixelRatio = Math.min(window.devicePixelRatio, 2);

const createOptions = new AppOptions();
createOptions.graphicsDevice = device;
createOptions.mouse = new Mouse(document.body);
createOptions.touch = new TouchDevice(document.body);

createOptions.features = [featureTextureAssets, featureGltfAssets, featureGsplat];

createOptions.componentSystems = [RenderComponentSystem, ScriptComponentSystem];
createOptions.resourceHandlers = [ScriptHandler];

const app = new AppBase(canvas);
app.init(createOptions);

// Register the spz parser with the gsplat resource handler
const gsplatHandler = /** @type {import('playcanvas').GSplatHandler} */ (app.loader.getHandler('gsplat'));
gsplatHandler.addParser(new SpzParser(app));

// Set the canvas to fill the window and automatically change resolution to be the same as the canvas size
app.setCanvasFillMode(FILLMODE_FILL_WINDOW);
app.setCanvasResolution(RESOLUTION_AUTO);

// Ensure canvas is resized when window changes size
const resize = () => app.resizeCanvas();
window.addEventListener('resize', resize);
app.on('destroy', () => {
    window.removeEventListener('resize', resize);
});

const assets = {
    biker: new Asset('gsplat', 'gsplat', { url: './assets/splats/biker.spz' })
};

await new Promise((resolve) => {
    new AssetListLoader(Object.values(assets), app.assets).load(resolve);
});

app.start();

// Note: unlike ply files, the spz file stores the splat data in the RUB coordinate system
// (y-up), so no flip rotation is needed here
const biker = new Entity('biker');
biker.addComponent('gsplat', {
    asset: assets.biker
});
app.root.addChild(biker);

const ORBIT_PIVOT = new Vec3().copy(biker.getPosition());
ORBIT_PIVOT.y += 1;
const ORBIT_DISTANCE = 6;
const ORBIT_INITIAL_YAW = 32;
const ORBIT_INITIAL_PITCH = -10;

// Create an Entity with a camera component
const camera = new Entity();
camera.addComponent('camera', {
    clearColor: new Color(0.2, 0.2, 0.2),
    toneMapping: TONEMAP_ACES
});
app.root.addChild(camera);

camera.addComponent('script');
// place the camera at the initial yaw, pitch and distance around the pivot
camera.setLocalEulerAngles(ORBIT_INITIAL_PITCH, ORBIT_INITIAL_YAW, 0);
camera.setLocalPosition(camera.forward.clone().mulScalar(-ORBIT_DISTANCE).add(ORBIT_PIVOT));
camera.script.create(CameraControls, {
    properties: {
        enableFly: false,
        focusPoint: ORBIT_PIVOT,
        pitchRange: new Vec2(-90, 90),
        zoomRange: new Vec2(0.01, 60)
    }
});
