import {
    AppBase,
    AppOptions,
    Asset,
    AssetListLoader,
    Color,
    ContainerHandler,
    DEVICETYPE_NULL,
    Entity,
    FILLMODE_FILL_WINDOW,
    NullGraphicsDevice,
    RENDERSTYLE_POINTS,
    RESOLUTION_AUTO,
    RenderComponentSystem,
    SEMANTIC_POSITION,
    SEMANTIC_TEXCOORD0,
    ShaderMaterial,
    createGraphicsDevice,
    featureTextureAssets
} from 'playcanvas';

import { deviceType } from 'examples/context';

import shaderGlslFrag from './shader.glsl.frag';
import shaderGlslVert from './shader.glsl.vert';
import shaderWgslFrag from './shader.wgsl.frag';
import shaderWgslVert from './shader.wgsl.vert';

/**
 * @import { RenderComponent } from 'playcanvas'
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

createOptions.features = [featureTextureAssets];

createOptions.componentSystems = [RenderComponentSystem];
createOptions.resourceHandlers = [ContainerHandler];

const app = new AppBase(canvas);
app.init(createOptions);

const assets = {
    statue: new Asset('statue', 'container', { url: './assets/models/statue.glb' })
};

await new Promise((resolve) => {
    new AssetListLoader(Object.values(assets), app.assets).load(resolve);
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

// Create an Entity with a camera component
const camera = new Entity();
camera.addComponent('camera', {
    clearColor: new Color(0.1, 0.1, 0.1)
});
camera.translate(0, 7, 24);

// Add entity into scene hierarchy
app.root.addChild(camera);
app.start();

// Create a new Entity
const entity = assets.statue.resource.instantiateRenderEntity();
app.root.addChild(entity);

// Create a new material with a custom shader
const material = new ShaderMaterial({
    uniqueName: 'MyShader',
    vertexGLSL: shaderGlslVert,
    fragmentGLSL: shaderGlslFrag,
    vertexWGSL: shaderWgslVert,
    fragmentWGSL: shaderWgslFrag,
    attributes: {
        aPosition: SEMANTIC_POSITION,
        aUv0: SEMANTIC_TEXCOORD0
    }
});

// Find all render components
const renderComponents = entity.findComponents('render');

// For all render components
renderComponents.forEach((/** @type {RenderComponent} */ render) => {
    // For all meshes in the render component, assign new material
    render.meshInstances.forEach((meshInstance) => {
        meshInstance.material = material;
    });

    // Set it to render as points
    render.renderStyle = RENDERSTYLE_POINTS;
});

let currentTime = 0;
app.on('update', (dt) => {
    // Update the time and pass it to shader
    currentTime += dt;
    material.setParameter('uTime', currentTime);

    // Rotate the model
    entity.rotate(0, 15 * dt, 0);
});
