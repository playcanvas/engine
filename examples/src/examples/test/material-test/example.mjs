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
    LAYERID_DEPTH,
    Mouse,
    NullGraphicsDevice,
    RESOLUTION_AUTO,
    StandardMaterial,
    TEXTURETYPE_RGBP,
    TONEMAP_ACES,
    TouchDevice,
    Vec3,
    createGraphicsDevice,
    featureBackground,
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
    normal: new Asset('normal', 'texture', { url: './assets/textures/seaside-rocks01-normal.jpg' }),
    diffuse: new Asset('diffuse', 'texture', { url: './assets/textures/seaside-rocks01-color.jpg' }),
    other: new Asset('other', 'texture', { url: './assets/textures/seaside-rocks01-height.jpg' }),
    roughness: new Asset('other', 'texture', { url: './assets/textures/seaside-rocks01-roughness.jpg' }),
    ao: new Asset('other', 'texture', { url: './assets/textures/seaside-rocks01-ao.jpg' }),
    colors: new Asset('other', 'texture', { url: './assets/textures/colors.webp' }, { srgb: true }),
    hatch: new Asset('other', 'texture', { url: './assets/textures/hatch-0.jpg' })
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

createOptions.features = [featureTextureAssets, featureLights, featureRender, featureBackground];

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

const sky = new ImageSky({ envLighting: assets.helipad.resource });
app.scene.environment.sky = sky;
app.scene.background.sky = sky;

// Depth layer is where the framebuffer is copied to a texture to be used in the following layers.
// Move the depth layer to take place after World and Skydome layers, to capture both of them.
const depthLayer = app.scene.layers.getLayerById(LAYERID_DEPTH);
app.scene.layers.remove(depthLayer);
app.scene.layers.insertOpaque(depthLayer, 2);

// Create an entity with a camera component
const camera = new Entity();
camera.addComponent('camera', {
    toneMapping: TONEMAP_ACES
});
app.root.addChild(camera);

// Create an entity with a directional light component
const light = new Entity();
light.addComponent('light', {
    type: 'directional',
    color: new Color(1, 0.8, 0.25),
    intensity: 2
});
app.root.addChild(light);
light.setLocalEulerAngles(-5, -100, 0);

const createObject = (x, y, z, material, scale) => {
    const obj = new Entity();
    obj.addComponent('render', {
        material: material,
        type: 'capsule'
    });
    obj.setLocalPosition(x, y, z);
    obj.setLocalScale(scale, scale, scale);
    app.root.addChild(obj);
};

// Red pill it the sheen material
const materialSheen = new StandardMaterial();
materialSheen.diffuse = new Color(0.9, 0.6, 0.6);
materialSheen.useMetalness = true; // sheen requires metalness workflow
materialSheen.metalness = 0.5;

materialSheen.useSheen = true;
materialSheen.sheenMap = assets.other.resource;
materialSheen.sheen = new Color(0.9, 0.2, 0.1);
materialSheen.sheenRoughnessMap = assets.roughness.resource;
materialSheen.sheenRoughness = 1.3; // above 1 blends the map towards fully rough
materialSheen.update();

// Green pill - specular & specularity factor
const materialSpecFactor = new StandardMaterial();
materialSpecFactor.diffuse = new Color(0.6, 0.9, 0.6);
materialSpecFactor.roughness = 1.4; // above 1 blends the map towards fully rough
materialSpecFactor.useMetalness = true;
materialSpecFactor.metalness = 0.8;
materialSpecFactor.metalnessMap = assets.other.resource;

materialSpecFactor.useMetalnessSpecularColor = true;
materialSpecFactor.specularityFactor = 0.5;
materialSpecFactor.specularityFactorMap = assets.diffuse.resource;

materialSpecFactor.specularMap = assets.colors.resource;
materialSpecFactor.roughnessMap = assets.roughness.resource;
materialSpecFactor.update();

// Blue pill - AO
const materialAO = new StandardMaterial();
materialAO.diffuse = new Color(0.6, 0.6, 0.9);
materialAO.aoMap = assets.ao.resource;
materialAO.aoDetailMap = assets.hatch.resource;
materialAO.update();

createObject(-1, 0, 0, materialSheen, 0.7);
createObject(1, 0, 0, materialSpecFactor, 0.7);
createObject(0, 0, 1, materialAO, 0.7);

// Sets a pastel color of the given hue (0..1 around the color wheel) on the color
const setHue = (color, hue) => {
    const saturation = 0.45;
    const value = 0.9;
    hue -= Math.floor(hue);
    const sector = Math.floor(hue * 6);
    const f = hue * 6 - sector;
    const p = value * (1 - saturation);
    const q = value * (1 - f * saturation);
    const t = value * (1 - (1 - f) * saturation);
    switch (sector) {
        case 0:
            return color.set(value, t, p);
        case 1:
            return color.set(q, value, p);
        case 2:
            return color.set(p, value, t);
        case 3:
            return color.set(p, q, value);
        case 4:
            return color.set(t, p, value);
        default:
            return color.set(value, p, q);
    }
};

// a reused color for the pill that gets its diffuse assigned
const assignedColor = new Color();

// Update things each frame
let time = 0;
app.on('update', (dt) => {
    // Rotate camera around the objects
    time += dt;
    camera.setLocalPosition(4 * Math.sin(time * 0.5), 0, 4 * Math.cos(time * 0.5));
    camera.lookAt(Vec3.ZERO);

    // Cycle the diffuse colors through the hue wheel, the pills a third of a turn apart. Two pills
    // mutate the color returned by the getter in place and one is assigned a color, which are the
    // two ways a material property change reaches the material uniform buffer each frame.
    const hue = time * 0.1;
    setHue(materialSheen.diffuse, hue);
    materialSheen.update();
    materialSpecFactor.diffuse = setHue(assignedColor, hue + 1 / 3);
    materialSpecFactor.update();
    setHue(materialAO.diffuse, hue + 2 / 3);
    materialAO.update();
});
