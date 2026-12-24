// @config
//
// @flag HIDDEN
//
// @credit
// title: Yokohama cubemap
// author: Emil Persson
// source: https://github.com/KhronosGroup/KTX-Software/blob/main/tests/resources/ktx2/cubemap_yokohama_blze.ktx2
// license: CC BY 3.0 (https://creativecommons.org/licenses/by/3.0/)

import {
    AppBase,
    AppOptions,
    Asset,
    AssetListLoader,
    Color,
    DEVICETYPE_NULL,
    Entity,
    EnvLightingGenerator,
    FILLMODE_FILL_WINDOW,
    ImageSky,
    Mesh,
    MeshInstance,
    Mouse,
    NullGraphicsDevice,
    RESOLUTION_AUTO,
    SphereGeometry,
    StandardMaterial,
    TONEMAP_ACES,
    TouchDevice,
    Vec2,
    Vec3,
    WASMMODULE_BASIS,
    WasmModule,
    createGraphicsDevice,
    featureBackground,
    featureRender,
    featureScripts,
    featureTextureAssets
} from 'playcanvas';
import { CameraControls } from 'playcanvas/scripts/esm/camera-controls.mjs';

import { deviceType } from 'examples/context';

const canvas = /** @type {HTMLCanvasElement} */ (document.getElementById('application-canvas'));
window.focus();

WasmModule.setConfig(WASMMODULE_BASIS, {
    glueUrl: './assets/wasm/basis/basis.wasm.js',
    wasmUrl: './assets/wasm/basis/basis.wasm.wasm',
    fallbackUrl: './assets/wasm/basis/basis.js'
});

const gfxOptions = {
    deviceTypes: [deviceType]
};

const device =
    deviceType === DEVICETYPE_NULL ? new NullGraphicsDevice(canvas) : await createGraphicsDevice(canvas, gfxOptions);
device.maxPixelRatio = Math.min(window.devicePixelRatio, 2);

const assets = {
    cubemap: new Asset(
        'yokohama-cubemap',
        'texture',
        { url: './assets/cubemaps/yokohama-cubemap.ktx2' },
        { srgb: true }
    )
};

const createOptions = new AppOptions();
createOptions.graphicsDevice = device;
createOptions.mouse = new Mouse(document.body);
createOptions.touch = new TouchDevice(document.body);

createOptions.features = [featureTextureAssets, featureScripts, featureRender, featureBackground];

const app = new AppBase(canvas);
app.init(createOptions);
app.setCanvasFillMode(FILLMODE_FILL_WINDOW);
app.setCanvasResolution(RESOLUTION_AUTO);

const resize = () => app.resizeCanvas();
window.addEventListener('resize', resize);
app.on('destroy', () => {
    window.removeEventListener('resize', resize);
});

await new Promise((resolve) => {
    new AssetListLoader(Object.values(assets), app.assets).load(() => {
        resolve();
    });
});

// the cubemap is drawn behind the sphere, and reflected by it
const sky = new ImageSky({
    envLighting: EnvLightingGenerator.createLighting(device, { source: assets.cubemap.resource }),
    skyCubemap: assets.cubemap.resource
});
app.scene.background.sky = sky;
app.scene.environment.sky = sky;

const material = new StandardMaterial();
material.useMetalness = true;
material.metalness = 1;
material.roughness = 0.1;
material.diffuse = new Color(0.8, 0.8, 0.8);
material.update();

const mesh = Mesh.fromGeometry(
    device,
    new SphereGeometry({
        radius: 0.75,
        latitudeBands: 64,
        longitudeBands: 64
    })
);
const sphere = new Entity();
sphere.addComponent('render', {
    meshInstances: [new MeshInstance(mesh, material)]
});
app.root.addChild(sphere);

const camera = new Entity();
camera.addComponent('camera', {
    clearColor: new Color(0.05, 0.05, 0.05),
    toneMapping: TONEMAP_ACES
});
camera.setPosition(0, 0, 3);
camera.addComponent('script');
camera.script.create(CameraControls, {
    properties: {
        enableFly: false,
        focusPoint: Vec3.ZERO,
        pitchRange: new Vec2(-90, 90)
    }
});
app.root.addChild(camera);

app.start();

export { app };
