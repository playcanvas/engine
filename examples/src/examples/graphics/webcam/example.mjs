// @config
//
// A webcam echoing through time. The stream of the camera, from getUserMedia, is the source of a
// video element, and a VideoTexture writes each new frame of it to its texture. The panel in the
// middle of the wall shows the camera live, and the panels around it show it a little further in
// the past each, spiralling outwards: every few moments, the live frame is copied into a ring of
// textures, which the panels show. The panels ripple in waves from the middle, and a rectangular
// area light under the wall takes the average color of the live frame, read from the smallest mip
// level of the texture, and lights the floor with it. The image is mirrored, as people expect to
// see themselves. Where no camera is available, or its use is not allowed, a video file plays
// instead.
//
// @credit
// title: Big Buck Bunny
// author: Blender Foundation
// source: https://peach.blender.org
// license: CC BY 3.0 (https://creativecommons.org/licenses/by/3.0/)

import {
    AppBase,
    AppOptions,
    BoxGeometry,
    CameraFrame,
    Color,
    ConstantSky,
    DEVICETYPE_NULL,
    Entity,
    FILLMODE_FILL_WINDOW,
    FILTER_LINEAR,
    FILTER_LINEAR_MIPMAP_LINEAR,
    FOG_LINEAR,
    LIGHTFALLOFF_INVERSESQUARED,
    LIGHTSHAPE_RECT,
    Mesh,
    MeshInstance,
    Mouse,
    NullGraphicsDevice,
    PIXELFORMAT_SRGBA8,
    RESOLUTION_AUTO,
    StandardMaterial,
    TONEMAP_NEUTRAL,
    Texture,
    TouchDevice,
    Vec2,
    Vec3,
    VideoTexture,
    createGraphicsDevice,
    featureAreaLights,
    featureLights,
    featureRender,
    featureScripts
} from 'playcanvas';
import { CameraControls } from 'playcanvas/scripts/esm/camera-controls.mjs';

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
createOptions.mouse = new Mouse(document.body);
createOptions.touch = new TouchDevice(document.body);
createOptions.features = [featureLights, featureAreaLights, featureScripts, featureRender];

const app = new AppBase(canvas);
app.init(createOptions);
app.setCanvasFillMode(FILLMODE_FILL_WINDOW);
app.setCanvasResolution(RESOLUTION_AUTO);

const resize = () => app.resizeCanvas();
window.addEventListener('resize', resize);
app.on('destroy', () => window.removeEventListener('resize', resize));

// ----- The video, from the webcam or a video file -----

// The video element the camera streams to. It is muted, as browsers only play videos without sound
// on their own, plays inline, as iOS would play it full screen otherwise, and is added to the page,
// hidden behind the canvas, as some browsers only play a video which is in the page.
const video = document.createElement('video');
video.muted = true;
video.playsInline = true;
video.setAttribute(
    'style',
    'position: absolute; top: 0; width: 1px; height: 1px; opacity: 0; z-index: -1000; pointer-events: none'
);
document.body.append(video);

// The stream of the camera, which asks the user for permission to use it. Without a camera, or
// without the permission, a video file plays instead.
/** @type {MediaStream|null} */
let stream = null;
try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { width: 1280, height: 720 }, audio: false });
    video.srcObject = stream;
} catch (error) {
    console.warn(`The webcam is not available (${error.message}), playing a video file instead.`);
    video.crossOrigin = 'anonymous';
    video.loop = true;
    video.src = './assets/video/SampleVideo_1280x720_1mb.mp4';
}
video.play().catch(() => {});

app.on('destroy', () => {
    stream?.getTracks().forEach((track) => track.stop());
    video.pause();
    video.remove();
});

app.start();

// The texture showing the video, written by the VideoTexture with each new frame of the video. It
// uses the sRGB format by default, as a video holds sRGB colors. Its mipmaps, generated with each
// new frame, end in a 1x1 level holding the average color of the frame.
const videoTexture = new VideoTexture(app.graphicsDevice, video, {
    name: 'Webcam',
    mipmaps: true,
    minFilter: FILTER_LINEAR_MIPMAP_LINEAR
});
app.on('destroy', () => videoTexture.destroy());

// ----- The echoes: past frames of the video -----

// The number of past frames the panels around the middle show, and the time between them
const ECHOES = 8;
const ECHO_INTERVAL = 0.15;

/** @type {Texture[]} */
let echoTextures = [];

// The newest past frame, in the ring of echo textures
let newestEcho = 0;

/**
 * Creates the ring of echo textures, of the size of the video texture, as a frame is copied into
 * them, which needs them to be of the same size and format.
 */
