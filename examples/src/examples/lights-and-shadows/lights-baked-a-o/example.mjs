// @config
//
// @credit
// title: House Scene
// author: Sketchfab
// source: https://sketchfab.com/3d-models/house-scene-52772448c62348e0a4951b51758d5587
// license: CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/)

import {
    AppBase,
    AppOptions,
    Asset,
    AssetListLoader,
    BAKE_COLOR,
    Color,
    ConstantSky,
    DEVICETYPE_NULL,
    Entity,
    FILLMODE_FILL_WINDOW,
    ImageSky,
    Mouse,
    NullGraphicsDevice,
    RESOLUTION_AUTO,
    SHADOW_PCF3_32F,
    TEXTURETYPE_RGBP,
    TouchDevice,
    Vec2,
    Vec3,
    createGraphicsDevice,
    featureBackground,
    featureCubemapAssets,
    featureGltfAssets,
    featureLightmapper,
    featureLights,
    featureRender,
    featureScripts,
    featureTextureAssets
} from 'playcanvas';
import { CameraControls } from 'playcanvas/scripts/esm/camera-controls.mjs';

import { data, deviceType } from 'examples/context';

/**
 * @import { RenderComponent } from 'playcanvas'
 */

const canvas = /** @type {HTMLCanvasElement} */ (document.getElementById('application-canvas'));
window.focus();

