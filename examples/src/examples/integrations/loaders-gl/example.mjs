import {
    AppBase,
    AppOptions,
    BLENDMODE_ONE_MINUS_DST_ALPHA,
    CULLFACE_NONE,
    Color,
    ContainerHandler,
    DEVICETYPE_NULL,
    Entity,
    FILLMODE_FILL_WINDOW,
    LightComponentSystem,
    Mesh,
    MeshInstance,
    NullGraphicsDevice,
    PRIMITIVE_POINTS,
    RESOLUTION_AUTO,
    RenderComponentSystem,
    SEMANTIC_COLOR,
    SEMANTIC_POSITION,
    ShaderMaterial,
    Vec3,
    createGraphicsDevice,
    featureTextureAssets
} from 'playcanvas';

import { deviceType } from 'examples/context';

import shaderGlslFrag from './shader.glsl.frag';
import shaderGlslVert from './shader.glsl.vert';
import shaderWgslFrag from './shader.wgsl.frag';
import shaderWgslVert from './shader.wgsl.vert';

/**
 * @import { GraphicsDevice } from 'playcanvas'
 */

const canvas = /** @type {HTMLCanvasElement} */ (document.getElementById('application-canvas'));
window.focus();

const loadES5 = async (url) => {
    const res = await fetch(url);
    const txt = await res.text();
    const module = {
        exports: {}
    };
    // eslint-disable-next-line no-new-func
    return (Function('module', 'exports', txt).call(module, module, module.exports), module).exports;
};

const CORE = await loadES5('https://cdn.jsdelivr.net/npm/@loaders.gl/core@2.3.6/dist/dist.min.js');
const DRACO = await loadES5('https://cdn.jsdelivr.net/npm/@loaders.gl/draco@2.3.6/dist/dist.min.js');

// This example uses draco point cloud loader library from https://loaders.gl/
// Note that many additional formats are supported by the library and can be used.
const gfxOptions = {
    deviceTypes: [deviceType]
};

/** @type {GraphicsDevice} */
const device =
    deviceType === DEVICETYPE_NULL ? new NullGraphicsDevice(canvas) : await createGraphicsDevice(canvas, gfxOptions);
device.maxPixelRatio = Math.min(window.devicePixelRatio, 2);

const createOptions = new AppOptions();
createOptions.graphicsDevice = device;

createOptions.features = [featureTextureAssets];

createOptions.componentSystems = [RenderComponentSystem, LightComponentSystem];
createOptions.resourceHandlers = [ContainerHandler];

const app = new AppBase(canvas);
app.init(createOptions);
app.start();
// Set the canvas to fill the window and automatically change resolution to be the same as the canvas size
app.setCanvasFillMode(FILLMODE_FILL_WINDOW);
app.setCanvasResolution(RESOLUTION_AUTO);

// Ensure canvas is resized when window changes size
const resize = () => app.resizeCanvas();
window.addEventListener('resize', resize);
app.on('destroy', () => {
    window.removeEventListener('resize', resize);
});

/**
 * @param {string} url - The url to load.
 */
async function loadModel(url) {
    // Load the url using the draco format loader
    const modelData = await CORE.load(url, DRACO.DracoLoader);

    // Loaded colors only contain RGB, convert it to an array of RGBA with alpha of 255
    const srcColors = modelData.attributes.COLOR_0.value;
    const numVertices = srcColors.length / modelData.attributes.COLOR_0.size;
    const colors32 = new Uint8Array(numVertices * 4);
    for (let i = 0; i < numVertices; i++) {
        colors32[i * 4 + 0] = srcColors[i * 3 + 0];
        colors32[i * 4 + 1] = srcColors[i * 3 + 1];
        colors32[i * 4 + 2] = srcColors[i * 3 + 2];
        colors32[i * 4 + 3] = 255;
    }

    // Based on the loaded data, create the mesh with position and color vertex data
    const mesh = new Mesh(app.graphicsDevice);
    mesh.clear(true, false);
    mesh.setPositions(modelData.attributes.POSITION.value, modelData.attributes.POSITION.size);
    mesh.setColors32(colors32);
    mesh.update(PRIMITIVE_POINTS);

    // Create material using the shader
    const material = new ShaderMaterial({
        uniqueName: 'MyShader',
        vertexGLSL: shaderGlslVert,
        fragmentGLSL: shaderGlslFrag,
        vertexWGSL: shaderWgslVert,
        fragmentWGSL: shaderWgslFrag,
        attributes: {
            aPosition: SEMANTIC_POSITION,
            aColor: SEMANTIC_COLOR
        }
    });
    material.blendType = BLENDMODE_ONE_MINUS_DST_ALPHA;
    material.cull = CULLFACE_NONE;

    // Add an entity with a render component to render the mesh
    const entity = new Entity();
    entity.addComponent('render', {
        material: material,
        meshInstances: [new MeshInstance(mesh, material)]
    });

    app.root.addChild(entity);
}
// Create an Entity with a camera component
const camera = new Entity();
camera.addComponent('camera', {
    clearColor: new Color(0.1, 0.1, 0.1),
    farClip: 100
});
camera.translate(-20, 15, 20);
camera.lookAt(0, 7, 0);
app.root.addChild(camera);
// Load the draco model, don't wait for it.
loadModel('./assets/models/park_points.drc');
// Update things each frame
let time = 0;
app.on('update', (dt) => {
    time += dt;
    // Orbit the camera
    if (camera) {
        camera.setLocalPosition(40 * Math.sin(time * 0.5), 10, 20 * Math.cos(time * 0.5));
        camera.lookAt(Vec3.ZERO);
    }
});
