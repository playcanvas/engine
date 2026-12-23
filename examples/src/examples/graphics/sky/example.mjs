// @config
//
// @credit
// title: Wide Street 02
// author: Poly Haven
// source: https://polyhaven.com/a/wide_street_02
// license: CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/)
//
// @credit
// title: Small Empty Room 2
// author: Poly Haven
// source: https://polyhaven.com/a/small_empty_room_2
// license: CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/)

import {
    AppBase,
    AppOptions,
    Asset,
    AssetListLoader,
    CameraFrame,
    DEVICETYPE_NULL,
    DISPLAYFORMAT_HDR,
    Entity,
    EnvLightingGenerator,
    FILLMODE_FILL_WINDOW,
    GAMMA_SRGB,
    ImageSky,
    Mat4,
    Mouse,
    NullGraphicsDevice,
    OrientedBox,
    RESOLUTION_AUTO,
    SKYTYPE_BOX,
    SKYTYPE_DOME,
    SKYTYPE_INFINITE,
    TONEMAP_ACES,
    TONEMAP_NONE,
    TouchDevice,
    Vec2,
    Vec3,
    createGraphicsDevice,
    featureBackground,
    featureGltfAssets,
    featureRender,
    featureScripts,
    featureTextureAssets
} from 'playcanvas';
import { CameraControls } from 'playcanvas/scripts/esm/camera-controls.mjs';

import { data, deviceType } from 'examples/context';

/**
 * @import { Texture } from 'playcanvas'
 */

const canvas = /** @type {HTMLCanvasElement} */ (document.getElementById('application-canvas'));
window.focus();

const assets = {
    statue: new Asset('statue', 'gltf', { url: './assets/models/statue.glb' }),
    hdri_street: new Asset('hdri', 'texture', { url: './assets/hdri/wide-street.hdr' }),
    hdri_room: new Asset('hdri', 'texture', { url: './assets/hdri/empty-room.hdr' })
};

const gfxOptions = {
    deviceTypes: [deviceType],

    // Enable HDR rendering if supported
    displayFormat: DISPLAYFORMAT_HDR
};

const device =
    deviceType === DEVICETYPE_NULL ? new NullGraphicsDevice(canvas) : await createGraphicsDevice(canvas, gfxOptions);
device.maxPixelRatio = Math.min(window.devicePixelRatio, 2);

const createOptions = new AppOptions();
createOptions.graphicsDevice = device;
createOptions.mouse = new Mouse(document.body);
createOptions.touch = new TouchDevice(document.body);

createOptions.features = [featureTextureAssets, featureGltfAssets, featureScripts, featureRender, featureBackground];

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

// Add an instance of the statue
const statueEntity = assets.statue.resource.instantiateRenderEntity();
app.root.addChild(statueEntity);

// Create an Entity with a camera component
const cameraEntity = new Entity();
cameraEntity.addComponent('camera', {
    farClip: 500,
    fov: 60,

    // If the device renders in HDR mode, disable tone mapping to output HDR values without any processing
    toneMapping: device.isHdr ? TONEMAP_NONE : TONEMAP_ACES,
    gammaCorrection: GAMMA_SRGB
});

// Position the camera in the world
cameraEntity.setLocalPosition(-4, 5, 22);

// Add camera controls
cameraEntity.addComponent('script');
cameraEntity.script.create(CameraControls, {
    properties: {
        enableFly: false,
        focusPoint: new Vec3(0.17, 7.52, 0.02),
        pitchRange: new Vec2(-90, 90),
        zoomRange: new Vec2(0.01, 500)
    }
});
app.root.addChild(cameraEntity);

// ------ Custom render passes set up ------
const cameraFrame = new CameraFrame(app, cameraEntity.camera);
cameraFrame.update();

// Sky presets. A dome or a box has a size, the position of the middle of its floor, and the height
// above the floor the sky was captured from.
const presetStreetDome = {
    skybox: {
        preset: 'Street Dome',
        type: SKYTYPE_DOME,
        size: [200, 110, 200],
        position: [0, 0, 0],
        tripodHeight: 10,
        exposure: 0.7,
        rotation: 0
    }
};

const presetStreetInfinite = {
    skybox: {
        preset: 'Street Infinite',
        type: SKYTYPE_INFINITE,
        size: [1, 1, 1],
        position: [0, 0, 0],
        tripodHeight: 0,
        exposure: 0.7,
        rotation: 0
    }
};

const presetRoom = {
    skybox: {
        preset: 'Room',
        type: SKYTYPE_BOX,
        size: [44, 24, 28],
        position: [0, 0, 0],
        tripodHeight: 14.4,
        exposure: 0.7,
        rotation: 50
    }
};

// The sky of each hdri, created once: a high resolution cubemap to draw, and the lighting, which would
// also be drawn, in a low resolution, without the cubemap
const createSky = (/** @type {Texture} */ source) =>
    new ImageSky({
        envLighting: EnvLightingGenerator.createLighting(app.graphicsDevice, { source }),
        skyCubemap: EnvLightingGenerator.createSkyCubemap(source)
    });
const streetSky = createSky(assets.hdri_street.resource);
const roomSky = createSky(assets.hdri_room.resource);

const { environment, background } = app.scene;
const applySky = (/** @type {ImageSky} */ sky) => {
    environment.sky = sky;
    background.sky = sky;
};

// When UI value changes, update the sky
data.on('*:set', (/** @type {string} */ path, value) => {
    const pathArray = path.split('.');

    if (pathArray[2] === 'preset' && pathArray.length === 3) {
        // Apply preset
        if (data.get('data.skybox.preset') === value) {
            // Apply the preset to the sky settings only, keeping the other settings
            const preset =
                value === 'Room' ? presetRoom : value === 'Street Dome' ? presetStreetDome : presetStreetInfinite;
            data.set('data.skybox', preset.skybox);

            applySky(value === 'Room' ? roomSky : streetSky);
        }
    } else {
        // Apply individual settings
        const halfExtents = new Vec3(data.get('data.skybox.size') ?? [1, 1, 1]).mulScalar(0.5);
        const position = new Vec3(data.get('data.skybox.position') ?? [0, 0, 0]);
        background.projection = data.get('data.skybox.type');
        background.projectionBox = new OrientedBox(
            new Mat4().setTranslate(position.x, position.y + halfExtents.y, position.z),
            halfExtents
        );
        background.center = new Vec3(0, (data.get('data.skybox.tripodHeight') ?? 0) / halfExtents.y - 1, 0);

        environment.rotation.setFromEulerAngles(0, data.get('data.skybox.rotation'), 0);
        background.rotation.setFromEulerAngles(0, data.get('data.skybox.rotation'), 0);
        app.scene.exposure = data.get('data.skybox.exposure');

        // ColorEnhance
        cameraFrame.colorEnhance.enabled = data.get('data.colorEnhance.enabled');
        cameraFrame.colorEnhance.shadows = data.get('data.colorEnhance.shadows');
        cameraFrame.colorEnhance.highlights = data.get('data.colorEnhance.highlights');
        cameraFrame.colorEnhance.midtones = data.get('data.colorEnhance.midtones');
        cameraFrame.colorEnhance.vibrance = data.get('data.colorEnhance.vibrance');
        cameraFrame.colorEnhance.dehaze = data.get('data.colorEnhance.dehaze');
        cameraFrame.update();
    }
});

// Apply initial preset
data.set('data.skybox.preset', 'Street Dome');

// Set initial colorEnhance values
data.set('data.colorEnhance', {
    enabled: false,
    shadows: 0,
    highlights: 0,
    midtones: 0,
    vibrance: 0,
    dehaze: 0
});
