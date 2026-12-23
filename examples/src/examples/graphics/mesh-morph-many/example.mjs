// @config
//
// @credit
// title: MorphStressTest
// author: Ed Mackey
// source: https://github.com/KhronosGroup/glTF-Sample-Models/blob/master/2.0/MorphStressTest/README.md
// license: CC BY 4.0 (http://creativecommons.org/licenses/by/4.0/)

import {
    AppBase,
    AppOptions,
    Asset,
    AssetListLoader,
    DEVICETYPE_NULL,
    Entity,
    FILLMODE_FILL_WINDOW,
    ImageSky,
    Keyboard,
    Mouse,
    NullGraphicsDevice,
    RESOLUTION_AUTO,
    TEXTURETYPE_RGBP,
    TouchDevice,
    Vec3,
    createGraphicsDevice,
    featureBackground,
    featureGltfAssets,
    featureLights,
    featureRender,
    featureTextureAssets
} from 'playcanvas';

import { deviceType } from 'examples/context';

const canvas = /** @type {HTMLCanvasElement} */ (document.getElementById('application-canvas'));
window.focus();

const assets = {
    helipad: new Asset(
        'helipad-env-atlas',
        'texture',
        { url: './assets/cubemaps/helipad-env-atlas.png' },
        { type: TEXTURETYPE_RGBP, mipmaps: false }
    ),
    morph: new Asset('glb', 'gltf', { url: './assets/models/morph-stress-test.glb' })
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

createOptions.features = [featureTextureAssets, featureGltfAssets, featureLights, featureRender, featureBackground];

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

// Setup skydome
const sky = new ImageSky({ envLighting: assets.helipad.resource });
app.scene.environment.sky = sky;
app.scene.background.sky = sky;
app.scene.background.setBlurLevel(2);
app.scene.exposure = 1.2;

// Create an instance of the morph target model
const morphEntity = assets.morph.resource.instantiateRenderEntity();
app.root.addChild(morphEntity);

// Get the morph instance, which we apply the weights to
const morphInstance = morphEntity.render.meshInstances[1].morphInstance;

// Create an entity with a directional light component
const light = new Entity();
light.addComponent('light', {
    type: 'directional',
    castShadows: true,
    shadowDistance: 25
});
app.root.addChild(light);
light.setLocalEulerAngles(-45, 45, 0);

// Create an entity with a camera component
const camera = new Entity();
camera.addComponent('camera');
app.root.addChild(camera);

// Position the camera
camera.setLocalPosition(0, 4, 9);
camera.lookAt(Vec3.ZERO);

// Update function called once per frame
let time = 0;
app.on('update', (dt) => {
    time += dt;

    // Modify weights of all morph targets along sin curve
    const targetsCount = morphInstance.morph.targets.length;
    for (let i = 0; i < targetsCount; i++) {
        morphInstance.setWeight(i, Math.abs(Math.sin(time + i * 0.4)));
    }
});
