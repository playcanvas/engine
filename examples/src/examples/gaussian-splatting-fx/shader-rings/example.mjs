// @config
//
// This example demonstrates per-pixel customization of gaussian splat rendering using the
// gsplatModifyPS shader chunk. Each splat is rendered as a ring of its own color, with an
// adjustable ring width and a time based highlight pulse.

import {
    AppBase,
    AppOptions,
    Asset,
    AssetListLoader,
    Color,
    DEVICETYPE_NULL,
    Entity,
    FILLMODE_FILL_WINDOW,
    LightComponentSystem,
    Mouse,
    NullGraphicsDevice,
    Quat,
    RESOLUTION_AUTO,
    RenderComponentSystem,
    ScriptComponentSystem,
    ScriptHandler,
    TouchDevice,
    Vec2,
    Vec3,
    createGraphicsDevice,
    featureGltfAssets,
    featureGsplat,
    featureTextureAssets
} from 'playcanvas';
import { CameraControls } from 'playcanvas/scripts/esm/camera-controls.mjs';

import { data, deviceType } from 'examples/context';

import shaderGlslFrag from './shader.glsl.frag';
import shaderWgslFrag from './shader.wgsl.frag';

const canvas = /** @type {HTMLCanvasElement} */ (document.getElementById('application-canvas'));
window.focus();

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

createOptions.componentSystems = [RenderComponentSystem, LightComponentSystem, ScriptComponentSystem];
createOptions.resourceHandlers = [ScriptHandler];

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

const assets = {
    skull: new Asset('gsplat', 'gsplat', { url: './assets/splats/skull.compressed.ply' })
};

await new Promise((resolve) => {
    new AssetListLoader(Object.values(assets), app.assets).load(resolve);
});

app.start();

data.set('ringWidth', 1);
data.set('ringAlpha', 0.25);

// Update spherical harmonics colors every degree of camera movement
app.scene.gsplat.colorUpdateAngle = 1;

// Apply the custom fragment chunk to the scene-wide gsplat material
const material = app.scene.gsplat.material;
material.getShaderChunks('glsl').set('gsplatModifyPS', shaderGlslFrag);
material.getShaderChunks('wgsl').set('gsplatModifyPS', shaderWgslFrag);
material.update();

// Create skull gsplat
const skull = new Entity('skull');
skull.addComponent('gsplat', {
    asset: assets.skull
});
skull.setLocalEulerAngles(180, 90, 0);
skull.setLocalScale(0.7, 0.7, 0.7);
app.root.addChild(skull);

// Create an Entity with a camera component
const camera = new Entity();
camera.addComponent('camera', {
    clearColor: Color.BLACK,
    fov: 80
});
app.root.addChild(camera);

// Add orbit camera script with a mouse and a touch support
camera.addComponent('script');
// place the camera at the initial yaw, pitch and distance around the pivot
const orbitPivot = new Vec3(0, 0.9, -0.28);
camera.setLocalEulerAngles(-28, 88, 0);
camera.setLocalPosition(camera.forward.clone().mulScalar(-0.9).add(orbitPivot));
const cameraControls = /** @type {CameraControls} */ (
    camera.script?.create(CameraControls, {
        properties: {
            enableFly: false,
            focusPoint: orbitPivot,
            pitchRange: new Vec2(-90, 90),
            zoomRange: new Vec2(0.01, 6)
        }
    })
);

// Auto-rotate camera when idle
let autoRotateEnabled = true;
let lastInteractionTime = 0;
const autoRotateDelay = 2; // seconds of inactivity before auto-rotate resumes
const autoRotateSpeed = 10; // degrees per second
const autoRotation = new Quat();
const autoRotateFocus = new Vec3();
const autoRotateOffset = new Vec3();

// Detect user interaction (click/touch only, not mouse movement)
const onUserInteraction = () => {
    autoRotateEnabled = false;
    lastInteractionTime = Date.now();
};

// Listen for click and touch events only
if (app.mouse) {
    app.mouse.on('mousedown', onUserInteraction);
    app.mouse.on('mousewheel', onUserInteraction);
}
if (app.touch) {
    app.touch.on('touchstart', onUserInteraction);
}

let time = 0;
app.on('update', (dt) => {
    time += dt;

    // Drive the shader uniforms
    material.setParameter('uRingWidth', data.get('ringWidth'));
    material.setParameter('uRingAlpha', data.get('ringAlpha'));
    material.setParameter('uTime', time);
    material.update();

    // Re-enable auto-rotate after delay
    if (!autoRotateEnabled && (Date.now() - lastInteractionTime) / 1000 > autoRotateDelay) {
        autoRotateEnabled = true;
    }

    // Apply auto-rotation
    if (autoRotateEnabled) {
        autoRotateFocus.copy(cameraControls.focusPoint);
        autoRotateOffset.sub2(camera.getPosition(), autoRotateFocus);
        autoRotation.setFromEulerAngles(0, autoRotateSpeed * dt, 0).transformVector(autoRotateOffset, autoRotateOffset);
        camera.setPosition(autoRotateOffset.add(autoRotateFocus));
        cameraControls.focusPoint = autoRotateFocus;
    }
});
