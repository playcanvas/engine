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
    Keyboard,
    Mouse,
    NullGraphicsDevice,
    RESOLUTION_AUTO,
    SHADERLANGUAGE_GLSL,
    SHADERLANGUAGE_WGSL,
    StandardMaterial,
    TEXTURETYPE_RGBP,
    TONEMAP_ACES,
    TRACEID_SHADER_COMPILE,
    TouchDevice,
    Tracing,
    Vec3,
    createGraphicsDevice,
    featureAreaLights,
    featureBackground,
    featureGltfAssets,
    featureLights,
    featureRender,
    featureTextureAssets
} from 'playcanvas';

import { deviceType } from 'examples/context';

/**
 * @import { RenderComponent } from 'playcanvas'
 */

const canvas = /** @type {HTMLCanvasElement} */ (document.getElementById('application-canvas'));
window.focus();

// This example serves as a test framework for large shader compilation speed test. Enable tracking for it.
Tracing.set(TRACEID_SHADER_COMPILE, true);

const assets = {
    color: new Asset('color', 'texture', { url: './assets/textures/seaside-rocks01-color.jpg' }, { srgb: true }),
    normal: new Asset('normal', 'texture', { url: './assets/textures/seaside-rocks01-normal.jpg' }),
    roughness: new Asset('roughness', 'texture', { url: './assets/textures/seaside-rocks01-roughness.jpg' }),
    helipad: new Asset(
        'helipad-env-atlas',
        'texture',
        { url: './assets/cubemaps/helipad-env-atlas.png' },
        { type: TEXTURETYPE_RGBP, mipmaps: false }
    )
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
    featureAreaLights,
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

/**
 * helper function to create a primitive with shape type, position, scale, color
 * @param {RenderComponent['type']} primitiveType - The primitive type.
 * @param {Vec3} position - The position.
 * @param {Vec3} scale - The scale.
 * @param {any} assetManifest - The asset manifest.
 * @param {boolean} [id] - Prevent shader compilation caching.
 * @returns {Entity} The entity.
 */
function createPrimitive(primitiveType, position, scale, assetManifest, id = false) {
    // Create material of specified color
    const material = new StandardMaterial();
    material.roughness = 1.6; // above 1 blends the map towards fully rough
    material.useMetalness = true;

    material.diffuseMap = assetManifest.color.resource;
    material.normalMap = assetManifest.normal.resource;
    material.roughnessMap = assetManifest.roughness.resource;
    material.metalness = 0.4;

    material.diffuseMapTiling.set(7, 7);
    material.normalMapTiling.set(7, 7);
    material.roughnessMapTiling.set(7, 7);

    // Do a small update to a chunk to generate unique shader each time, to avoid any shader compilation caching
    if (id) {
        const random = Math.random();
        material.getShaderChunks(SHADERLANGUAGE_GLSL).set(
            'viewDirPS',
            `
                    void getViewDir() {
                        dViewDirW = normalize(view_position - vPositionW);
                        dViewDirW.x += 0.00001 * ${random};
                    }
                `
        );
        material.getShaderChunks(SHADERLANGUAGE_WGSL).set(
            'viewDirPS',
            `
                    fn getViewDir() {
                        dViewDirW = normalize(uniform.view_position - vPositionW);
                        dViewDirW.x += 0.00001 * ${random};
                    }
                `
        );
    }

    material.update();

    // Create primitive
    const primitive = new Entity();
    primitive.addComponent('render', {
        type: primitiveType,
        material: material
    });

    // Set position and scale and add it to scene
    primitive.setLocalPosition(position);
    primitive.setLocalScale(scale);
    app.root.addChild(primitive);

    return primitive;
}

// Enable area lights which are disabled by default for clustered lighting
app.scene.lighting.areaLightsEnabled = true;

// Setup skydome
const sky = new ImageSky({ envLighting: assets.helipad.resource });
app.scene.environment.sky = sky;
app.scene.environment.intensity = 0.7;
app.scene.background.sky = sky;
app.scene.background.intensity = 0.7;
app.scene.background.setBlurLevel(1);

// Create ground plane
createPrimitive('plane', new Vec3(0, 0, 0), new Vec3(20, 20, 20), assets);

// Create the camera, which renders entities
const camera = new Entity();
camera.addComponent('camera', {
    clearColor: new Color(0.2, 0.2, 0.2),
    fov: 60,
    farClip: 100000,
    toneMapping: TONEMAP_ACES
});
app.root.addChild(camera);
camera.setLocalPosition(0, 15, 40);
camera.lookAt(0, 0, 0);

// Generate a grid of spheres, each with a unique material / shader
for (let x = -10; x <= 10; x += 6) {
    for (let y = -10; y <= 10; y += 6) {
        const pos = new Vec3(x, 0.6, y);
        createPrimitive('sphere', pos, new Vec3(1, 1, 1), assets, true);
    }
}

// Create some omni lights
const count = 10;
/** @type {Array<Entity>} */
const lights = [];
for (let i = 0; i < count; i++) {
    const color = new Color(Math.random(), Math.random(), Math.random(), 1);
    const light = new Entity();
    light.addComponent('light', {
        type: 'spot',
        color: color,
        intensity: 4,
        range: 16,
        castShadows: false
    });

    // Attach a render component with a small cone to each light
    const material = new StandardMaterial();
    material.emissive = color;
    material.update();

    light.addComponent('render', {
        type: 'sphere',
        material: material
    });
    light.setLocalScale(0.5, 0.5, 0.5);

    // a light shines along the negative z-axis of its entity, so it is turned to point down
    light.setLocalEulerAngles(-90, 0, 0);
    app.root.addChild(light);
    lights.push(light);
}

// Update things each frame
let time = 0;
app.on('update', (/** @type {number} */ dt) => {
    time += dt;

    // Orbit spot lights around
    lights.forEach((light, i) => {
        const angle = (i / lights.length) * Math.PI * 2;
        light.setLocalPosition(8 * Math.sin(time + angle), 4, 8 * Math.cos(time + angle));
    });
});
