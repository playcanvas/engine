// @config
//
// Demonstrates a grid of Gaussian Splat instances using the LOD system for stable performance, with a
// custom data stream storing IDs to colorize splats via a color lookup texture.
//
// @credit
// title: PLAYBOT
// author: Stephane Agullo
// source: https://superspl.at/view?id=ee6d8bc4
// license: CC BY 4.0 (http://creativecommons.org/licenses/by/4.0/)

import {
    ADDRESS_CLAMP_TO_EDGE,
    AppBase,
    AppOptions,
    Asset,
    AssetListLoader,
    Color,
    DEVICETYPE_NULL,
    Entity,
    FILLMODE_FILL_WINDOW,
    FILTER_NEAREST,
    GSPLAT_RENDERER_AUTO,
    ImageSky,
    Keyboard,
    Mouse,
    NullGraphicsDevice,
    PIXELFORMAT_R32U,
    PIXELFORMAT_RGBA32F,
    RESOLUTION_AUTO,
    TEXTURETYPE_RGBP,
    TONEMAP_ACES,
    Texture,
    TouchDevice,
    Vec3,
    createGraphicsDevice,
    featureBackground,
    featureGltfAssets,
    featureGsplat,
    featureLights,
    featureRender,
    featureScripts,
    featureTextureAssets,
    platform
} from 'playcanvas';
import { CameraControls } from 'playcanvas/scripts/esm/camera-controls.mjs';

import { data, deviceType } from 'examples/context';

const canvas = /** @type {HTMLCanvasElement} */ (document.getElementById('application-canvas'));
window.focus();

const gfxOptions = {
    deviceTypes: [deviceType],

    // Disable antialiasing as gaussian splats do not benefit from it and it's expensive
    antialias: false
};

const device =
    deviceType === DEVICETYPE_NULL ? new NullGraphicsDevice(canvas) : await createGraphicsDevice(canvas, gfxOptions);

const createOptions = new AppOptions();
createOptions.graphicsDevice = device;
createOptions.mouse = new Mouse(document.body);
createOptions.touch = new TouchDevice(document.body);
createOptions.keyboard = new Keyboard(document.body);