const assets = {
    helipad: new Asset(
        'helipad-env-atlas',
        'texture',
        { url: './assets/cubemaps/helipad-env-atlas.png' },
        { type: TEXTURETYPE_RGBP, mipmaps: false }
    ),
    house: new Asset('house', 'gltf', { url: './assets/models/house.glb' })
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
    featureLightmapper,
    featureScripts,
    featureRender,
    featureCubemapAssets,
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

// Setup skydome - this is the main source of ambient light
const sky = new ImageSky({ envLighting: assets.helipad.resource });
app.scene.environment.sky = sky;
app.scene.environment.intensity = 0.6;
app.scene.background.sky = sky;
app.scene.background.intensity = 0.6;
app.scene.background.blur = 0.6;

// If skydome cubemap is disabled using HUD, a constant ambient color is used instead
const ambientSky = new ConstantSky(new Color(0.1, 0.3, 0.4));

// Instantiate the house model, which has unwrapped texture coordinates for lightmap in UV1
const house = assets.house.resource.instantiateRenderEntity();
house.setLocalScale(100, 100, 100);
app.root.addChild(house);

// Change its materials to lightmapping
/** @type {Array<RenderComponent>} */
const renders = house.findComponents('render');
renders.forEach((render) => {
    render.castShadows = true;
    render.castShadowsLightmap = true;
    render.lightmapped = true;
});

// Directional light
const lightDirectional = new Entity('Directional');
lightDirectional.addComponent('light', {
    type: 'directional',

    // Disable to not have shadow map updated every frame,
    // as the scene does not have dynamically lit objects
    affectDynamic: false,

    affectLightmapped: true,
    castShadows: true,
    shadowDistance: 100,
    shadowResolution: 2048,
    shadowType: SHADOW_PCF3_32F,
    color: new Color(0.7, 0.7, 0.5),
    intensity: 2.8
});
app.root.addChild(lightDirectional);
lightDirectional.setLocalEulerAngles(-145, 0, -30);

// Create an entity with a omni light component that is configured as a baked light
const lightOmni = new Entity('Omni');
lightOmni.addComponent('light', {
    type: 'omni',
    affectDynamic: false,
    affectLightmapped: true,
    bake: true,
    castShadows: true,
    shadowDistance: 25,
    shadowResolution: 512,
    shadowType: SHADOW_PCF3_32F,
    color: Color.YELLOW,
    range: 25,
    intensity: 0.79
});
lightOmni.setLocalPosition(-4, 10, 5);
app.root.addChild(lightOmni);

// Create an entity with a spot light component that is configured as a baked light
const lightSpot = new Entity('Spot');
lightSpot.addComponent('light', {
    type: 'spot',
    affectDynamic: false,
    affectLightmapped: true,
    bake: true,
    castShadows: true,
    shadowDistance: 50,
    shadowResolution: 512,
    shadowType: SHADOW_PCF3_32F,
    color: Color.RED,
    range: 10,
    intensity: 2.5
});
lightSpot.setLocalPosition(-5, 10, -7.5);
// a light shines along the negative z-axis of its entity, so it is turned to point down
lightSpot.setLocalEulerAngles(-90, 0, 0);
app.root.addChild(lightSpot);

// Create an entity with a camera component
const camera = new Entity();
camera.addComponent('camera', {
    clearColor: new Color(0.4, 0.45, 0.5),
    farClip: 100,
    nearClip: 1
});
camera.setLocalPosition(41.67, 20.45, 41.67);

// Add camera controls
camera.addComponent('script');
camera.script.create(CameraControls, {
    properties: {
        enableFly: false,
        focusPoint: new Vec3(0, 9.17, 0),
        pitchRange: new Vec2(-90, 90),
        zoomRange: new Vec2(0.01, 60)
    }
});
app.root.addChild(camera);

// lightmap baking properties
const bakeType = BAKE_COLOR;
app.scene.lightmapMode = bakeType;
app.scene.lightmapMaxResolution = 1024;

// Multiplier for lightmap resolution
app.scene.lightmapSizeMultiplier = 512;

// Bake when settings change or GPU-generated lightmaps need restoring
let needBake = false;

device.on('devicerestored', () => {
    needBake = true;
});

// Handle data changes from HUD to modify baking properties
data.on('*:set', (/** @type {string} */ path, value) => {
    let bakeSettingChanged = true;
    const pathArray = path.split('.');

    // Ambient light
    if (pathArray[1] === 'ambient') {
        if (pathArray[2] === 'cubemap') {
            // Enable / disable cubemap
            app.scene.environment.sky = value ? sky : ambientSky;
            app.scene.environment.intensity = value ? 0.6 : 1;
            app.scene.background.sky = value ? sky : null;
        } else if (pathArray[2] === 'hemisphere') {
            // Switch between smaller upper hemisphere and full sphere
            app.scene.ambientBakeSpherePart = value ? 0.4 : 1;
        } else {
            // All other values are set directly on the scene
            app.scene[pathArray[2]] = value;
        }
    } else if (pathArray[1] === 'directional') {
        lightDirectional.light[pathArray[2]] = value;
    } else if (pathArray[1] === 'settings') {
        app.scene[pathArray[2]] = value;
    } else if (pathArray[1] === 'other') {
        lightOmni.light[pathArray[2]] = value;
        lightSpot.light[pathArray[2]] = value;
    } else {
        // Don't rebake if stats change
        bakeSettingChanged = false;
    }

    // Trigger bake on the next frame if relevant settings were changes
    needBake ||= bakeSettingChanged;
});

// Bake properties connected to the HUD
data.set('data', {
    settings: {
        lightmapFilterEnabled: true,
        lightmapFilterRange: 10,
        lightmapFilterSmoothness: 0.2
    },
    ambient: {
        ambientBake: true,
        cubemap: true,
        hemisphere: true,
        ambientBakeNumSamples: 20,
        ambientBakeOcclusionContrast: 0.2,
        ambientBakeOcclusionBrightness: -0.1
    },
    directional: {
        enabled: true,
        bake: true,
        bakeNumSamples: 15,
        bakeArea: 10
    },
    other: {
        enabled: true
    },
    stats: {
        duration: ''
    }
});

// Set an update function on the app's update event
app.on('update', (_dt) => {
    // Bake lightmaps when requested
    if (needBake) {
        needBake = false;
        app.lightmapper.bake(null, bakeType);

        // Update stats with the bake duration
        data.set('data.stats.duration', `${app.lightmapper.stats.totalRenderTime.toFixed(1)}ms`);
    }
});