const createEchoTextures = () => {
    echoTextures.forEach((texture) => texture.destroy());
    const { width, height } = videoTexture.texture;
    echoTextures = Array.from(
        { length: ECHOES },
        (_, index) =>
            new Texture(device, {
                name: `WebcamEcho${index}`,
                width,
                height,
                format: PIXELFORMAT_SRGBA8,
                mipmaps: false,
                minFilter: FILTER_LINEAR,
                magFilter: FILTER_LINEAR,

                // the content is copied on the GPU, and a past frame is not worth keeping on the CPU
                keepCpuCopy: false
            })
    );
};
createEchoTextures();
app.on('destroy', () => echoTextures.forEach((texture) => texture.destroy()));

// ----- The scene -----

// The lights are clustered, which supports area lights once enabled. The only area light is a
// rectangle, so the shaders compile no disk and sphere light code.
app.scene.lighting.areaLightsEnabled = true;
app.scene.lighting.areaLightDiskEnabled = false;
app.scene.lighting.areaLightSphereEnabled = false;

// A dark space, the floor fading into the distance
app.scene.environment.sky = new ConstantSky(new Color(0.01, 0.01, 0.012));
app.scene.fog.type = FOG_LINEAR;
app.scene.fog.color = Color.BLACK;
app.scene.fog.start = 8;
app.scene.fog.end = 22;

// A dark, slightly glossy floor, lit by the light under the wall
const floorMaterial = new StandardMaterial();
floorMaterial.diffuse = new Color(0.12, 0.12, 0.13);
floorMaterial.roughness = 0.4;
floorMaterial.update();

const floor = new Entity('Floor');
floor.addComponent('render', { type: 'plane', material: floorMaterial });
floor.setLocalScale(40, 1, 40);
app.root.addChild(floor);

// ----- The wall of panels -----

// A grid of 3 by 3 panels of the aspect ratio of the camera, which the resize event of the video
// texture updates
const COLUMNS = 3;
const ROWS = 3;
const PANEL_HEIGHT = 0.9;
const GAP = 0.12;
let panelWidth = PANEL_HEIGHT * (16 / 9);

const wall = new Entity('Wall');
wall.setLocalPosition(0, 0.5 + ROWS * (PANEL_HEIGHT + GAP) * 0.5, -1);
app.root.addChild(wall);

// The age of the frame each panel shows, spiralling outwards from the live panel in the middle,
// clockwise from its top left neighbor, by its row and column
const AGES = [
    [1, 2, 3],
    [8, 0, 4],
    [7, 6, 5]
];

/**
 * @typedef {object} Panel
 * @property {Entity} entity - The entity of the panel.
 * @property {StandardMaterial} material - The material of the panel.
 * @property {number} age - The age of the frame it shows, 0 for the live frame.
 * @property {number} column - The column of the panel, from the left.
 * @property {number} row - The row of the panel, from the top.
 */

/** @type {Panel[]} */
const panels = [];
const panelMesh = Mesh.fromGeometry(device, new BoxGeometry({ halfExtents: new Vec3(0.5, 0.5, 0.03) }));
for (let row = 0; row < ROWS; row++) {
    for (let column = 0; column < COLUMNS; column++) {
        const age = AGES[row][column];

        // The panels glow with the video, as they do not need lighting, mirrored horizontally. The
        // live panel is white, and the past frames fade from cool to warm colors as they get older.
        // The emissive intensity above 1 makes them bright enough to bloom.
        const material = new StandardMaterial();
        material.diffuse = Color.BLACK;
        material.emissive =
            age === 0 ? Color.WHITE : new Color().lerp(new Color(0.6, 0.85, 1), new Color(1, 0.35, 0.6), age / ECHOES);
        material.emissiveIntensity = age === 0 ? 1.5 : 1.2;
        material.emissiveMap = age === 0 ? videoTexture.texture : echoTextures[0];
        material.emissiveMapTiling = new Vec2(-1, 1);
        material.emissiveMapOffset = new Vec2(1, 0);
        material.update();

        const entity = new Entity(`Panel${age}`);
        entity.addComponent('render', { type: 'asset' });
        entity.render.meshInstances = [new MeshInstance(panelMesh, material, entity)];
        wall.addChild(entity);
        panels.push({ entity, material, age, column, row });
    }
}

// The light under the wall: a rectangular area light, shining down onto the floor in front of it.
// The spot light shines down its -Z axis, so it is turned to face the floor.
const wallLight = new Entity('WallLight');
wallLight.addComponent('light', {
    type: 'spot',
    shape: LIGHTSHAPE_RECT,
    falloffMode: LIGHTFALLOFF_INVERSESQUARED,
    color: Color.BLACK,
    intensity: 10,
    range: 20,
    innerConeAngle: 80,
    outerConeAngle: 90
});
wallLight.setLocalPosition(0, 0.3, -0.6);
wallLight.setLocalEulerAngles(-90, 0, 0);
app.root.addChild(wallLight);

