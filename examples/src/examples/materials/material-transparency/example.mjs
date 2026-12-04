import {
    AppBase,
    AppOptions,
    Asset,
    AssetListLoader,
    BLEND_NORMAL,
    Color,
    DEVICETYPE_NULL,
    DISPLAYFORMAT_LDR_SRGB,
    DITHER_BAYER2,
    DITHER_BAYER4,
    DITHER_BAYER8,
    DITHER_BAYER16,
    DITHER_BLUENOISE,
    DITHER_IGNNOISE,
    DITHER_NONE,
    ELEMENTTYPE_TEXT,
    ElementComponentSystem,
    Entity,
    FILLMODE_FILL_WINDOW,
    FontHandler,
    LightComponentSystem,
    NullGraphicsDevice,
    RESOLUTION_AUTO,
    RenderComponentSystem,
    StandardMaterial,
    TONEMAP_LINEAR,
    createGraphicsDevice,
    featureTextureAssets
} from 'playcanvas';

import { deviceType } from 'examples/context';

const canvas = /** @type {HTMLCanvasElement} */ (document.getElementById('application-canvas'));
window.focus();

const assets = {
    font: new Asset('font', 'font', { url: './assets/fonts/roboto-regular.json' })
};

const gfxOptions = {
    deviceTypes: [deviceType],

    // Disable anti-aliasing to make dithering more pronounced
    antialias: false,

    // Use sRGB for display format (only supported on WebGPU, fallbacks to LDR on WebGL2)
    displayFormat: DISPLAYFORMAT_LDR_SRGB
};

const device =
    deviceType === DEVICETYPE_NULL ? new NullGraphicsDevice(canvas) : await createGraphicsDevice(canvas, gfxOptions);

// Make dithering more pronounced by rendering to lower resolution
device.maxPixelRatio = 1;

const createOptions = new AppOptions();
createOptions.graphicsDevice = device;

createOptions.features = [featureTextureAssets];

createOptions.componentSystems = [RenderComponentSystem, LightComponentSystem, ElementComponentSystem];
createOptions.resourceHandlers = [FontHandler];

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

// Create an entity with a camera component
const camera = new Entity();
camera.addComponent('camera', {
    clearColor: Color.BLACK,
    toneMapping: TONEMAP_LINEAR
});
camera.translate(0, -0.5, 16);
camera.rotate(0, 0, 0);
app.root.addChild(camera);

const NUM_SPHERES_X = 7;
const NUM_SPHERES_Z = 10;

const ditherOptions = [
    DITHER_NONE,
    DITHER_BAYER2,
    DITHER_BAYER4,
    DITHER_BAYER8,
    DITHER_BAYER16,
    DITHER_BLUENOISE,
    DITHER_IGNNOISE
];

/**
 * @param {number} x - The x coordinate.
 * @param {number} z - The z coordinate.
 */
const createSphere = (x, z) => {
    const material = new StandardMaterial();
    material.name = `material-${ditherOptions[x]}-${z}`;
    material.emissive = new Color(1, 0, 0);
    material.specular = new Color(1, 1, 1);
    material.metalness = 0.0;
    material.gloss = 0.5;
    material.useMetalness = true;

    if (ditherOptions[x] === DITHER_NONE) {
        // Alpha blending material
        material.blendType = BLEND_NORMAL;
    } else {
        // Alpha dithering material
        material.opacityDither = ditherOptions[x];
    }

    // We want the spheres to seem to fade out in a linear fashion, so we need to convert
    // The perceived opacity value from sRGB to linear space
    const perceivedOpacity = (z + 1) / NUM_SPHERES_Z;
    const linearOpacity = Math.pow(perceivedOpacity, 2.2);
    material.opacity = linearOpacity;

    material.update();

    const sphere = new Entity(`entity-${ditherOptions[x]}-${z}`);
    sphere.addComponent('render', {
        material: material,
        type: 'sphere'
    });
    sphere.setLocalPosition(1.5 * (x - (NUM_SPHERES_X - 1) * 0.5), z - (NUM_SPHERES_Z - 1) * 0.5, 0);
    sphere.setLocalScale(0.9, 0.9, 0.9);
    app.root.addChild(sphere);
};
/**
 * @param {Asset} fontAsset - The font asset.
 * @param {string} message - The message.
 * @param {number} x - The x coordinate.
 * @param {number} y - The y coordinate.
 */
const createText = (fontAsset, message, x, y) => {
    // Create a text element-based entity
    const text = new Entity();
    text.addComponent('element', {
        anchor: [0.5, 0.5, 0.5, 0.5],
        fontAsset: fontAsset,
        fontSize: 0.3,
        pivot: [0.5, 0.5],
        text: message,
        type: ELEMENTTYPE_TEXT
    });
    text.setLocalPosition(x, y, 0);
    app.root.addChild(text);
};

for (let i = 0; i < NUM_SPHERES_X; i++) {
    for (let j = 0; j < NUM_SPHERES_Z; j++) {
        createSphere(i, j);
    }
}

const y = (NUM_SPHERES_Z + 1) * -0.5;
const labels = [
    'Alpha\nBlend',
    'Bayer2\nDither',
    'Bayer4\nDither',
    'Bayer8\nDither',
    'Bayer16\nDither',
    'Blue-noise\nDither',
    'IGN-noise\nDither'
];
labels.forEach((label, i) => {
    createText(assets.font, label, 1.5 * (i - (NUM_SPHERES_X - 1) * 0.5), y);
});
