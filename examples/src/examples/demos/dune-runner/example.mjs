// @config
//
// Drive a jet buggy through the dunes of the Sahara at sunset. The sand gives way under the wheels, holds their
// tracks and flies off them. Left alone, the car drives on its own.
//
// @flag PREFERRED_DEVICE=webgpu

import {
    AppBase,
    AppOptions,
    Asset,
    AssetListLoader,
    CameraFrame,
    Color,
    DEVICETYPE_NULL,
    DynamicSkyEffect,
    Entity,
    FILLMODE_FILL_WINDOW,
    GamePads,
    KEY_C,
    KEY_M,
    KEY_R,
    Keyboard,
    LensFlare,
    LensFlareEffect,
    Mouse,
    NullGraphicsDevice,
    PAD_FACE_3,
    PAD_FACE_4,
    PAD_R_STICK_X,
    PAD_R_STICK_Y,
    PIXELFORMAT_RGBA16F,
    RESOLUTION_AUTO,
    TONEMAP_ACES2,
    Vec3,
    createGraphicsDevice,
    featureBackground,
    featureGltfAssets,
    featureLights,
    featureRender,
    featureSound,
    featureTextureAssets,
    platform
} from 'playcanvas';

import { deviceType } from 'examples/context';

import { Autopilot } from './autopilot.mjs';
import { Buggy } from './buggy.mjs';
import { CarAudio } from './car-audio.mjs';
import { CAMERA_VIEWS, ChaseCamera } from './chase-camera.mjs';
import { DesertLight } from './desert-light.mjs';
import { setDesertGround } from './desert-lit.mjs';
import { DriveHud } from './drive-hud.mjs';
import { DriverInput } from './driver-input.mjs';
import { DuneField } from './dune-field.mjs';
import { Dust } from './dust.mjs';
import { Grains } from './grains.mjs';
import { HazeEffect } from './haze-effect.mjs';
import { JetFlames } from './jet-flames.mjs';
import { MotionBlurEffect } from './motion-blur-effect.mjs';
import { createSandRipples } from './sand-ripples.mjs';
import { SandTerrain } from './sand-terrain.mjs';
import { SandTracks } from './sand-tracks.mjs';
import { SandWind } from './sand-wind.mjs';
import { VehiclePhysics } from './vehicle-physics.mjs';
import { WheelSpray } from './wheel-spray.mjs';

const canvas = /** @type {HTMLCanvasElement} */ (document.getElementById('application-canvas'));

const device =
    deviceType === DEVICETYPE_NULL
        ? new NullGraphicsDevice(canvas)
        : await createGraphicsDevice(canvas, { deviceTypes: [deviceType] });
device.maxPixelRatio = Math.min(window.devicePixelRatio, platform.mobile ? 1 : 1.5);

const createOptions = new AppOptions();
createOptions.graphicsDevice = device;
createOptions.mouse = new Mouse(canvas);
createOptions.keyboard = new Keyboard(window);
createOptions.gamepads = new GamePads();
createOptions.features = [
    featureTextureAssets,
    featureGltfAssets,
    featureLights,
    featureSound,
    featureRender,
    featureBackground
];

const app = new AppBase(canvas);
app.init(createOptions);
app.setCanvasFillMode(FILLMODE_FILL_WINDOW);
app.setCanvasResolution(RESOLUTION_AUTO);

// the shapes the lens flare is made of
const FLARE_SHAPES = ['glow_soft', 'burst_wide', 'iris_hexagon', 'iris_round'];
const flareShapes = FLARE_SHAPES.map(
    (name) => new Asset(name, 'texture', { url: `./assets/textures/lens-flare/${name}.png` }, { srgb: true })
);
const buggyAsset = new Asset('buggy', 'gltf', { url: './assets/models/dune-runner.glb' });
await new Promise((resolve) => {
    new AssetListLoader([buggyAsset, ...flareShapes], app.assets).load(resolve);
});
app.start();

