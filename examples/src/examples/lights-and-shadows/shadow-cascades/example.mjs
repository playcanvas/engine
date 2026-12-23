// @config
//
// @credit
// title: Terrain Low Poly
// author: Sketchfab
// source: https://sketchfab.com/3d-models/terrain-low-poly-248b21331315466e98d20c441935d99d
// license: CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/)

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
    Mouse,
    NullGraphicsDevice,
    RESOLUTION_AUTO,
    SHADOWUPDATE_NONE,
    SHADOWUPDATE_THISFRAME,
    SHADOW_PCF3_32F,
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

import { data, deviceType } from 'examples/context';

const canvas = /** @type {HTMLCanvasElement} */ (document.getElementById('application-canvas'));
window.focus();

const assets = {
    terrain: new Asset('terrain', 'gltf', { url: './assets/models/terrain.glb' }),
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

await new Promise((resolve) => {
    new AssetListLoader(Object.values(assets), app.assets).load(resolve);
});

app.start();

data.set('settings', {
    light: {
        numCascades: 4, // number of cascades
        shadowResolution: 2048, // shadow map resolution storing 4 cascades
        cascadeDistribution: 0.5, // distribution of cascade distances to prefer sharpness closer to the camera
        cascadeBlend: 0.1, // blend between cascades and fade out distant shadows
        shadowType: SHADOW_PCF3_32F, // shadow filter type
        vsmBlurSize: 11, // shader filter blur size for VSM shadows
        penumbraSize: 0.02, // PCSS world-space light area size
        penumbraFalloff: 4, // PCSS softening curve falloff
        shadowSamples: 16, // PCSS and PCF Vogel filter samples
        shadowFilterRadius: 3, // PCF Vogel filter radius in shadow map texels
        shadowBlockerSamples: 16, // PCSS blocker search samples
        everyFrame: true // true if all cascades update every frame
    }
});

// Set the canvas to fill the window and automatically change resolution to be the same as the canvas size
app.setCanvasFillMode(FILLMODE_FILL_WINDOW);
app.setCanvasResolution(RESOLUTION_AUTO);

// Ensure canvas is resized when window changes size
const resize = () => app.resizeCanvas();
window.addEventListener('resize', resize);
app.on('destroy', () => {
    window.removeEventListener('resize', resize);
});

// Setup skydome
const sky = new ImageSky({ envLighting: assets.helipad.resource });
app.scene.environment.sky = sky;
app.scene.environment.rotation.setFromEulerAngles(0, -70, 0);
app.scene.background.sky = sky;
app.scene.background.rotation.setFromEulerAngles(0, -70, 0);
app.scene.background.setBlurLevel(3);

// Instantiate the terrain
/** @type {Entity} */
const terrain = assets.terrain.resource.instantiateRenderEntity();
terrain.setLocalScale(30, 30, 30);
app.root.addChild(terrain);

// Get the clouds so that we can animate them
const srcClouds = /** @type {Entity[]} */ (
    terrain.find((/** @type {Entity} */ node) => {
        const isCloud = node.name.includes('Icosphere');

        if (isCloud) {
            // No shadow receiving for clouds
            node.render.receiveShadows = false;
        }

        return isCloud;
    })
);

// Clone some additional clouds
/** @type {Array<Entity>} */
const clouds = [];
srcClouds.forEach((cloud) => {
    clouds.push(cloud);

    for (let i = 0; i < 3; i++) {
        /** @type {Entity} */
        const clone = cloud.clone();
        cloud.parent.addChild(clone);
        clouds.push(clone);
    }
});

// Shuffle the array to give clouds random order
clouds.sort(() => Math.random() - 0.5);

// Create an Entity with a camera component
const camera = new Entity();
camera.addComponent('camera', {
    clearColor: new Color(0.9, 0.9, 0.9),
    farClip: 3000, // keep geometry visible beyond the light's shadow distance
    toneMapping: TONEMAP_ACES
});

// And position it in the world
camera.setLocalPosition(431.37, 213, 23.86);

// Add camera controls
camera.addComponent('script');
camera.script.create(CameraControls, {
    properties: {
        enableFly: false,
        focusPoint: new Vec3(-4.47, 37.15, 27.63),
        pitchRange: new Vec2(-90, 90),
        zoomRange: new Vec2(0.01, 1800)
    }
});
app.root.addChild(camera);

// Create a directional light casting cascaded shadows
const { everyFrame, ...lightSettings } = data.get('settings.light');
const dirLight = new Entity('Cascaded Light');
dirLight.addComponent('light', {
    ...{
        type: 'directional',
        color: Color.WHITE,
        intensity: 1.0,

        // Enable shadow casting
        castShadows: true,
        shadowDistance: 1000
    },
    ...lightSettings
});
app.root.addChild(dirLight);
dirLight.setLocalEulerAngles(-45, 350, 20);

// Update mode of cascades
let updateEveryFrame = everyFrame;

// Handle HUD changes - update properties on the light
data.on('*:set', (/** @type {string} */ path, value) => {
    const pathArray = path.split('.');

    if (pathArray[2] === 'everyFrame') {
        updateEveryFrame = value;
    } else {
        dirLight.light[pathArray[2]] = value;
    }
});

const cloudSpeed = 0.2;
let frameNumber = 0;
let time = 0;
app.on('update', (/** @type {number} */ dt) => {
    time += dt;

    if (updateEveryFrame) {
        // No per cascade rendering control
        dirLight.light.shadowUpdateOverrides = null;
    } else {
        // Set up shadow update overrides, nearest cascade updates each frame, then next one every 5 and so on
        dirLight.light.shadowUpdateOverrides = [
            SHADOWUPDATE_THISFRAME,
            frameNumber % 5 === 0 ? SHADOWUPDATE_THISFRAME : SHADOWUPDATE_NONE,
            frameNumber % 10 === 0 ? SHADOWUPDATE_THISFRAME : SHADOWUPDATE_NONE,
            frameNumber % 15 === 0 ? SHADOWUPDATE_THISFRAME : SHADOWUPDATE_NONE
        ];
    }

    // Move the clouds around
    clouds.forEach((cloud, index) => {
        const redialOffset = (index / clouds.length) * (6.24 / cloudSpeed);
        const radius = 9 + 4 * Math.sin(redialOffset);
        const cloudTime = time + redialOffset;
        cloud.setLocalPosition(
            2 + radius * Math.sin(cloudTime * cloudSpeed),
            4,
            -5 + radius * Math.cos(cloudTime * cloudSpeed)
        );
    });

    frameNumber++;
});
