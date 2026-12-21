// @config
//
// The PCF Vogel shadow filter samples a disk rotated per pixel, giving soft shadow edges with fine
// noise instead of banding. With TAA the rotation changes every frame and the noise resolves.

import {
    AppBase,
    AppOptions,
    CULLFACE_NONE,
    CameraFrame,
    Color,
    DEVICETYPE_NULL,
    DynamicSkyEffect,
    Entity,
    FILLMODE_FILL_WINDOW,
    MeshInstance,
    Mouse,
    NullGraphicsDevice,
    RESOLUTION_AUTO,
    SHADOW_PCF_VOGEL_32F,
    StandardMaterial,
    TONEMAP_NEUTRAL,
    TouchDevice,
    Vec2,
    Vec3,
    createGraphicsDevice,
    featureBackground,
    featureLights,
    featureRender,
    featureScripts
} from 'playcanvas';
import { CameraControls } from 'playcanvas/scripts/esm/camera-controls.mjs';

import { data, deviceType } from 'examples/context';

import { PalmTreeGenerator } from './palm-trees.mjs';

const canvas = /** @type {HTMLCanvasElement} */ (document.getElementById('application-canvas'));
window.focus();

const device =
    deviceType === DEVICETYPE_NULL
        ? new NullGraphicsDevice(canvas)
        : await createGraphicsDevice(canvas, { deviceTypes: [deviceType] });
device.maxPixelRatio = Math.min(window.devicePixelRatio, 2);

const createOptions = new AppOptions();
createOptions.graphicsDevice = device;
createOptions.mouse = new Mouse(document.body);
createOptions.touch = new TouchDevice(document.body);
createOptions.features = [featureLights, featureScripts, featureRender, featureBackground];

const app = new AppBase(canvas);
app.init(createOptions);
app.setCanvasFillMode(FILLMODE_FILL_WINDOW);
app.setCanvasResolution(RESOLUTION_AUTO);

const resize = () => app.resizeCanvas();
window.addEventListener('resize', resize);
app.on('destroy', () => {
    window.removeEventListener('resize', resize);
});

app.start();

// ------ Palm trees ------

const leafMaterial = new StandardMaterial();
leafMaterial.diffuse = new Color(0.16, 0.38, 0.1);
leafMaterial.roughness = 0.6;
leafMaterial.useMetalness = true;
leafMaterial.cull = CULLFACE_NONE;
leafMaterial.twoSidedLighting = true;
leafMaterial.update();

const trunkMaterial = new StandardMaterial();
trunkMaterial.diffuse = new Color(0.42, 0.33, 0.24);
trunkMaterial.roughness = 0.8;
trunkMaterial.useMetalness = true;
trunkMaterial.update();

const groundMaterial = new StandardMaterial();
groundMaterial.diffuse = new Color(0.82, 0.74, 0.58);
groundMaterial.roughness = 0.9;
groundMaterial.useMetalness = true;
groundMaterial.update();

// a few palm tree variants, placed many times with a random rotation and scale
const generator = new PalmTreeGenerator(device, 1234);
const variants = [];
for (let i = 0; i < 8; i++) {
    variants.push(generator.build());
}

/** @type {{ crown: Entity, phase: number, speed: number }[]} */
const crowns = [];

const addPalm = (x, z) => {
    const variant = variants[Math.floor(generator.random() * variants.length)];

    const palm = new Entity('Palm');
    palm.setLocalPosition(x, 0, z);
    palm.setLocalEulerAngles(0, generator.range(0, 360), 0);
    const scale = generator.range(0.85, 1.15);
    palm.setLocalScale(scale, scale, scale);
    palm.addComponent('render', {
        meshInstances: [new MeshInstance(variant.trunk, trunkMaterial)]
    });
    app.root.addChild(palm);

    // the crown at the top of the trunk, which sways
    const crown = new Entity('Crown');
    crown.setLocalPosition(variant.top);
    crown.addComponent('render', {
        meshInstances: [new MeshInstance(variant.crown, leafMaterial)]
    });
    palm.addChild(crown);
    crowns.push({ crown, phase: generator.range(0, Math.PI * 2), speed: generator.range(0.7, 1.1) });
};

