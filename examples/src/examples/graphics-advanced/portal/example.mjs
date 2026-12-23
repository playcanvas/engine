// @config
//
// @credit
// title: Portal Frame
// author: Sketchfab
// source: https://sketchfab.com/3d-models/portal-frame-da34b37a224e4e49b307c0b17a50af2c
// license: CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/)

import {
    AppBase,
    AppOptions,
    Asset,
    AssetListLoader,
    CameraFrame,
    Color,
    DEVICETYPE_NULL,
    Entity,
    FILLMODE_FILL_WINDOW,
    FUNC_EQUAL,
    FUNC_NOTEQUAL,
    ImageSky,
    Layer,
    NullGraphicsDevice,
    RESOLUTION_AUTO,
    STENCILOP_INCREMENT,
    StandardMaterial,
    StencilParameters,
    TEXTURETYPE_RGBP,
    TONEMAP_ACES,
    createGraphicsDevice,
    createScript,
    featureBackground,
    featureGltfAssets,
    featureLights,
    featureRender,
    featureScripts,
    featureTextureAssets
} from 'playcanvas';

import { data, deviceType } from 'examples/context';

/**
 * @import { RenderComponent, ScriptType } from 'playcanvas'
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
    portal: new Asset('portal', 'gltf', { url: './assets/models/portal.glb' }),
    statue: new Asset('statue', 'gltf', { url: './assets/models/statue.glb' }),
    bitmoji: new Asset('bitmoji', 'gltf', { url: './assets/models/bitmoji.glb' })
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

// Set the skybox, and the environment lighting, from the helipad environment atlas: a prefiltered
// texture in the RGBP encoding
const sky = new ImageSky({ envLighting: assets.helipad.resource });
app.scene.environment.sky = sky;
app.scene.environment.intensity = 0.7;
app.scene.background.sky = sky;
app.scene.background.intensity = 0.7;
app.scene.background.setBlurLevel(1);

////////////////////////////////
// Script to rotate the scene //
////////////////////////////////
const Rotator = createScript('rotator');

let t = 0;

Rotator.prototype.update = function (/** @type {number} */ dt) {
    t += dt;
    this.entity.setEulerAngles(0, Math.sin(t) * 40, 0);
};

//////////////////////////////////////////////////
// Script to set up rendering the portal itself //
//////////////////////////////////////////////////
const Portal = createScript('portal');

// Initialize code called once per entity
Portal.prototype.initialize = function () {
    // Increment value in stencil (from 0 to 1) for stencil geometry
    const stencil = new StencilParameters({
        zpass: STENCILOP_INCREMENT
    });

    // Set the stencil and other parameters on all materials
    /** @type {Array<RenderComponent>} */
    const renders = this.entity.findComponents('render');
    renders.forEach((render) => {
        for (const meshInstance of render.meshInstances) {
            const mat = meshInstance.material;
            mat.stencilBack = mat.stencilFront = stencil;

            // We only want to write to the stencil buffer
            mat.depthWrite = false;
            mat.redWrite = mat.greenWrite = mat.blueWrite = mat.alphaWrite = false;
            mat.update();
        }
    });
};

/////////////////////////////////////////////////////////////////////////////
// Script to set stencil options for entities inside or outside the portal //
/////////////////////////////////////////////////////////////////////////////

const PortalGeometry = createScript('portalGeometry');

PortalGeometry.attributes.add('inside', {
    type: 'boolean',
    default: true,
    title: 'True indicating the geometry is inside the portal, false for outside'
});

PortalGeometry.prototype.initialize = /** @this {ScriptType & { inside: boolean }} */ function () {
    // Based on value in the stencil buffer (0 outside, 1 inside), either render
    // The geometry when the value is equal, or not equal to zero.
    const stencil = new StencilParameters({
        func: this.inside ? FUNC_NOTEQUAL : FUNC_EQUAL,
        ref: 0
    });

    // Set the stencil parameters on all materials
    /** @type {Array<RenderComponent>} */
    const renders = this.entity.findComponents('render');
    renders.forEach((render) => {
        for (const meshInstance of render.meshInstances) {
            meshInstance.material.stencilBack = meshInstance.material.stencilFront = stencil;
        }
    });
};

