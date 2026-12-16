import {
    AppBase,
    AppOptions,
    Color,
    DEVICETYPE_NULL,
    Entity,
    FILLMODE_FILL_WINDOW,
    NullGraphicsDevice,
    RESOLUTION_AUTO,
    createGraphicsDevice,
    featureDefaultMaterial,
    featureGltfAssets,
    featureLights,
    featureRender,
    featureTextureAssets
} from 'playcanvas';

import { deviceType } from 'examples/context';

const canvas = /** @type {HTMLCanvasElement} */ (document.getElementById('application-canvas'));
window.focus();

const gfxOptions = {
    deviceTypes: [deviceType]
};

const device =
    deviceType === DEVICETYPE_NULL ? new NullGraphicsDevice(canvas) : await createGraphicsDevice(canvas, gfxOptions);
device.maxPixelRatio = Math.min(window.devicePixelRatio, 2);

const createOptions = new AppOptions();
createOptions.graphicsDevice = device;

// featureDefaultMaterial lights the box, which has no material of its own, with a StandardMaterial
createOptions.features = [
    featureTextureAssets,
    featureGltfAssets,
    featureLights,
    featureRender,
    featureDefaultMaterial
];

const app = new AppBase(canvas);
app.init(createOptions);
app.start();

// Set the canvas to fill the window and automatically change resolution to be the same as the canvas size
app.setCanvasFillMode(FILLMODE_FILL_WINDOW);
app.setCanvasResolution(RESOLUTION_AUTO);

// Ensure canvas is resized when window changes size
const resize = () => app.resizeCanvas();
window.addEventListener('resize', resize);
app.on('destroy', () => {
    window.removeEventListener('resize', resize);
});

// Create box entity
const box = new Entity('cube');
box.addComponent('render', {
    type: 'box'
});
app.root.addChild(box);

// Create camera entity
const camera = new Entity('camera');
camera.addComponent('camera', {
    clearColor: new Color(0.5, 0.6, 0.9)
});
app.root.addChild(camera);
camera.setPosition(0, 0, 3);

// Create directional light entity
const light = new Entity('light');
light.addComponent('light');
app.root.addChild(light);
light.setEulerAngles(-45, 0, 0);

// Rotate the box according to the delta time since the last frame
app.on('update', (/** @type {number} */ dt) => box.rotate(10 * dt, 20 * dt, 30 * dt));