// rings of palm trees around the camera, which stands in a clearing in the middle
const rings = [
    { radius: 6, count: 7 },
    { radius: 11, count: 11 },
    { radius: 17, count: 15 }
];
for (const { radius, count } of rings) {
    for (let i = 0; i < count; i++) {
        const angle = ((i + generator.range(-0.3, 0.3)) / count) * Math.PI * 2;
        const r = radius + generator.range(-1.5, 1.5);
        addPalm(Math.cos(angle) * r, Math.sin(angle) * r);
    }
}

const ground = new Entity('Ground');
ground.addComponent('render', { type: 'plane', material: groundMaterial, castShadows: false });
ground.setLocalScale(400, 1, 400);
app.root.addChild(ground);

// ------ Camera ------

const camera = new Entity('Camera');
camera.addComponent('camera', {
    fov: 60,
    farClip: 2000
});
camera.setLocalPosition(-1.657, 2.404, -1.064);
app.root.addChild(camera);

camera.addComponent('script');
const cameraControls = /** @type {CameraControls} */ (camera.script.create(CameraControls));
cameraControls.focusPoint = new Vec3(0, 2, 0);
cameraControls.pitchRange = new Vec2(-89, 89);
cameraControls.zoomRange = new Vec2(0.5, 40);

const cameraFrame = new CameraFrame(app, camera.camera);
cameraFrame.rendering.toneMapping = TONEMAP_NEUTRAL;
cameraFrame.rendering.sharpness = 0.5;

// ------ Sun and sky ------

// the dynamic sky sets the direction, color and intensity of the sun. Four cascades keep the
// shadows of the thin leaflets sharp close to the camera
const sun = new Entity('Sun');
sun.addComponent('light', {
    type: 'directional',
    castShadows: true,
    shadowDistance: 40,

    // dither between the cascades over the last 10% of each, hiding the seams between them
    cascadeBlend: 0.1
});
app.root.addChild(sun);

const sky = new DynamicSkyEffect(device);
sky.light = sun.light;
cameraFrame.addEffect(sky);
cameraFrame.update();

// ------ Settings ------

data.set('data', {
    shadow: {
        type: SHADOW_PCF_VOGEL_32F,
        resolution: 2048,
        cascades: 4,
        samples: 8,
        radius: 4
    },
    sun: {
        elevation: 37,
        azimuth: 35,
        animate: false
    },
    scene: {
        taa: true,
        sway: true
    }
});

// ------ Update ------

let time = 0;
app.on('update', (/** @type {number} */ dt) => {
    const light = sun.light;
    light.shadowType = data.get('data.shadow.type');
    light.shadowResolution = data.get('data.shadow.resolution');
    light.numCascades = data.get('data.shadow.cascades');
    light.shadowSamples = data.get('data.shadow.samples');
    light.shadowFilterRadius = data.get('data.shadow.radius');

    // the sun circles the sky when animated
    if (data.get('data.sun.animate')) {
        data.set('data.sun.azimuth', (data.get('data.sun.azimuth') + dt * 5) % 360);
    }
    sky.elevation = data.get('data.sun.elevation');
    sky.azimuth = data.get('data.sun.azimuth');

    cameraFrame.taa.enabled = data.get('data.scene.taa');
    cameraFrame.update();

    // the crowns sway gently in the wind
    if (data.get('data.scene.sway')) {
        time += dt;
    }
    for (const { crown, phase, speed } of crowns) {
        const t = time * speed + phase;
        crown.setLocalEulerAngles(2.5 * Math.sin(t * 1.3), 4 * Math.sin(t * 0.37), 3 * Math.sin(t));
    }
});
