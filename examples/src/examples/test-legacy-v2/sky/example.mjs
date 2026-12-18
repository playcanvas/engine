// @config
//
// The sky and environment API of engine V2, kept by featureLegacySky. The examples in this category
// test the deprecated APIs, and are removed with them. The API control switches between the legacy
// calls and the current ones, which should light the spheres the same. Debug builds report each
// deprecated call.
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
    EnvLighting,
    EnvLightingGenerator,
    FILLMODE_FILL_WINDOW,
    Mouse,
    NullGraphicsDevice,
    RESOLUTION_AUTO,
    StandardMaterial,
    TONEMAP_ACES,
    TouchDevice,
    Vec3,
    createGraphicsDevice,
    featureLegacySky,
    featureRender,
    featureScripts,
    featureTextureAssets
} from 'playcanvas';
import { CameraControls } from 'playcanvas/scripts/esm/camera-controls.mjs';

import { data, deviceType } from 'examples/context';

/**
 * @import { Texture } from 'playcanvas'
 */

const canvas = /** @type {HTMLCanvasElement} */ (document.getElementById('application-canvas'));
window.focus();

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

// featureLegacySky brings the deprecated sky and environment API
createOptions.features = [featureTextureAssets, featureScripts, featureRender, featureLegacySky];

const app = new AppBase(canvas);
app.init(createOptions);

app.setCanvasFillMode(FILLMODE_FILL_WINDOW);
app.setCanvasResolution(RESOLUTION_AUTO);

const resize = () => app.resizeCanvas();
window.addEventListener('resize', resize);
app.on('destroy', () => {
    window.removeEventListener('resize', resize);
});

const assets = {
    hdri: new Asset('hdri', 'texture', { url: './assets/hdri/wide-street.hdr' }, { mipmaps: false })
};

await new Promise((resolve) => {
    new AssetListLoader(Object.values(assets), app.assets).load(resolve);
});

app.start();

data.set('api', 'legacy');

// The environment lighting of the HDRI, generated with the legacy calls or the current ones
const generateLighting = (/** @type {Texture} */ source) => {
    if (data.get('api') === 'legacy') {
        const lighting = EnvLighting.generateLightingSource(source);
        const envAtlas = EnvLighting.generateAtlas(lighting);
        lighting.destroy();
        return envAtlas;
    }

    const envAtlas = EnvLightingGenerator.createTarget(app.graphicsDevice);
    const generator = new EnvLightingGenerator(app.graphicsDevice);
    generator.fromTexture(source, envAtlas);
    generator.destroy();
    return envAtlas;
};

const applyHdri = () => {
    const source = assets.hdri.resource;
    app.scene.skybox?.destroy();
    app.scene.skybox = EnvLighting.generateSkyboxCubemap(source);
    app.scene.envAtlas?.destroy();
    app.scene.envAtlas = generateLighting(source);
};
applyHdri();
device.on('devicerestored', applyHdri);

// A row of metal spheres from smooth to rough, showing every level of the environment lighting
const count = 6;
for (let i = 0; i < count; i++) {
    const material = new StandardMaterial();
    material.useMetalness = true;
    material.metalness = 1;
    material.roughness = i / (count - 1);
    material.diffuse = new Color(0.95, 0.94, 0.91);
    material.update();

    const sphere = new Entity(`sphere-${i}`);
    sphere.addComponent('render', { type: 'sphere', material });
    sphere.setLocalPosition((i - (count - 1) / 2) * 1.2, 0, 0);
    app.root.addChild(sphere);
}

const camera = new Entity();
camera.addComponent('camera', {
    fov: 45,
    toneMapping: TONEMAP_ACES
});
camera.addComponent('script');
camera.setLocalPosition(0, 0.5, 7);
app.root.addChild(camera);
camera.script.create(CameraControls, {
    properties: {
        focusPoint: Vec3.ZERO,
        enableFly: false
    }
});

const apiEvent = data.on('api:set', applyHdri);
app.on('destroy', () => {
    apiEvent.unbind();
});
