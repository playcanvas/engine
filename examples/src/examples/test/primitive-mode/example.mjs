// @config
//
// The Khronos PrimitiveModeNormalsTest sample - point, line and triangle modes, without normals on
// the left and with them on the right. The glTF spec requires flat shading where normals are missing,
// so those triangles are faceted. Points and lines there should be unlit, see engine issue #7639.
//
// @flag HIDDEN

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
        { url: './assets/cubemaps/morning-env-atlas.png' },
        { type: TEXTURETYPE_RGBP, mipmaps: false }
    ),
    model: new Asset('model', 'gltf', { url: './assets/models/PrimitiveModeNormalsTest.glb' })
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

// Setup skydome
const sky = new ImageSky({ envLighting: assets.helipad.resource });
app.scene.environment.sky = sky;
app.scene.environment.intensity = 1;
app.scene.background.sky = sky;
app.scene.background.intensity = 1;

const testEntity = assets.model.resource.instantiateRenderEntity();
testEntity.setLocalEulerAngles(0, 90, 0);
app.root.addChild(testEntity);

// Create a camera with camera controls
const camera = new Entity();
camera.addComponent('camera', {
    toneMapping: TONEMAP_ACES
});
camera.setLocalPosition(27, 0, 3);
camera.addComponent('script');
camera.script.create(CameraControls, {
    properties: {
        enableFly: false,
        focusPoint: new Vec3(2, 0, 3),
        pitchRange: new Vec2(-90, 90)
    }
});
app.root.addChild(camera);

const directionalLight = new Entity();
directionalLight.addComponent('light', {
    type: 'directional',
    color: Color.YELLOW,
    castShadows: false,
    intensity: 1
});
directionalLight.setEulerAngles(-45, 180, 0);
app.root.addChild(directionalLight);
