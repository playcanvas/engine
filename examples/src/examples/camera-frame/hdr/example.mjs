// @config
//
// `WASDQE` Move · Hold `Shift` Move fast · `LMB` / `RMB` Orbit / fly · Hold `Shift` / `MMB` Pan · `Wheel` / `Pinch` Zoom · `F` Focus
//
// @credit
// title: Mirror's Edge Apartment - Interior Scene
// author: Aurélien Martel
// source: https://sketchfab.com/3d-models/mirrors-edge-apartment-interior-scene-9804e9f2fe284070b081c96ceaf8af96
// license: CC BY-NC 4.0 (https://creativecommons.org/licenses/by-nc/4.0/)
//
// @credit
// title: Love neon sign 02
// author: daysena
// source: https://sketchfab.com/3d-models/love-neon-sign-02-9add8bfcb25943d0aae87e0af07c8e4d
// license: CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/)

import {
    AppBase,
    AppOptions,
    Asset,
    AssetListLoader,
    ButtonComponentSystem,
    CameraFrame,
    DEVICETYPE_NULL,
    ElementComponentSystem,
    Entity,
    FILLMODE_FILL_WINDOW,
    Keyboard,
    LightComponentSystem,
    Mouse,
    NullGraphicsDevice,
    RESOLUTION_AUTO,
    RenderComponentSystem,
    SCALEMODE_BLEND,
    ScreenComponentSystem,
    ScriptComponentSystem,
    ScriptHandler,
    TEXTURETYPE_RGBP,
    TONEMAP_ACES,
    TouchDevice,
    Vec2,
    Vec3,
    createGraphicsDevice,
    featureFontAssets,
    featureGltfAssets,
    featureTextureAssets
} from 'playcanvas';
import { PerspectiveCorrection } from 'playcanvas/scripts/esm/camera/perspective-correction.mjs';
import { CameraControls } from 'playcanvas/scripts/esm/camera-controls.mjs';

import { data, deviceType } from 'examples/context';

/**
 * @import { StandardMaterial } from 'playcanvas'
 */

const canvas = /** @type {HTMLCanvasElement} */ (document.getElementById('application-canvas'));
window.focus();

const assets = {
    apartment: new Asset('apartment', 'container', { url: './assets/models/apartment.glb' }),
    love: new Asset('love', 'container', { url: './assets/models/love.glb' }),
    colors: new Asset('colors', 'texture', { url: './assets/textures/colors.webp' }, { srgb: true }),
    helipad: new Asset(
        'helipad-env-atlas',
        'texture',
        { url: './assets/cubemaps/helipad-env-atlas.png' },
        { type: TEXTURETYPE_RGBP, mipmaps: false }
    ),
    colorLut: new Asset(
        'colorLut',
        'texture',
        { url: './assets/cube-luts/lut-blue.png' },
        {
            srgb: true,
            mipmaps: false,
            minfilter: 'linear'
        }
    )
};

const gfxOptions = {
    deviceTypes: [deviceType],

    // The scene is rendered to an antialiased texture, so we disable antialiasing on the canvas
    // to avoid the additional cost. This is only used for the UI which renders on top of the
    // post-processed scene, and we're typically happy with some aliasing on the UI.
    antialias: false
};

const device =
    deviceType === DEVICETYPE_NULL ? new NullGraphicsDevice(canvas) : await createGraphicsDevice(canvas, gfxOptions);
device.maxPixelRatio = Math.min(window.devicePixelRatio, 2);

const createOptions = new AppOptions();
createOptions.graphicsDevice = device;
createOptions.mouse = new Mouse(document.body);
createOptions.touch = new TouchDevice(document.body);
createOptions.keyboard = new Keyboard(window);

createOptions.features = [featureTextureAssets, featureFontAssets, featureGltfAssets];

createOptions.componentSystems = [
    RenderComponentSystem,
    LightComponentSystem,
    ScriptComponentSystem,
    ScreenComponentSystem,
    ButtonComponentSystem,
    ElementComponentSystem
];
createOptions.resourceHandlers = [ScriptHandler];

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

// Setup skydome with low intensity
app.scene.envAtlas = assets.helipad.resource;
app.scene.exposure = 1.2;

// Create an instance of the apartment and add it to the scene
const platformEntity = assets.apartment.resource.instantiateRenderEntity();
platformEntity.setLocalScale(30, 30, 30);
app.root.addChild(platformEntity);

// Load a love sign model and add it to the scene
const loveEntity = assets.love.resource.instantiateRenderEntity();
loveEntity.setLocalPosition(-80, 30, -20);
loveEntity.setLocalScale(130, 130, 130);
loveEntity.rotate(0, -90, 0);
app.root.addChild(loveEntity);

