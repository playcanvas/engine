// @config
//
// This example demonstrates the interaction between roughness and IOR in transmissive materials.
// Higher IOR values cause more blurriness in transmission as roughness increases, while IOR=1.0
// produces sharp transmission regardless of roughness.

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
    Keyboard,
    MIPMAPFILTER_GAUSSIAN,
    Mouse,
    NullGraphicsDevice,
    RESOLUTION_AUTO,
    TEXTURETYPE_RGBP,
    TONEMAP_ACES,
    TouchDevice,
    Vec2,
    Vec3,
    createGraphicsDevice,
    featureBackground,
    featureGltfAssets,
    featureLights,
    featureRender,
    featureScripts,
    featureTextureAssets
} from 'playcanvas';
import { CameraControls } from 'playcanvas/scripts/esm/camera-controls.mjs';

import { deviceType } from 'examples/context';

const canvas = /** @type {HTMLCanvasElement} */ (document.getElementById('application-canvas'));
window.focus();

const assets = {
    helipad: new Asset(
        'helipad-env-atlas',
        'texture',
        { url: './assets/cubemaps/table-mountain-env-atlas.png' },
        { type: TEXTURETYPE_RGBP, mipmaps: false }
    ),
    model: new Asset('model', 'gltf', { url: './assets/models/TransmissionRoughnessTest.glb' })
};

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
createOptions.keyboard = new Keyboard(document.body);

createOptions.features = [
    featureTextureAssets,
    featureGltfAssets,
    featureLights,
    featureScripts,
    featureRender,
    featureBackground
];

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

// Setup skydome - the environment is important for seeing transmission effects
const sky = new ImageSky({ envLighting: assets.helipad.resource });
app.scene.environment.sky = sky;
app.scene.environment.intensity = 1.5;
app.scene.environment.rotation.setFromEulerAngles(0, 70, 0);
app.scene.background.sky = sky;
app.scene.background.intensity = 1.5;
app.scene.background.rotation.setFromEulerAngles(0, 70, 0);

// Instantiate the transmission roughness test model
// This model shows a grid of transmissive tiles with:
// - Increasing roughness along the horizontal axis
// - Increasing IOR along the vertical axis
const modelEntity = assets.model.resource.instantiateRenderEntity();
modelEntity.setLocalEulerAngles(0, 90, 0);
modelEntity.setPosition(0, 0, 0);
modelEntity.setLocalScale(1, 1, 1);
app.root.addChild(modelEntity);

// Create a camera with camera controls
const camera = new Entity();
camera.addComponent('camera', {
    clearColor: new Color(0.1, 0.1, 0.1),
    toneMapping: TONEMAP_ACES
});

// The color grab pass is needed for transmission effects
camera.camera.requestSceneColorMap(true);

// Gaussian mip levels give smooth blur for rough transmission, instead of the blocky default box filter
camera.camera.sceneColorMapMipmapFilter = MIPMAPFILTER_GAUSSIAN;

camera.setLocalPosition(2.1, 0, 0);
camera.addComponent('script');
camera.script.create(CameraControls, {
    properties: {
        enableFly: false,
        focusPoint: new Vec3(0.1, 0, 0),
        pitchRange: new Vec2(-90, 90)
    }
});
app.root.addChild(camera);

// Add a directional light
const directionalLight = new Entity();
directionalLight.addComponent('light', {
    type: 'directional',
    color: Color.WHITE,
    castShadows: false,
    intensity: 1
});
directionalLight.setEulerAngles(-45, 180, 0);
app.root.addChild(directionalLight);