createOptions.features = [
    featureTextureAssets,
    featureGltfAssets,
    featureGsplat,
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

// Auto resolution: treat DPR >= 2 as high-DPI (drops to half)
const applyResolution = () => {
    const dpr = window.devicePixelRatio || 1;
    device.maxPixelRatio = dpr >= 2 ? dpr * 0.5 : dpr;
};
applyResolution();

// Ensure DPR and canvas are updated when window changes size
const resize = () => {
    applyResolution();
    app.resizeCanvas();
};
window.addEventListener('resize', resize);
app.on('destroy', () => {
    window.removeEventListener('resize', resize);
});

// Configuration for grid instances
const GRID_SIZE = 20; // N x N grid
const GRID_SPACING = 2; // spacing between instances in world units

const assets = {
    playbot: new Asset('gsplat', 'gsplat', { url: './assets/splats/playbot/lod-meta.json' }),
    envatlas: new Asset(
        'env-atlas',
        'texture',
        { url: './assets/cubemaps/helipad-env-atlas.png' },
        { type: TEXTURETYPE_RGBP, mipmaps: false }
    )
};

// Work buffer modifier to write component ID uniform to splatId stream
const workBufferModifier = {
    glsl: `
        uniform uint uComponentId;

        void modifySplatCenter(inout vec3 center) {}
        void modifySplatRotationScale(vec3 originalCenter, vec3 modifiedCenter, inout vec4 rotation, inout vec3 scale) {}
        void modifySplatColor(vec3 center, inout vec4 color) {
            writeSplatId(uvec4(uComponentId, 0u, 0u, 0u));
        }
    `,
    wgsl: `
        uniform uComponentId: u32;

        fn modifySplatCenter(center: ptr<function, vec3f>) {}
        fn modifySplatRotationScale(originalCenter: vec3f, modifiedCenter: vec3f, rotation: ptr<function, vec4f>, scale: ptr<function, vec3f>) {}
        fn modifySplatColor(center: vec3f, color: ptr<function, vec4f>) {
            writeSplatId(vec4u(uniform.uComponentId, 0u, 0u, 0u));
        }
    `
};

// Render modifier to read splatId and look up color from texture
// Only colorize splats with y > 0.2 to tint the robot but not the ground
const glslRenderModifier = `
    uniform sampler2D uColorLookup;

    void modifySplatCenter(inout vec3 center) {}
    void modifySplatRotationScale(vec3 originalCenter, vec3 modifiedCenter, inout vec4 rotation, inout vec3 scale) {}
    void modifySplatColor(vec3 center, inout vec4 color) {
        if (center.y > 0.2) {
            // Read component ID from splatId stream, and look up color from color lookup texture
            uint id = loadSplatId().r;
            vec3 tintColor = texelFetch(uColorLookup, ivec2(int(id), 0), 0).rgb;
            color.rgb *= tintColor;
        }
    }
`;

const wgslRenderModifier = `
    var uColorLookup: texture_2d<f32>;

    fn modifySplatCenter(center: ptr<function, vec3f>) {}
    fn modifySplatRotationScale(originalCenter: vec3f, modifiedCenter: vec3f, rotation: ptr<function, vec4f>, scale: ptr<function, vec3f>) {}
    fn modifySplatColor(center: vec3f, color: ptr<function, vec4f>) {
        if (center.y > 0.2) {
            // Read component ID from splatId stream, and look up color from color lookup texture
            let id = loadSplatId().r;
            let tintColor = textureLoad(uColorLookup, vec2i(i32(id), 0), 0).rgb;
            *color = vec4f((*color).rgb * tintColor, (*color).a);
        }
    }
`;

await new Promise((resolve) => {
    new AssetListLoader(Object.values(assets), app.assets).load(resolve);
});

app.start();

// Setup skydome
const sky = new ImageSky({ envLighting: assets.envatlas.resource });
app.scene.environment.sky = sky;
app.scene.background.sky = sky;
app.scene.background.blur = 0.6;
app.scene.exposure = 1.5;

// Add custom splatId stream to work buffer format (R32U)
app.scene.gsplat.format.addExtraStreams([{ name: 'splatId', format: PIXELFORMAT_R32U }]);

// Create color lookup texture (GRID_SIZE*GRID_SIZE x 1, RGBA32F) with random colors
const colorTexture = new Texture(device, {
    name: 'ColorLookup',
    width: GRID_SIZE * GRID_SIZE,
    height: 1,
    format: PIXELFORMAT_RGBA32F,
    mipmaps: false,
    minFilter: FILTER_NEAREST,
    magFilter: FILTER_NEAREST,
    addressU: ADDRESS_CLAMP_TO_EDGE,
    addressV: ADDRESS_CLAMP_TO_EDGE
});
const colorData = new Float32Array(GRID_SIZE * GRID_SIZE * 4);

// Pre-compute random base hues for each component (0 to 1)
const baseHues = new Float32Array(GRID_SIZE * GRID_SIZE);
for (let i = 0; i < GRID_SIZE * GRID_SIZE; i++) {
    baseHues[i] = Math.random();
}

// HSL to RGB conversion (attempt h in 0-1, s in 0-1, l in 0-1)
const hslToRgb = (h, s, l) => {
    let r, g, b;
    if (s === 0) {
        r = g = b = l;
    } else {
        const hue2rgb = (p, q, t) => {
            if (t < 0) t += 1;
            if (t > 1) t -= 1;
            if (t < 1 / 6) return p + (q - p) * 6 * t;
            if (t < 1 / 2) return q;
            if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
            return p;
        };
        const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
        const p = 2 * l - q;
        r = hue2rgb(p, q, h + 1 / 3);
        g = hue2rgb(p, q, h);
        b = hue2rgb(p, q, h - 1 / 3);
    }
    return [r, g, b];
};

// Set color lookup texture parameter
app.scene.gsplat.material.setParameter('uColorLookup', colorTexture);

// Function to apply or remove colorization shader (for both GLSL and WGSL)
const applyColorize = (enabled) => {
    if (enabled) {
        app.scene.gsplat.material.getShaderChunks('glsl').set('gsplatModifyVS', glslRenderModifier);
        app.scene.gsplat.material.getShaderChunks('wgsl').set('gsplatModifyVS', wgslRenderModifier);
    } else {
        app.scene.gsplat.material.getShaderChunks('glsl').delete('gsplatModifyVS');
        app.scene.gsplat.material.getShaderChunks('wgsl').delete('gsplatModifyVS');
    }
    app.scene.gsplat.material.update();
};

data.on('renderer:set', () => {
    app.scene.gsplat.renderer = data.get('renderer');
    const current = app.scene.gsplat.currentRenderer;
    if (current !== data.get('renderer')) {
        setTimeout(() => data.set('renderer', current), 0);
    }
});
data.set('renderer', GSPLAT_RENDERER_AUTO);

// Initialize colorize setting (enabled by default)
data.set('colorize', data.get('colorize') !== false);
applyColorize(data.get('colorize'));

data.on('colorize:set', () => {
    applyColorize(data.get('colorize'));
});

// Enable rotation-based LOD updates and behind-camera penalty
app.scene.gsplat.lodUpdateAngle = 90;
app.scene.gsplat.lodBehindPenalty = 4;

// Allow rendering with lower LOD quality when optimal is not yet loaded
app.scene.gsplat.lodUnderfillLimit = 10;

data.set('splatBudget', platform.mobile ? 1 : 3);

// Create grid of instances centered around origin on XZ plane
const half = (GRID_SIZE - 1) * 0.5;

// Create a grid of playbot instances
let componentIndex = 0;
for (let z = 0; z < GRID_SIZE; z++) {
    for (let x = 0; x < GRID_SIZE; x++) {
        const entity = new Entity(`playbot-${x}-${z}`);
        entity.addComponent('gsplat', {
            asset: assets.playbot
        });
        const px = (x - half) * GRID_SPACING;
        const pz = (z - half) * GRID_SPACING;
        entity.setLocalPosition(px, 0, pz);
        entity.setLocalEulerAngles(180, 0, 0);
        app.root.addChild(entity);
        const gs = /** @type {any} */ (entity.gsplat);
        gs.setParameter('uComponentId', componentIndex);
        gs.setWorkBufferModifier(workBufferModifier);
        componentIndex++;
    }
}

const applySplatBudget = () => {
    const millions = data.get('splatBudget');
    app.scene.gsplat.splatBudget = Math.round(millions * 1000000);
};

applySplatBudget();
data.on('splatBudget:set', applySplatBudget);

// Create a camera with fly controls
const camera = new Entity('camera');
camera.addComponent('camera', {
    clearColor: new Color(0.2, 0.2, 0.2),
    fov: 75,
    toneMapping: TONEMAP_ACES
});

camera.setLocalPosition(4, 2.6, 4);
app.root.addChild(camera);

camera.addComponent('script');
const cc = /** @type { CameraControls} */ (camera.script.create(CameraControls));
Object.assign(cc, {
    sceneSize: 500,
    moveSpeed: 1.5,
    moveFastSpeed: 5,
    enableOrbit: false,
    enablePan: false,
    focusPoint: new Vec3(2, 0.6, 0)
});

// Update HUD stats and animate colors every frame
let currentTime = 0;
app.on('update', (dt) => {
    currentTime += dt;

    // Animate color texture using HSL hue rotation for saturated colors
    const hueShift = currentTime * 0.1; // Rotate hue over time
    for (let i = 0; i < GRID_SIZE * GRID_SIZE; i++) {
        const hue = (baseHues[i] + hueShift) % 1.0;
        const rgb = hslToRgb(hue, 1.0, 0.2); // Full saturation, low lightness
        colorData[i * 4 + 0] = rgb[0] * 2.0;
        colorData[i * 4 + 1] = rgb[1] * 2.0;
        colorData[i * 4 + 2] = rgb[2] * 2.0;
    }
    colorTexture.write(colorData);

    // stats
    data.set('data.stats.gsplats', app.stats.frame.gsplats.toLocaleString());
});
