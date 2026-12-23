// @config
//
// This example loads the Khronos SpecularTest grid to visually verify the glTF KHR_materials_specular
// extension. Rows 1/2, 3/4 and 5/6 should each look identical (factor-only vs. texture-only with
// matching factor), and the last sphere on row 7 should look like a mirror ball.
//
// @flag HIDDEN
//
// @credit
// title: Specular Test
// author: Ed Mackey / Analytical Graphics, Inc.
// source: https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/SpecularTest
// license: CC BY 4.0 (http://creativecommons.org/licenses/by/4.0/)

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
        { url: './assets/cubemaps/helipad-env-atlas.png' },
        { type: TEXTURETYPE_RGBP, mipmaps: false }
    ),
    model: new Asset('model', 'gltf', { url: './assets/models/SpecularTest.glb' })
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

app.setCanvasFillMode(FILLMODE_FILL_WINDOW);
app.setCanvasResolution(RESOLUTION_AUTO);

const resize = () => app.resizeCanvas();
window.addEventListener('resize', resize);
app.on('destroy', () => {
    window.removeEventListener('resize', resize);
});

await new Promise((resolve) => {
    new AssetListLoader(Object.values(assets), app.assets).load(resolve);
});

app.start();

// IBL is required to see the dielectric F0 changes that the extension controls
const sky = new ImageSky({ envLighting: assets.helipad.resource });
app.scene.environment.sky = sky;
app.scene.background.sky = sky;
app.scene.exposure = 10;

const testEntity = assets.model.resource.instantiateRenderEntity();
app.root.addChild(testEntity);

const camera = new Entity();
camera.addComponent('camera', {
    clearColor: new Color(0.1, 0.1, 0.1),
    toneMapping: TONEMAP_ACES
});
camera.setLocalPosition(-0.188, 0, 2.206);
camera.addComponent('script');
camera.script.create(CameraControls, {
    properties: {
        enableFly: false,
        focusPoint: new Vec3(-0.188, 0, 0),
        pitchRange: new Vec2(-90, 90)
    }
});
app.root.addChild(camera);

const directionalLight = new Entity();
directionalLight.addComponent('light', {
    type: 'directional',
    color: Color.WHITE,
    castShadows: false,
    intensity: 1
});
directionalLight.setEulerAngles(-45, 180, 0);
app.root.addChild(directionalLight);