// the time of the day
const SUN = { elevation: 8, azimuth: 25, intensity: 4 };

// the desert, and its light
const field = await DuneField.create(device, 7);
const light = new DesertLight(app, field);
light.setSun(SUN.elevation, SUN.azimuth, SUN.intensity);
light.setSky(new Color(0.09, 0.075, 0.075));
const tracks = new SandTracks(device, 4);
const terrain = new SandTerrain(app, field, createSandRipples(device));

// the light coming off the lit sand
setDesertGround(device, new Color(0.26, 0.11, 0.035));

const camera = new Entity('Camera');
camera.addComponent('camera', { fov: 60, nearClip: 0.1, farClip: 9000 });
app.root.addChild(camera);

// A smooth sky needs more precision than the smallest format has. The depth of the scene is what makes the
// dust soft where it meets the ground.
const cameraFrame = new CameraFrame(app, camera.camera);
cameraFrame.rendering.toneMapping = TONEMAP_ACES2;
cameraFrame.rendering.renderFormats = [PIXELFORMAT_RGBA16F];
cameraFrame.rendering.samples = platform.mobile ? 1 : 4;
cameraFrame.rendering.sceneDepthMap = true;
cameraFrame.bloom.intensity = 0.03;
cameraFrame.vignette.intensity = 0.35;
cameraFrame.vignette.inner = 0.45;
cameraFrame.vignette.outer = 1.4;

const sky = new DynamicSkyEffect(device);
sky.elevation = SUN.elevation;
sky.azimuth = SUN.azimuth;
sky.luminance = 0.35;
sky.rayleigh = 2.2;
sky.turbidity = 10;
sky.mieCoefficient = 0.006;
cameraFrame.addEffect(sky);
const haze = new HazeEffect(device);
cameraFrame.addEffect(haze);
const blur = new MotionBlurEffect(device);
cameraFrame.addEffect(blur);

const flare = new LensFlareEffect(device);
flare.shapes = {
    resolution: 512,
    shapes: Object.fromEntries(flareShapes.map((asset) => [asset.name, asset.resource]))
};
flare.intensity = 0.55;
flare.add(
    new LensFlare(
        {
            elements: [
                { shape: 'glow_soft', size: 0.34, color: [1, 0.72, 0.42], intensity: 1 },
                { shape: 'burst_wide', size: 0.55, color: [1, 0.82, 0.6], intensity: 0.5 },
                {
                    shape: 'iris_hexagon',
                    offset: 0.6,
                    size: 0.04,
                    color: [1, 0.6, 0.3],
                    intensity: 0.16,
                    count: 3,
                    spread: 0.35
                },
                { shape: 'iris_round', offset: 1.45, size: 0.1, color: [1, 0.55, 0.3], intensity: 0.06 }
            ]
        },
        { light: light.entity.light }
    )
);
cameraFrame.addEffect(flare);
cameraFrame.update();

// the car, and whoever drives it
const START = { x: -748, z: -168, bearing: 0.23 + Math.PI };
const vehicle = new VehiclePhysics(field);
vehicle.place(START.x, START.z, START.bearing * (180 / Math.PI));
const buggy = new Buggy(app, /** @type {any} */ (buggyAsset.resource), terrain.color);
blur.bodies = buggy.bodies;
const driver = new DriverInput(app, canvas);
const autopilot = new Autopilot(field, START.bearing);
const chase = new ChaseCamera(camera, field);

// what flies through the air
const flames = new JetFlames(app, buggy.entity, buggy.nozzles);
const dust = new Dust(app, field, light, platform.mobile ? 700 : 1500);
const grains = new Grains(app, dust.sandColor, platform.mobile ? 3000 : 9000);
const spray = new WheelSpray(dust, grains, field);
const wind = new SandWind(dust, grains, field);

const hud = new DriveHud(document.body, platform.touch && platform.mobile);

/** @type {CarAudio|null} */
let audio = null;
try {
    audio = new CarAudio(app.soundManager);
} catch {
    // there is no sound on this device
}