/**
 * Lays out the panels and the light for the aspect ratio of the video.
 *
 * @param {number} width - The width of the video.
 * @param {number} height - The height of the video.
 */
const fitToVideo = (width, height) => {
    panelWidth = PANEL_HEIGHT * (width / height);
    panels.forEach(({ entity }) => entity.setLocalScale(panelWidth, PANEL_HEIGHT, 1));
    wallLight.setLocalScale(COLUMNS * (panelWidth + GAP), 1.5, 1);
};
fitToVideo(16, 9);

/**
 * Shows on each panel around the middle the echo of its age.
 */
const showEchoes = () => {
    panels.forEach(({ material, age }) => {
        if (age > 0) {
            material.emissiveMap = echoTextures[(newestEcho - age + 1 + ECHOES) % ECHOES];
            material.update();
        }
    });
};

// When the size of the video is known, and if it changes, the panels follow its aspect ratio, and
// the echo textures its size, which the panels then show instead of the destroyed ones
videoTexture.on('resize', (width, height) => {
    fitToVideo(width, height);
    createEchoTextures();
    showEchoes();
});

// ----- The camera -----

const camera = new Entity('Camera');
camera.addComponent('camera', {
    clearColor: Color.BLACK,
    fov: 50,
    nearClip: 0.1,
    farClip: 50
});
camera.addComponent('script');
camera.setLocalPosition(1.4, 1.8, 5);
app.root.addChild(camera);

// The camera orbits the wall
const cameraControls = /** @type {CameraControls} */ (camera.script.create(CameraControls));
cameraControls.focusPoint = new Vec3(0, 2, -1);
cameraControls.enableFly = false;
cameraControls.pitchRange = new Vec2(-40, 10);
cameraControls.zoomRange = new Vec2(2, 10);

// Bloom makes the panels glow. The neutral tone mapping keeps the colors of the video.
const cameraFrame = new CameraFrame(app, camera.camera);
cameraFrame.rendering.samples = 4;
cameraFrame.rendering.toneMapping = TONEMAP_NEUTRAL;
cameraFrame.bloom.intensity = 0.02;
cameraFrame.bloom.blurLevel = 6;
cameraFrame.vignette.intensity = 0.4;
cameraFrame.update();

// ----- Update -----

// The average color of the live frame, read back from the GPU, and the color of the light, which
// eases towards it
const averageColor = new Color(0, 0, 0);
const lightColor = new Color(0, 0, 0);
let reading = false;

/**
 * Reads the average color of the video from the 1x1 pixel, smallest mip level of its texture. The
 * read is frequent, which takes a frame longer, and does not stall the GPU.
 */
const readAverageColor = () => {
    reading = true;
    const texture = videoTexture.texture;
    texture.read({ width: 1, height: 1, mipLevel: texture.numLevels - 1, frequent: true }).then(
        (pixels) => {
            if (pixels) {
                averageColor.set(pixels[0] / 255, pixels[1] / 255, pixels[2] / 255);
            }
            reading = false;
        },
        // the read is rejected when the app is destroyed before it completes
        () => {}
    );
};

// The average color of each new frame is read, unless the previous read is still in progress, so a
// paused video costs no reads
videoTexture.on('frame', () => {
    if (!reading) {
        readAverageColor();
    }
});

let time = 0;
let echoTime = 0;
app.on('update', (/** @type {number} */ dt) => {
    time += dt;

    // Every few moments, the live frame becomes the newest echo, copied over the oldest one in the
    // ring of echo textures, and each panel shows the echo of its age
    echoTime += dt;
    if (echoTime >= ECHO_INTERVAL) {
        echoTime %= ECHO_INTERVAL;
        newestEcho = (newestEcho + 1) % ECHOES;
        echoTextures[newestEcho].copy(videoTexture.texture);
        showEchoes();
    }

    // The panels ripple in waves spreading from the middle, each coming forward and tilting as the
    // wave passes it
    panels.forEach(({ entity, column, row }) => {
        const distance = Math.hypot(column - 1, row - 1);
        const wave = Math.sin(time * 2.2 - distance * 1.6);
        entity.setLocalPosition((column - 1) * (panelWidth + GAP), (1 - row) * (PANEL_HEIGHT + GAP), wave * 0.18);
        entity.setLocalEulerAngles((row - 1) * wave * 6, (1 - column) * wave * 8, 0);
    });

    // The light under the wall changes color smoothly, as the video does
    lightColor.lerp(lightColor, averageColor, Math.min(1, dt * 8));
    wallLight.light.color = lightColor;
});