// Make the love sign emissive to bloom
const loveMaterial = /** @type {StandardMaterial} */ (
    /** @type {Entity} */ (loveEntity.findByName('s.0009_Standard_FF00BB_0')).render.meshInstances[0].material
);
loveMaterial.emissiveIntensity = 200;
loveMaterial.update();

// Adjust all materials of the love sign to disable dynamic refraction
loveEntity.findComponents('render').forEach((render) => {
    render.meshInstances.forEach((meshInstance) => {
        /** @type {StandardMaterial} */ (meshInstance.material).useDynamicRefraction = false;
    });
});

// Create an Entity with a camera component
const cameraEntity = new Entity();
cameraEntity.addComponent('camera', {
    farClip: 1500,
    fov: 80
});

// Add multi camera controls - orbits by default, `RMB` / `WASD` to fly
cameraEntity.addComponent('script');
cameraEntity.setLocalPosition(-50, 100, 220);
app.root.addChild(cameraEntity);
const cc = /** @type {CameraControls} */ (cameraEntity.script.create(CameraControls));
Object.assign(cc, {
    focusPoint: new Vec3(-80, 80, -20),
    sceneSize: 500,
    moveSpeed: 60,
    moveFastSpeed: 180,
    zoomRange: new Vec2(10, 500)
});

// Perspective correction (shift lens): keeps vertical lines parallel when looking up or down
const correction = /** @type {PerspectiveCorrection} */ (cameraEntity.script.create(PerspectiveCorrection));

// Create a 2D screen
const screen = new Entity();
screen.addComponent('screen', {
    referenceResolution: new Vec2(1280, 720),
    scaleBlend: 0.5,
    scaleMode: SCALEMODE_BLEND,
    screenSpace: true
});
app.root.addChild(screen);

// Create a new entity for the UI element
const uiElement = new Entity();

// Add a UI component with an image type
const texture = assets.colors.resource;
uiElement.addComponent('element', {
    type: 'image',
    anchor: [1, 0, 1, 0],
    pivot: [1, 0],
    width: texture.width * 0.5,
    height: texture.height * 0.5,
    texture: texture
});
uiElement.setLocalPosition(-0.1 * texture.width, 0.1 * texture.height, 0);
screen.addChild(uiElement);

// ------ Custom render passes set up ------

const cameraFrame = new CameraFrame(app, cameraEntity.camera);
cameraFrame.rendering.samples = 4;
cameraFrame.bloom.intensity = 0.03;
cameraFrame.bloom.blurLevel = 7;
cameraFrame.vignette.inner = 0.5;
cameraFrame.vignette.outer = 1;
cameraFrame.vignette.curvature = 0.5;
cameraFrame.vignette.intensity = 0.5;

// Apply Color LUT
cameraFrame.colorLUT.texture = assets.colorLut.resource;
cameraFrame.colorLUT.intensity = 1.0;

cameraFrame.update();

// Apply UI changes
data.on('*:set', (/** @type {string} */ path, value) => {
    if (path === 'data.hdr') {
        cameraFrame.enabled = value;
        cameraFrame.update();
    }

    if (path === 'data.sceneTonemapping') {
        // postprocessing tone mapping
        cameraFrame.rendering.toneMapping = value;
        cameraFrame.update();
    }

    if (path === 'data.colorLutIntensity') {
        cameraFrame.colorLUT.intensity = value;
        cameraFrame.update();
    }

    if (path === 'data.verticalCorrection') {
        correction.verticalCorrection = value;
    }

    if (path.startsWith('data.bloom.')) {
        cameraFrame.bloom.enabled = data.get('data.bloom.enabled');
        cameraFrame.bloom.intensity = data.get('data.bloom.intensity');
        cameraFrame.bloom.blurLevel = data.get('data.bloom.blurLevel');

        // brightness below which the scene does not contribute to bloom, in the scene-referred
        // units the scene is rendered in. 0 blooms the whole scene, the physically based
        // behavior; raise it to leave the lit interior alone and glow only the neon sign
        cameraFrame.bloom.threshold = data.get('data.bloom.threshold');

        // generate the bloom from the full resolution scene, for a sharper and more stable glow
        cameraFrame.bloom.highQuality = data.get('data.bloom.highQuality');

        // display the bloom on its own, to compare its settings
        cameraFrame.debug = data.get('data.bloom.debug') ? 'bloom' : null;
        cameraFrame.update();
    }
});

// Set initial values
data.set('data', {
    hdr: true,
    sceneTonemapping: TONEMAP_ACES,
    colorLutIntensity: 1.0,
    verticalCorrection: 0,
    bloom: {
        enabled: true,
        intensity: 0.03,
        blurLevel: 7,
        threshold: 0,
        highQuality: false,
        debug: false
    }
});