/////////////////////////////////////////////////////////////////////////////

// Find world layer - majority of objects render to this layer
const worldLayer = app.scene.layers.getLayerByName('World');

// Find skybox layer - to enable it for the camera
const skyboxLayer = app.scene.layers.getLayerByName('Skybox');

const uiLayer = app.scene.layers.getLayerByName('UI');

// Portal layer - this is where the portal geometry is written to the stencil
// Buffer, and this needs to render first, so insert it before the world layer
const portalLayer = new Layer({ name: 'Portal' });
app.scene.layers.insert(portalLayer, 0);

// Create an Entity with a camera component
// This camera renders both world and portal layers
const camera = new Entity();
camera.addComponent('camera', {
    layers: [worldLayer.id, portalLayer.id, skyboxLayer.id, uiLayer.id],
    toneMapping: TONEMAP_ACES
});
camera.setLocalPosition(7, 5.5, 7.1);
camera.setLocalEulerAngles(-27, 45, 0);
app.root.addChild(camera);

// ------ Camera frame (optional), stencil + MSAA — default off ------

/** @type {CameraFrame|null} */
let cameraFrame = null;

data.set('cameraFrame', false);
data.on('cameraFrame:set', () => {
    if (data.get('cameraFrame')) {
        if (!cameraFrame) {
            cameraFrame = new CameraFrame(app, camera.camera);
            cameraFrame.rendering.stencil = true;
            cameraFrame.rendering.samples = 4;
            cameraFrame.rendering.toneMapping = camera.camera.toneMapping;
        }
        cameraFrame.enabled = true;
        cameraFrame.update();
    } else if (cameraFrame) {
        cameraFrame.destroy();
        cameraFrame = null;
    }
});

// ------------------------------------------

// Create an Entity with a directional light component
const light = new Entity();
light.addComponent('light', {
    type: 'directional',
    color: new Color(1, 1, 1)
});
light.setEulerAngles(-45, 35, 0);
app.root.addChild(light);

// Create a root for the graphical scene
const group = new Entity();
group.addComponent('script');
group.script.create('rotator');
app.root.addChild(group);

// Create the portal entity - this plane is written to stencil buffer,
// Which is then used to test for inside / outside. This needs to render
// Before all elements requiring stencil buffer, so add to to a portalLayer.
// This is the plane that fills the inside of the portal geometry.
const portal = new Entity('Portal');
portal.addComponent('render', {
    type: 'plane',
    material: new StandardMaterial(),
    layers: [portalLayer.id]
});
portal.addComponent('script');
portal.script.create('portal'); // comment out this line to see the geometry
portal.setLocalPosition(0, 0.4, -0.3);
portal.setLocalEulerAngles(90, 0, 0);
portal.setLocalScale(3.7, 1, 6.7);
group.addChild(portal);

// Create the portal visual geometry
const portalEntity = assets.portal.resource.instantiateRenderEntity();
portalEntity.setLocalPosition(0, -3, 0);
portalEntity.setLocalScale(0.02, 0.02, 0.02);
group.addChild(portalEntity);

// Create a statue entity, which is visible inside the portal only
const statue = assets.statue.resource.instantiateRenderEntity();
statue.addComponent('script');
statue.script.create('portalGeometry', {
    attributes: {
        inside: true
    }
});
statue.setLocalPosition(0, -1, -2);
statue.setLocalScale(0.25, 0.25, 0.25);
group.addChild(statue);

// Create a bitmoji entity, which is visible outside the portal only
const bitmoji = assets.bitmoji.resource.instantiateRenderEntity();
bitmoji.addComponent('script');
bitmoji.script.create('portalGeometry', {
    attributes: {
        inside: false
    }
});
bitmoji.setLocalPosition(0, -1, -2);
bitmoji.setLocalScale(2.5, 2.5, 2.5);
group.addChild(bitmoji);