const nextView = () => {
    chase.next();
    hud.say(CAMERA_VIEWS[chase.view]);
};
app.keyboard.on('keydown', (event) => {
    if (event.key === KEY_C) {
        nextView();
    } else if (event.key === KEY_R) {
        vehicle.upright();
    } else if (event.key === KEY_M && audio) {
        audio.muted = !audio.muted;
        hud.say(audio.muted ? 'Sound off' : 'Sound on');
    }
});
app.mouse.on('mousemove', (event) => {
    if (event.buttons.some((down) => down)) {
        chase.turn(-event.dx * 0.25, event.dy * 0.18);
    }
});

// what a wheel does to the sand
const imprint = { x: 0, z: 0, rightX: 0, rightZ: 0, width: 0, depth: 0, bank: 0, churn: 0, side: 0 };
const press = (/** @type {number} */ index) => {
    const wheel = vehicle.wheels[index];
    const { contact, right, sink, slipForward, slipRight } = wheel;
    imprint.x = contact.x;
    imprint.z = contact.z;
    imprint.rightX = right.x;
    imprint.rightZ = right.z;
    imprint.width = vehicle.spec.wheels[index].width + Math.min(Math.abs(slipRight) * 0.03, 0.25);
    imprint.depth = wheel.load > 0 ? sink * 1.15 + 0.012 : 0;
    imprint.bank = Math.min(sink * 0.55 + Math.abs(slipRight) * 0.006, 0.14);
    imprint.churn = Math.min(Math.hypot(slipForward, slipRight) / 6, 1);
    imprint.side = Math.max(-1, Math.min(1, -slipRight * 0.25));
    tracks.press(index, imprint);
};

// how much of the shadow of the car there is for the light of the sky below it
const shelter = new Vec3(0.75, 0.6, 2);

let time = 0;
app.on('update', (frame) => {
    const dt = Math.min(frame, 0.05);
    time += dt;

    // the car drives on its own after a while
    const controls = driver.update(dt);
    const alone = driver.idle > 12;
    Object.assign(vehicle.input, alone ? autopilot.update(vehicle, dt) : controls);
    vehicle.update(dt);
    buggy.update(vehicle, dt, time);

    if (app.gamepads.current[0]) {
        const x = app.gamepads.getAxis(0, PAD_R_STICK_X);
        const y = app.gamepads.getAxis(0, PAD_R_STICK_Y);
        if (Math.hypot(x, y) > 0.2) {
            chase.turn(x * 130 * dt, y * 70 * dt);
        }
        if (app.gamepads.wasPressed(0, PAD_FACE_4)) {
            nextView();
        }
        if (app.gamepads.wasPressed(0, PAD_FACE_3)) {
            vehicle.upright();
        }
    }
    chase.update(vehicle, dt);

    // the sand
    vehicle.wheels.forEach((_, i) => press(i));
    tracks.update(vehicle.position.x, vehicle.position.z);
    terrain.setShelter(buggy.entity.getWorldTransform(), shelter);
    terrain.update(camera.camera);

    // the air
    spray.update(vehicle, dt);
    flames.update(vehicle.thrust, time);
    wind.update(dt, camera.getPosition(), camera.forward);
    dust.lamp.copy(flames.position);
    dust.lampPower = flames.power * 3;
    dust.update(dt, camera.camera, vehicle.position);
    grains.update(dt, camera.camera);

    // the jet blurs more, as it shakes the camera
    blur.shutter = 0.009 + vehicle.thrust * 0.005;
    audio?.update(vehicle);
    hud.update(vehicle, !alone, dt);
    vehicle.impact = 0;
    cameraFrame.update();
});

const resize = () => app.resizeCanvas();
window.addEventListener('resize', resize);
app.on('destroy', () => {
    window.removeEventListener('resize', resize);
    hud.destroy();
    driver.destroy();
    audio?.destroy();
});
