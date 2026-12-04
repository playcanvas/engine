import {
    ASPECT_AUTO,
    AppBase,
    AppOptions,
    Asset,
    AssetListLoader,
    ContainerHandler,
    DEVICETYPE_NULL,
    FILLMODE_FILL_WINDOW,
    LightComponentSystem,
    NullGraphicsDevice,
    RESOLUTION_AUTO,
    RenderComponentSystem,
    createGraphicsDevice,
    featureTextureAssets
} from 'playcanvas';

import { deviceType } from 'examples/context';

/**
 * @import { CameraComponent, LightComponent } from 'playcanvas'
 */

const canvas = /** @type {HTMLCanvasElement} */ (document.getElementById('application-canvas'));
window.focus();

// The example demonstrates loading of glb file, which contains meshes,
// lights and cameras, and switches between the cameras every 2 seconds.

const assets = {
    scene: new Asset('scene', 'container', { url: './assets/models/geometry-camera-light.glb' })
};

const gfxOptions = {
    deviceTypes: [deviceType]
};

const device =
    deviceType === DEVICETYPE_NULL ? new NullGraphicsDevice(canvas) : await createGraphicsDevice(canvas, gfxOptions);
device.maxPixelRatio = Math.min(window.devicePixelRatio, 2);

const createOptions = new AppOptions();
createOptions.graphicsDevice = device;

createOptions.features = [featureTextureAssets];

createOptions.componentSystems = [RenderComponentSystem, LightComponentSystem];
createOptions.resourceHandlers = [ContainerHandler];

const app = new AppBase(canvas);
app.init(createOptions);

// Set the canvas to fill the window and automatically change resolution to be the same as the canvas size
app.setCanvasFillMode(FILLMODE_FILL_WINDOW);
app.setCanvasResolution(RESOLUTION_AUTO);

// Ensure canvas is resized when window changes size
const resize = () => app.resizeCanvas();
window.addEventListener('resize', resize);
app.on('destroy', () => {
    window.removeEventListener('resize', resize);
});

await new Promise((resolve) => {
    new AssetListLoader(Object.values(assets), app.assets).load(resolve);
});

app.start();

/**
 * the array will store loaded cameras
 * @type {CameraComponent[]}
 */
let camerasComponents = null;

// glb lights use physical units
app.scene.physicalUnits = true;

// Create an instance using render component
const entity = assets.scene.resource.instantiateRenderEntity({});
app.root.addChild(entity);

// Find all cameras - by default they are disabled
camerasComponents = entity.findComponents('camera');
camerasComponents.forEach((component) => {
    // Set the aspect ratio to automatic to work with any window size
    component.aspectRatioMode = ASPECT_AUTO;

    // Set up exposure for physical units
    component.aperture = 4;
    component.shutter = 1 / 100;
    component.sensitivity = 500;
});

/** @type {LightComponent[]} */
const lightComponents = entity.findComponents('light');
// Enable all lights from the glb
lightComponents.forEach((component) => {
    component.enabled = true;
});

let time = 0;
let activeCamera = 0;
app.on('update', (dt) => {
    time -= dt;

    // Change the camera every few seconds
    if (time <= 0) {
        time = 2;

        // Disable current camera
        camerasComponents[activeCamera].enabled = false;

        // Activate next camera
        activeCamera = (activeCamera + 1) % camerasComponents.length;
        camerasComponents[activeCamera].enabled = true;
    }
});
