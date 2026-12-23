// @config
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
    NullGraphicsDevice,
    RESOLUTION_AUTO,
    StandardMaterial,
    TEXTURETYPE_RGBP,
    TONEMAP_ACES,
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
        'morning-env-atlas',
        'texture',
        { url: './assets/cubemaps/morning-env-atlas.png' },
        { type: TEXTURETYPE_RGBP, mipmaps: false }
    ),
    model: new Asset('model', 'gltf', { url: './assets/models/TwoSidedPlane.glb' })
};

const gfxOptions = {
    deviceTypes: [deviceType]
};

const device =
    deviceType === DEVICETYPE_NULL ? new NullGraphicsDevice(canvas) : await createGraphicsDevice(canvas, gfxOptions);
device.maxPixelRatio = Math.min(window.devicePixelRatio, 2);

const createOptions = new AppOptions();
createOptions.graphicsDevice = device;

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

const sky = new ImageSky({ envLighting: assets.helipad.resource });
app.scene.environment.sky = sky;
app.scene.environment.intensity = 0.4;
app.scene.background.sky = sky;
app.scene.background.intensity = 0.4;
app.scene.background.setBlurLevel(1);

const light = new Entity();
light.addComponent('light', {
    type: 'directional',
    color: new Color(1, 0.8, 0.25),
    intensity: 2
});
light.setLocalEulerAngles(-45, 30, 0);
app.root.addChild(light);

// the plane with its normal map, which is applied through a TBN matrix
const entity = assets.model.resource.instantiateRenderEntity();
entity.setLocalPosition(-1.1, 0, 0);
app.root.addChild(entity);

// the same plane without its normal map, which builds no TBN matrix and so is shaded with the
// vertex normal
const plain = assets.model.resource.instantiateRenderEntity();
const plainMaterial = /** @type {StandardMaterial} */ (plain.render.meshInstances[0].material).clone();
plainMaterial.normalMap = null;
plainMaterial.update();
plain.render.meshInstances[0].material = plainMaterial;
plain.setLocalPosition(1.1, 0, 0);
app.root.addChild(plain);

const camera = new Entity();
camera.addComponent('camera', {
    toneMapping: TONEMAP_ACES
});
camera.addComponent('script');
camera.setPosition(0, 2, 6);
app.root.addChild(camera);

const cc = /** @type {CameraControls} */ (camera.script.create(CameraControls));
cc.focusPoint = new Vec3(0, 0, 0);

const lightMaterial = new StandardMaterial();
lightMaterial.emissive = Color.WHITE;
lightMaterial.diffuse = Color.BLACK;
lightMaterial.useLighting = false;
lightMaterial.update();

const omniLight = new Entity();
omniLight.addComponent('light', {
    type: 'omni',
    color: new Color(1, 1, 1),
    intensity: 4,
    range: 10,
    castShadows: false
});
omniLight.addComponent('render', {
    type: 'sphere',
    material: lightMaterial,
    castShadows: false,
    receiveShadows: false
});
omniLight.setLocalScale(0.1, 0.1, 0.1);
app.root.addChild(omniLight);

const orbitRadius = 2;
let time = 0;
app.on('update', (dt) => {
    time += dt * 0.5;
    omniLight.setPosition(Math.cos(time) * orbitRadius, Math.sin(time) * orbitRadius, 0);
});
