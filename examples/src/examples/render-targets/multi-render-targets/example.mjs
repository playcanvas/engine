// @config
//
// @credit
// title: Chess Board
// author: Idmental
// source: https://sketchfab.com/3d-models/chess-board-901eeeca884f4622ac37b7e8f7cb82c3
// license: CC BY 4.0 (http://creativecommons.org/licenses/by/4.0/)

import {
    ADDRESS_CLAMP_TO_EDGE,
    AppBase,
    AppOptions,
    Asset,
    AssetListLoader,
    Color,
    DEVICETYPE_NULL,
    ElementComponentSystem,
    Entity,
    FILLMODE_FILL_WINDOW,
    FILTER_LINEAR,
    FILTER_LINEAR_MIPMAP_LINEAR,
    Keyboard,
    Layer,
    LightComponentSystem,
    NullGraphicsDevice,
    PIXELFORMAT_RGBA8,
    RENDERTARGET_ORIGIN_TOP,
    RESOLUTION_AUTO,
    RenderComponentSystem,
    RenderTarget,
    SHADERLANGUAGE_GLSL,
    SHADERLANGUAGE_WGSL,
    ScreenComponentSystem,
    ScriptComponentSystem,
    ScriptHandler,
    TEXTURETYPE_RGBP,
    TONEMAP_ACES,
    Texture,
    TextureRenderer,
    Vec3,
    WasmModule,
    createGraphicsDevice,
    featureFontAssets,
    featureGltfAssets,
    featureGltfDraco,
    featureTextureAssets
} from 'playcanvas';

import { deviceType } from 'examples/context';

import outputGlslFrag from './output-glsl.frag';
import outputWgslFrag from './output-wgsl.frag';

/**
 * @import { RenderComponent } from 'playcanvas'
 */

const canvas = /** @type {HTMLCanvasElement} */ (document.getElementById('application-canvas'));
window.focus();

// Set up and load draco module, as the glb we load is draco compressed
WasmModule.setConfig('DracoDecoderModule', {
    glueUrl: './assets/wasm/draco/draco.wasm.js',
    wasmUrl: './assets/wasm/draco/draco.wasm.wasm',
    fallbackUrl: './assets/wasm/draco/draco.js'
});

const assets = {
    board: new Asset('statue', 'container', { url: './assets/models/chess-board.glb' }),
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
createOptions.keyboard = new Keyboard(document.body);

createOptions.features = [featureTextureAssets, featureFontAssets, featureGltfAssets, featureGltfDraco];

createOptions.componentSystems = [
    RenderComponentSystem,
    LightComponentSystem,
    ScriptComponentSystem,
    ScreenComponentSystem,
    ElementComponentSystem
];
createOptions.resourceHandlers = [ScriptHandler];

const app = new AppBase(canvas);
app.init(createOptions);

const textures = new TextureRenderer(app);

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

// Setup skydome
app.scene.envAtlas = assets.helipad.resource;
app.scene.skyboxMip = 1;

// Get existing layers
const immediateLayer = app.scene.layers.getLayerByName('Immediate');
const skyboxLayer = app.scene.layers.getLayerByName('Skybox');
const uiLayer = app.scene.layers.getLayerByName('UI');

// Create a layer for object that render into texture, add it right after the world layer
const rtLayer = new Layer({ name: 'RTLayer' });
app.scene.layers.insert(rtLayer, 1);

/**
 * Helper function to create a texture to render to.
 * @param {string} name - The name.
 * @param {number} width - The width.
 * @param {number} height - The height.
 * @returns {Texture} The returned texture.
 */
const createTexture = (name, width, height) => {
    return new Texture(app.graphicsDevice, {
        name: name,
        width: width,
        height: height,
        format: PIXELFORMAT_RGBA8,
        mipmaps: true,
        minFilter: FILTER_LINEAR_MIPMAP_LINEAR,
        magFilter: FILTER_LINEAR,
        addressU: ADDRESS_CLAMP_TO_EDGE,
        addressV: ADDRESS_CLAMP_TO_EDGE
    });
};

// Create textures and render target for rendering into, including depth buffer
const texture0 = createTexture('RT-texture-0', 512, 512);
const texture1 = createTexture('RT-texture-1', 512, 512);
const texture2 = createTexture('RT-texture-2', 512, 512);

// Render to multiple targets if supported
const colorBuffers = [texture0, texture1, texture2];
const renderTarget = new RenderTarget({
    name: 'MRT',
    colorBuffers: colorBuffers,
    depth: true,
    origin: RENDERTARGET_ORIGIN_TOP,
    samples: 2
});

// Create texture camera, which renders entities in RTLayer into the texture
const textureCamera = new Entity('TextureCamera');
textureCamera.addComponent('camera', {
    layers: [rtLayer.id],
    farClip: 500,
    toneMapping: TONEMAP_ACES,

    // Set the priority of textureCamera to lower number than the priority of the main camera (which is at default 0)
    // To make it rendered first each frame
    priority: -1,

    // This camera renders into texture target
    renderTarget: renderTarget
});
app.root.addChild(textureCamera);

// The color buffers of the render target clear to the camera's clear color by default. Give the
// normals and gloss buffers their own clear colors, matching what the shader outputs for empty space.
textureCamera.camera.setClearColor(1, new Color(0.5, 0.5, 1, 1));
textureCamera.camera.setClearColor(2, new Color(0, 0, 0, 1));

// Set the shader pass to use MRT output
textureCamera.camera.setShaderPass('MyMRT');

// Get the instance of the chess board. Render it into RTLayer only.
const boardEntity = assets.board.resource.instantiateRenderEntity({
    layers: [rtLayer.id]
});
app.root.addChild(boardEntity);

// Override output shader chunk for the material of the chess board, to inject our custom shader
// chunk which outputs to multiple render targets during our custom shader pass
/** @type {Array<RenderComponent>} */
const renders = boardEntity.findComponents('render');
renders.forEach((render) => {
    const meshInstances = render.meshInstances;
    for (let i = 0; i < meshInstances.length; i++) {
        const material = meshInstances[i].material;
        material.getShaderChunks(SHADERLANGUAGE_GLSL).set('outputPS', outputGlslFrag);
        material.getShaderChunks(SHADERLANGUAGE_WGSL).set('outputPS', outputWgslFrag);
        material.shaderChunksVersion = '2.8';
    }
});

// Create an Entity with a camera component
const camera = new Entity();
camera.addComponent('camera', {
    layers: [skyboxLayer.id, immediateLayer.id, uiLayer.id]
});
app.root.addChild(camera);

// Update things every frame
let angle = 1;
app.on('update', (/** @type {number} */ dt) => {
    angle += dt;

    // Orbit the camera around
    textureCamera.setLocalPosition(110 * Math.sin(angle * 0.2), 45, 110 * Math.cos(angle * 0.2));
    textureCamera.lookAt(Vec3.ZERO);

    const gd = app.graphicsDevice;
    const ratio = gd.width / gd.height;

    // Display the textures after the skybox in the main camera
    textures.draw(texture0, 0.25, 0.3 - 0.25 * ratio, 0.5, 0.5 * ratio);

    textures.draw(texture1, 0.025, 0.75 - 0.225 * ratio, 0.45, 0.45 * ratio);

    textures.draw(texture2, 0.525, 0.75 - 0.225 * ratio, 0.45, 0.45 * ratio);
});
