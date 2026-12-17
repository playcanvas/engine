import {
    ADDRESS_CLAMP_TO_EDGE,
    ASPECT_MANUAL,
    AppBase,
    AppOptions,
    Asset,
    AssetListLoader,
    AudioHandler,
    BLEND_NORMAL,
    ButtonComponentSystem,
    CULLFACE_NONE,
    CameraComponentSystem,
    Color,
    ContainerHandler,
    CylinderGeometry,
    ELEMENTTYPE_TEXT,
    ElementComponentSystem,
    Entity,
    FILLMODE_FILL_WINDOW,
    FILTER_NEAREST,
    FontHandler,
    KEY_ESCAPE,
    Keyboard,
    LAYERID_SKYBOX,
    LAYERID_UI,
    LINECAP_ROUND,
    LINEWIDTH_SCREEN,
    Layer,
    MOUSEBUTTON_LEFT,
    Mat4,
    Mesh,
    MeshInstance,
    Mouse,
    PIXELFORMAT_DEPTH,
    PIXELFORMAT_LA8,
    PIXELFORMAT_R32F,
    Quat,
    RENDERTARGET_ORIGIN_TOP,
    RESOLUTION_AUTO,
    RenderComponentSystem,
    RenderPassShaderQuad,
    RenderTarget,
    SEMANTIC_POSITION,
    ScreenComponentSystem,
    ScriptComponentSystem,
    ShaderMaterial,
    ShaderUtils,
    SoundComponentSystem,
    SoundManager,
    SphereGeometry,
    StandardMaterial,
    TEXTURETYPE_RGBP,
    Texture,
    TextureHandler,
    TorusGeometry,
    TouchDevice,
    Vec2,
    Vec3,
    Vec4,
    WideLine,
    WideLineRenderer,
    XRDEPTHSENSINGUSAGE_CPU,
    XRSPACE_LOCALFLOOR,
    XRTARGETRAY_POINTER,
    XRTARGETRAY_SCREEN,
    XRTYPE_AR,
    XrManager,
    createGraphicsDevice,
    math,
    meshoptInitialize
} from 'playcanvas';
import { CameraControls } from 'playcanvas/scripts/esm/camera-controls.mjs';
import { XrControllers } from 'playcanvas/scripts/esm/xr/xr-controllers.mjs';
import { XrMenu } from 'playcanvas/scripts/esm/xr/xr-menu.mjs';

import { deviceType } from 'examples/context';

import depthGlslFrag from './depth.glsl.frag';
import depthGlslVert from './depth.glsl.vert';
import depthWgslFrag from './depth.wgsl.frag';
import depthWgslVert from './depth.wgsl.vert';
import uiCss from './ui.css';
import uiHtml from './ui.html';

/** @import { ElementComponent, Shader, XrInputSource, XrView } from 'playcanvas' */

const canvas = /** @type {HTMLCanvasElement} */ (document.getElementById('application-canvas'));
window.focus();

// The Enter AR button, and a line of status
const ui = document.createElement('div');
ui.innerHTML = uiHtml;
document.body.appendChild(ui);
const css = document.createElement('style');
css.innerHTML = uiCss;
document.head.appendChild(css);

const button = /** @type {HTMLButtonElement} */ (document.querySelector('.xr-enter'));

/**
 * @param {string} msg - The message.
 */
const message = (msg) => {
    /** @type {HTMLElement} */ (document.querySelector('.xr-message')).textContent = msg;
};

// The meshes of the Studio are meshopt compressed: the decoder loads with them
meshoptInitialize({ url: './assets/wasm/meshopt/meshopt_decoder.mjs' });

const device = await createGraphicsDevice(canvas, { deviceTypes: [deviceType] });
device.maxPixelRatio = Math.min(window.devicePixelRatio, 2);

const createOptions = new AppOptions();
createOptions.graphicsDevice = device;
createOptions.mouse = new Mouse(canvas);
createOptions.touch = new TouchDevice(canvas);
createOptions.keyboard = new Keyboard(window);
createOptions.soundManager = new SoundManager();
createOptions.xr = XrManager;

createOptions.componentSystems = [
    CameraComponentSystem,
    RenderComponentSystem,
    ScriptComponentSystem,
    // the distances, the hints and the menu are made of user interface elements, and the menu
    // clicks when pressed
    ScreenComponentSystem,
    ElementComponentSystem,
    ButtonComponentSystem,
    SoundComponentSystem
];
createOptions.resourceHandlers = [AudioHandler, ContainerHandler, FontHandler, TextureHandler];

const app = new AppBase(canvas);
app.init(createOptions);

app.setCanvasFillMode(FILLMODE_FILL_WINDOW);
app.setCanvasResolution(RESOLUTION_AUTO);

// Ensure canvas is resized when window changes size
const resize = () => app.resizeCanvas();
window.addEventListener('resize', resize);
app.on('destroy', () => {
    window.removeEventListener('resize', resize);
    ui.remove();
    css.remove();
});

const assets = {
    studio: new Asset('studio', 'container', { url: './assets/models/xr-studio.glb' }),
    envAtlas: new Asset(
        'env-atlas',
        'texture',
        { url: './assets/cubemaps/xr-studio-env-atlas.png' },
        { type: TEXTURETYPE_RGBP, mipmaps: false }
    ),
    font: new Asset('font', 'font', { url: './assets/fonts/roboto-regular.json' }),
    click: new Asset('click', 'audio', { url: './assets/sounds/click.mp3' }),
    buttonTexture: new Asset('button', 'texture', { url: './assets/ui/menu-button.png' }, { srgb: true })
};

await new Promise((resolve) => {
    new AssetListLoader(Object.values(assets), app.assets).load(resolve);
});

app.start();

// ----- The Studio -----

// On the desktop, the Studio stands in for your room. It is drawn first, in a layer of its own, and
// the bands next, in theirs, so that they tint the Studio, or in AR your room, but nothing drawn
// after them: the pins, and the models of the controllers and hands, which its environment lights.
const studioLayer = new Layer({ name: 'Studio' });
const bandsLayer = new Layer({ name: 'Bands' });
app.scene.layers.insert(studioLayer, 0);
app.scene.layers.insert(bandsLayer, 2);

const studio = assets.studio.resource.instantiateRenderEntity({ layers: [studioLayer.id] });
app.root.addChild(studio);
app.scene.envAtlas = assets.envAtlas.resource;

// ----- You -----

// In XR, the camera follows your head, relative to its parent, the rig. With the local-floor
// reference space, the origin is the floor under where you stood when the session started.
const rig = new Entity('Rig');
app.root.addChild(rig);

const camera = new Entity('Camera');
camera.addComponent('camera', {
    fov: 60,
    nearClip: 0.05,
    farClip: 30
});
rig.addChild(camera);

// the camera draws the Studio and the bands, but not the environment, which the walls hide, and in
// AR, your room takes the place of
camera.camera.layers = [studioLayer.id, bandsLayer.id, ...camera.camera.layers.filter((id) => id !== LAYERID_SKYBOX)];

// On the desktop, you stand by the table, and drag to look around the Studio from there. The script
// leaves the camera alone in XR.
camera.setPosition(-0.6, 1.55, -2.4);
camera.addComponent('script');
camera.script.create(CameraControls, {
    properties: {
        focusPoint: new Vec3(0.3, 1, 1.5),
        enableFly: false,
        enablePan: false,
        pitchRange: new Vec2(-50, 15),
        zoomRange: new Vec2(1.5, 4.2)
    }
});

// The models of the controllers and hands come from the WebXR Input Profiles
rig.addComponent('script');
rig.script.create(XrControllers);

// ----- Sensed depth -----

// In AR, the depth sensor of a headset or a phone gives the depth of your room with each view: for
// each eye, or for the phone's camera. On the desktop, a second camera stands in for a sensor: from
// where you look, it renders the depth of the Studio alone, at a sensor's low resolution, and laid
// out as a sensor gives it, its first row at the top.
const SENSOR_NEAR = 0.1;
const SENSOR_FAR = 20;
const sensorDepth = new Texture(device, {
    name: 'SensorDepth',
    width: 320,
    height: 240,
    format: PIXELFORMAT_DEPTH,
    mipmaps: false,
    minFilter: FILTER_NEAREST,
    magFilter: FILTER_NEAREST,
    addressU: ADDRESS_CLAMP_TO_EDGE,
    addressV: ADDRESS_CLAMP_TO_EDGE
});

const sensor = new Entity('Sensor');
sensor.addComponent('camera', {
    fov: camera.camera.fov,
    nearClip: SENSOR_NEAR,
    farClip: SENSOR_FAR,
    aspectRatioMode: ASPECT_MANUAL,
    layers: [studioLayer.id],
    renderTarget: new RenderTarget({ name: 'Sensor', depthBuffer: sensorDepth, origin: RENDERTARGET_ORIGIN_TOP }),
    clearColorBuffer: false,
    // before the camera, which draws the bands from the depth this renders
    priority: -1
});
camera.addChild(sensor);

// Each sensor gives depth its own way. This says how, for the bands and the pins to read it alike.
const sensed = {
    /**
     * The depth, or null until there is some.
     *
     * @type {Texture|null}
     */
    texture: null,

    // whether the texture has a layer for each eye
    array: false,

    // whether the values are millimeters in two bytes
    packed: false,

    // from the normalized coordinates of the view, x to the right and y down, to the texture
    // coordinates
    uv: new Mat4(),

    // for values stored as in a depth buffer, the distance to the near plane, 1 - near / far and 0,
    // and for linear values, 0, 0 and the factor that turns them into meters
    params: new Float32Array(3),

    // the view the depth was sensed from: its projection, and its transform in the world
    projection: new Mat4(),
    transform: new Mat4()
};

/**
 * Reads the depth of the Studio, which the camera standing in for a sensor gives as in a depth
 * buffer, between its near and far planes.
 */
const senseStudio = () => {
    sensor.camera.aspectRatio = device.width / device.height;
    sensed.texture = sensorDepth;
    sensed.array = false;
    sensed.packed = false;
    sensed.uv.setIdentity();
    sensed.params[0] = SENSOR_NEAR;
    sensed.params[1] = 1 - SENSOR_NEAR / SENSOR_FAR;
    sensed.params[2] = 0;
    sensed.projection.copy(sensor.camera.projectionMatrix);
    sensed.transform.copy(sensor.getWorldTransform());
};

// turns the rows of a texture the other way round
const FLIP_Y = new Mat4().set([1, 0, 0, 0, 0, -1, 0, 0, 0, 0, 1, 0, 0, 1, 0, 1]);

/**
 * Reads the depth of your room, which comes with a view. Quest gives it on the GPU, as in a depth
 * buffer, with no far plane, in a layer for each eye, and a phone gives linear values, which can be
 * laid out turned from the view.
 *
 * @param {XrView} view - The view.
 */
const senseRoom = (view) => {
    const texture = /** @type {Texture} */ (view.textureDepth);
    const near = view.depthNear;
    sensed.texture = texture;
    sensed.array = texture.array;
    sensed.packed = app.xr.views.depthPixelFormat === PIXELFORMAT_LA8;

    // Depth on the GPU has its first row at the bottom, as a texture WebGL renders to does, where
    // depth on the CPU has it at the top
    if (app.xr.views.depthGpuOptimized) sensed.uv.mul2(FLIP_Y, view.depthUvMatrix);
    else sensed.uv.copy(view.depthUvMatrix);
    sensed.params[0] = near ?? 0;
    sensed.params[1] = near === null ? 0 : 1 - near / /** @type {number} */ (view.depthFar);
    sensed.params[2] = view.depthValueToMeters;
    sensed.projection.copy(view.depthProjectionMatrix);
    sensed.transform.copy(view.depthWorldTransform);
};

// The depth is read texel by texel, which a texture of floats allows only when it isn't filtered
app.xr.views.on('add', (/** @type {XrView} */ view) => {
    const texture = view.textureDepth;
    if (texture) {
        texture.minFilter = FILTER_NEAREST;
        texture.magFilter = FILTER_NEAREST;
    }
});

// whether there is depth this frame, and in AR, how long it has been since there was
let sensing = false;
let sinceSensed = 0;

app.on('update', (/** @type {number} */ dt) => {
    if (!app.xr.active) {
        senseStudio();
        sensing = true;
        return;
    }

    // a view has depth this frame when it says how to turn its values into meters
    const view = app.xr.views.list[0];
    sensing = !!view?.textureDepth && view.depthValueToMeters > 0;
    if (sensing) {
        senseRoom(/** @type {XrView} */ (view));
        sinceSensed = 0;
    } else {
        sinceSensed += dt;
    }
});

// ----- The bands -----

// A triangle that covers the view, in the layer drawn after the Studio, tints what each pixel shows
// by how far away it is
const bandsMaterial = new ShaderMaterial({
    uniqueName: 'DepthBands',
    vertexGLSL: depthGlslVert,
    fragmentGLSL: depthGlslFrag,
    vertexWGSL: depthWgslVert,
    fragmentWGSL: depthWgslFrag,
    attributes: { vertex_position: SEMANTIC_POSITION }
});
bandsMaterial.blendType = BLEND_NORMAL;
bandsMaterial.depthTest = false;
bandsMaterial.depthWrite = false;
bandsMaterial.cull = CULLFACE_NONE;
bandsMaterial.update();

const triangle = new Mesh(device);
triangle.setPositions([-1, -1, 0, 3, -1, 0, -1, 3, 0]);
triangle.update();

// its corners are in clip space, so it is always in view
const bandsInstance = new MeshInstance(triangle, bandsMaterial);
bandsInstance.cull = false;

const bands = new Entity('Bands');
bands.addComponent('render', { meshInstances: [bandsInstance], layers: [bandsLayer.id] });
app.root.addChild(bands);

// whether the bands are shown, which the menu switches in AR
let bandsShown = true;

// how the shader reads the depth: from a texture with a layer for each eye, and packed values
let readsArray = false;
let readsPacked = false;

app.on('update', () => {
    bands.enabled = bandsShown && sensing;
    if (!sensing) return;

    if (sensed.array !== readsArray || sensed.packed !== readsPacked) {
        readsArray = sensed.array;
        readsPacked = sensed.packed;
        bandsMaterial.setDefine('DEPTH_ARRAY', readsArray);
        bandsMaterial.setDefine('DEPTH_PACKED', readsPacked);
        bandsMaterial.update();
    }
    bandsMaterial.setParameter('depthMap', sensed.texture);
    bandsMaterial.setParameter('depth_uv', sensed.uv.data);
    bandsMaterial.setParameter('depth_params', sensed.params);
});

// ----- Reading depth back -----

// To find where a ray meets what the sensor saw, the depth comes back from the GPU, where a headset
// gives it: a few times a second, the depth of the first view is drawn into a small texture of
// meters, which is read back without stalling the GPU, together with where the view was.
const GRID = 160;
const READ_INTERVAL = 0.1;

const gridTexture = new Texture(device, {
    name: 'DepthGrid',
    width: GRID,
    height: GRID,
    format: PIXELFORMAT_R32F,
    mipmaps: false,
    minFilter: FILTER_NEAREST,
    magFilter: FILTER_NEAREST,
    addressU: ADDRESS_CLAMP_TO_EDGE,
    addressV: ADDRESS_CLAMP_TO_EDGE
});
const gridTarget = new RenderTarget({ name: 'DepthGrid', colorBuffer: gridTexture, depth: false });

const copyPass = new RenderPassShaderQuad(device);
copyPass.name = 'DepthGrid';
copyPass.init(gridTarget);

// the copy covers the texture, so what it held needn't be loaded
copyPass.setClearColor(Color.BLACK);

/** @type {Map<number, Shader>} */
const copyShaders = new Map();

/**
 * @returns {Shader} The shader that copies the depth, as the sensor gives it.
 */
const copyShader = () => {
    const key = (sensed.array ? 1 : 0) + (sensed.packed ? 2 : 0);
    let shader = copyShaders.get(key);
    if (!shader) {
        const defines = new Map([['DEPTH_COPY', '']]);
        if (sensed.array) defines.set('DEPTH_ARRAY', '');
        if (sensed.packed) defines.set('DEPTH_PACKED', '');
        shader = ShaderUtils.createShader(device, {
            uniqueName: `DepthCopy${key}`,
            attributes: { vertex_position: SEMANTIC_POSITION },
            vertexGLSL: depthGlslVert,
            fragmentGLSL: depthGlslFrag,
            vertexWGSL: depthWgslVert,
            fragmentWGSL: depthWgslFrag,
            fragmentDefines: defines
        });
        copyShaders.set(key, shader);
    }
    return shader;
};

/**
 * Depth read back from the GPU.
 *
 * @typedef {object} Grid
 * @property {Float32Array} depth - The depth of each texel in meters, along the view direction, row
 * by row from the bottom of the view, or 0 where the sensor saw nothing.
 * @property {Mat4} projection - The projection of the view the depth was sensed from.
 * @property {Mat4} transform - The transform of that view in the world.
 * @property {Mat4} toClip - From the world to the clip space of that view.
 */

/**
 * @returns {Grid} A grid.
 */
const createGrid = () => ({
    depth: new Float32Array(GRID * GRID),
    projection: new Mat4(),
    transform: new Mat4(),
    toClip: new Mat4()
});

// the depth rays are traced through, and the depth being read back
let grid = createGrid();
let next = createGrid();

// how long ago the depth rays are traced through was read, and the last read began
let gridAge = Infinity;
let sinceRead = Infinity;
let reading = false;

// a read that began before AR started or ended is of depth no longer sensed
let generation = 0;
let readGeneration = 0;

const depthMapId = device.scope.resolve('depthMap');
const depthUvId = device.scope.resolve('depth_uv');
const depthParamsId = device.scope.resolve('depth_params');

const onRead = () => {
    reading = false;
    if (readGeneration !== generation) return;
    next.toClip.copy(next.transform).invert();
    next.toClip.mul2(next.projection, next.toClip);
    const read = next;
    next = grid;
    grid = read;
    gridAge = 0;
};

const onReadFailed = () => {
    reading = false;
};

app.on('update', (/** @type {number} */ dt) => {
    gridAge += dt;
    sinceRead += dt;
});

// once the frame is rendered, so the depth of the Studio is too
app.on('postrender', () => {
    if (reading || sinceRead < READ_INTERVAL || !sensing || !device.textureFloatRenderable) return;
    reading = true;
    sinceRead = 0;
    readGeneration = generation;
    next.projection.copy(sensed.projection);
    next.transform.copy(sensed.transform);

    depthMapId.setValue(sensed.texture);
    depthUvId.setValue(sensed.uv.data);
    depthParamsId.setValue(sensed.params);
    copyPass.shader = copyShader();
    copyPass.render();

    gridTexture
        .read(0, 0, GRID, GRID, { renderTarget: gridTarget, data: next.depth, frequent: true })
        .then(onRead, onReadFailed);
});

// ----- Tracing rays -----

const clip = new Vec4();
const point = new Vec3();

// how far the point gridDepth was last given is along the view direction of the view the depth was
// sensed from
let pointDepth = 0;

/**
 * The depth the grid holds where a point in the world appears, in the view the depth was sensed
 * from.
 *
 * @param {Vec3} p - The point.
 * @returns {number} The depth in meters, or 0 where the sensor saw nothing or the point is out of
 * its view.
 */
const gridDepth = (p) => {
    grid.toClip.transformVec4(clip.set(p.x, p.y, p.z, 1), clip);
    pointDepth = clip.w;
    if (clip.w < 0.05) return 0;
    const x = clip.x / clip.w;
    const y = clip.y / clip.w;
    if (x <= -1 || x >= 1 || y <= -1 || y >= 1) return 0;
    const column = Math.floor((x * 0.5 + 0.5) * GRID);
    const row = Math.floor((y * 0.5 + 0.5) * GRID);
    return grid.depth[row * GRID + column];
};

// a ray starts a little way out, past the hand or the controller it comes from, and reaches as far
// as a room
const RAY_START = 0.1;
const RAY_REACH = 8;

/**
 * Traces a ray through the depth the sensor saw. It steps along the ray, further the further out it
 * is, until a step takes it behind what the sensor saw, then closes in on where it crossed. Going
 * behind is no hit when the ray was never in front, as where your hand hides its start, or when it
 * ends up far behind, as where it passes behind an edge.
 *
 * @param {Vec3} origin - Where the ray starts.
 * @param {Vec3} direction - Which way it goes, of unit length.
 * @param {Vec3} hit - Set to where it meets what the sensor saw.
 * @returns {boolean} Whether it meets anything.
 */
const trace = (origin, direction, hit) => {
    // how far along the ray it was last in front of what the sensor saw
    let front = -1;
    for (let t = RAY_START; t < RAY_REACH; t += 0.01 + 0.02 * t) {
        const depth = gridDepth(point.copy(direction).mulScalar(t).add(origin));
        if (depth === 0 || pointDepth < depth) {
            front = depth === 0 ? -1 : t;
            continue;
        }
        if (front < 0) continue;

        let a = front;
        let b = t;
        for (let i = 0; i < 6; i++) {
            const middle = (a + b) * 0.5;
            const d = gridDepth(point.copy(direction).mulScalar(middle).add(origin));
            if (d > 0 && pointDepth >= d) b = middle;
            else a = middle;
        }
        const d = gridDepth(hit.copy(direction).mulScalar(b).add(origin));
        if (d > 0 && pointDepth - d < 0.05 + 0.03 * d) return true;
        front = -1;
    }
    return false;
};

/**
 * Sets a point to where a texel of the grid is in the world.
 *
 * @param {number} column - The column of the texel.
 * @param {number} row - The row of the texel.
 * @param {Vec3} out - The point.
 * @returns {boolean} Whether the sensor saw anything there.
 */
const texelPoint = (column, row, out) => {
    const depth = grid.depth[row * GRID + column];
    if (!(depth > 0)) return false;
    const p = grid.projection.data;
    const x = ((column + 0.5) / GRID) * 2 - 1;
    const y = ((row + 0.5) / GRID) * 2 - 1;
    out.set((depth * (x + p[8])) / p[0], (depth * (y + p[9])) / p[5], -depth);
    grid.transform.transformPoint(out, out);
    return true;
};

const left = new Vec3();
const right = new Vec3();
const below = new Vec3();
const above = new Vec3();
const across = new Vec3();
const up = new Vec3();

/**
 * Works out which way the surface at a point faces, from where the texels around it are, or else
 * has it face back along the ray, where the texels span an edge or the sensor saw nothing.
 *
 * @param {Vec3} at - The point, which the grid holds.
 * @param {Vec3} direction - The ray that found it.
 * @param {Vec3} normal - Set to the direction the surface faces.
 */
const surfaceNormal = (at, direction, normal) => {
    grid.toClip.transformVec4(clip.set(at.x, at.y, at.z, 1), clip);
    const column = Math.floor(((clip.x / clip.w) * 0.5 + 0.5) * GRID);
    const row = Math.floor(((clip.y / clip.w) * 0.5 + 0.5) * GRID);
    const k = 3;
    const span = 0.3 * clip.w;
    if (
        column >= k &&
        column < GRID - k &&
        row >= k &&
        row < GRID - k &&
        texelPoint(column - k, row, left) &&
        texelPoint(column + k, row, right) &&
        texelPoint(column, row - k, below) &&
        texelPoint(column, row + k, above) &&
        left.distance(right) < span &&
        below.distance(above) < span
    ) {
        normal.cross(across.sub2(right, left), up.sub2(above, below)).normalize();
        if (normal.dot(direction) > 0) normal.mulScalar(-1);
        return;
    }
    normal.copy(direction).mulScalar(-1);
};

// ----- Distances -----

/**
 * A distance that floats in the world: a screen in world space whose units are millimeters,
 * holding a text element, which faces +Z.
 *
 * @typedef {object} Label
 * @property {Entity} screen - The screen.
 * @property {ElementComponent} text - The text element.
 * @property {number} shown - The distance it shows, in centimeters.
 */

/**
 * @param {number} fontSize - The height of its letters, in millimeters.
 * @returns {Label} A label.
 */
const createLabel = (fontSize) => {
    const screen = new Entity('Label');
    screen.addComponent('screen', {
        referenceResolution: new Vec2(1000, 1000),
        screenSpace: false,
        scaleBlend: 1
    });
    screen.setLocalScale(0.001, 0.001, 0.001);
    const text = new Entity('Text');
    text.addComponent('element', {
        type: ELEMENTTYPE_TEXT,
        anchor: new Vec4(0.5, 0.5, 0.5, 0.5),
        pivot: new Vec2(0.5, 0),
        fontAsset: assets.font,
        fontSize,
        alignment: new Vec2(0.5, 0),
        color: new Color(1, 1, 1),
        outlineColor: new Color(0.1, 0.1, 0.1),
        outlineThickness: 0.5,
        text: ''
    });
    screen.addChild(text);
    app.root.addChild(screen);
    screen.enabled = false;
    return { screen, text: /** @type {ElementComponent} */ (text.element), shown: -1 };
};

// On the desktop, the distances float over the Studio's furniture, never hidden by it: the camera
// clears the depth buffer before it draws the user interface. Not in AR, where a hand or a
// controller in front of a distance should hide it, as it hides the menu's buttons.
const uiLayer = app.scene.layers.getLayerById(LAYERID_UI);
uiLayer.clearDepthBuffer = true;

const target = new Vec3();
const lift = new Vec3();

/**
 * Shows a distance over a point: a little toward you and above, facing you, upright however you
 * tilt your head, and as big to you however far away it is.
 *
 * @param {Label} label - The label.
 * @param {number} distance - The distance, in meters.
 * @param {Vec3} at - Where it shows.
 * @param {Vec3} eye - Where you look from.
 */
const showDistance = (label, distance, at, eye) => {
    const centimeters = Math.round(distance * 100);
    if (centimeters !== label.shown) {
        label.shown = centimeters;
        label.text.text = `${(centimeters / 100).toFixed(2)} m`;
    }
    const away = eye.distance(at);
    const scale = 0.001 * math.clamp(away, 0.4, 6);
    label.screen.setLocalScale(scale, scale, scale);
    lift.sub2(eye, at)
        .normalize()
        .mulScalar(Math.min(0.1, away / 4))
        .add(at);
    lift.y += 30 * scale;
    label.screen.setPosition(lift);
    label.screen.lookAt(target.sub2(lift, eye).add(lift), Vec3.UP);
    label.screen.enabled = true;
};

// ----- Pins -----

// A select drops a pin where an aim meets what the sensor saw: pull the trigger, pinch, tap the
// phone's screen, or on the desktop, click. A pin stays where you put it, and tells how far away it
// is as you move. There are 12 pins: once all of them are in, the next you drop is the oldest.
const MAX_PINS = 12;

/**
 * @typedef {object} Pin
 * @property {Entity} entity - The pin: a head on a needle, stuck into a surface.
 * @property {Vec3} point - Where it is stuck in.
 * @property {Entity} head - Its head, over which its distance floats.
 * @property {Label} label - Its distance.
 */

const headMaterial = new StandardMaterial();
headMaterial.diffuse = new Color(0.95, 0.3, 0.15);
headMaterial.gloss = 0.7;
headMaterial.update();

const needleMaterial = new StandardMaterial();
needleMaterial.diffuse = new Color(0.8, 0.8, 0.82);
needleMaterial.useMetalness = true;
needleMaterial.metalness = 1;
needleMaterial.gloss = 0.8;
needleMaterial.update();

const headMesh = Mesh.fromGeometry(device, new SphereGeometry({ radius: 0.012 }));
const needleMesh = Mesh.fromGeometry(device, new CylinderGeometry({ radius: 0.0015, height: 0.05 }));

/**
 * @returns {Pin} A pin, put away until it is dropped.
 */
const createPin = () => {
    const entity = new Entity('Pin');
    const needle = new Entity('Needle');
    needle.addComponent('render', { meshInstances: [new MeshInstance(needleMesh, needleMaterial)] });
    needle.setLocalPosition(0, 0.025, 0);
    entity.addChild(needle);
    const head = new Entity('Head');
    head.addComponent('render', { meshInstances: [new MeshInstance(headMesh, headMaterial)] });
    head.setLocalPosition(0, 0.055, 0);
    entity.addChild(head);
    entity.enabled = false;
    app.root.addChild(entity);
    return { entity, point: new Vec3(), head, label: createLabel(24) };
};

// the pins are made once, and dropped in turn
const pins = Array.from({ length: MAX_PINS }, createPin);
let nextPin = 0;

const rotation = new Quat();

/**
 * @param {Vec3} at - Where the pin is stuck in.
 * @param {Vec3} normal - Which way the surface there faces.
 */
const dropPin = (at, normal) => {
    const pin = pins[nextPin];
    nextPin = (nextPin + 1) % MAX_PINS;
    pin.point.copy(at);
    pin.entity.setPosition(at);
    pin.entity.setRotation(rotation.setFromDirections(Vec3.UP, normal));
    pin.entity.enabled = true;
};

const clearPins = () => {
    for (const pin of pins) {
        pin.entity.enabled = false;
        pin.label.screen.enabled = false;
    }
    nextPin = 0;
};

// ----- Pointing -----

// Each controller and hand points along its ray, the middle of a phone's screen points the way the
// phone faces, and on the desktop, the mouse points into the Studio. A ring lies where it meets
// what the sensor saw, under how far that is from your eyes.

/**
 * Something that points: a controller, a hand, a phone or the mouse.
 *
 * @typedef {object} Aim
 * @property {Vec3} origin - Where it points from.
 * @property {Vec3} direction - Which way it points.
 * @property {boolean} pointing - Whether it points this frame.
 * @property {boolean} found - Whether it meets anything the sensor saw.
 * @property {Vec3} point - Where it meets it.
 * @property {Vec3} normal - Which way the surface there faces.
 * @property {boolean} pending - Whether a select has started, which drops a pin where it points.
 * @property {Entity} reticle - The ring, on the surface.
 * @property {Label} label - The distance.
 * @property {WideLine|null} ray - The ray of a controller or a hand, as drawn.
 * @property {boolean} rayShown - Whether the ray is drawn.
 */

// The rays of the controllers and hands are wide lines a few pixels across, as easy to see far away
// as up close
const rays = new WideLineRenderer(app);
rays.widthUnits = LINEWIDTH_SCREEN;
rays.capacity = 4;
app.on('destroy', () => rays.destroy());

const BRIGHT = new Color(0.95, 0.95, 0.92);
const FAINT = new Color(0.5, 0.5, 0.52);

const ringMaterial = new StandardMaterial();
ringMaterial.useLighting = false;
ringMaterial.useSkybox = false;
ringMaterial.diffuse = Color.BLACK;
ringMaterial.emissive = BRIGHT;
ringMaterial.update();

// the ring is 8 cm across
const ringMesh = Mesh.fromGeometry(
    device,
    new TorusGeometry({ ringRadius: 0.04, tubeRadius: 0.0025, segments: 48, sides: 8 })
);

/**
 * @param {boolean} withRay - Whether a ray is drawn from it to where it points.
 * @returns {Aim} An aim.
 */
const createAim = (withRay) => {
    const reticle = new Entity('Reticle');
    reticle.addComponent('render', { meshInstances: [new MeshInstance(ringMesh, ringMaterial)] });
    reticle.enabled = false;
    app.root.addChild(reticle);

    const ray = withRay ? new WideLine() : null;
    if (ray) ray.cap = LINECAP_ROUND;

    return {
        origin: new Vec3(),
        direction: new Vec3(),
        pointing: false,
        found: false,
        point: new Vec3(),
        normal: new Vec3(),
        pending: false,
        reticle,
        label: createLabel(26),
        ray,
        rayShown: false
    };
};

/**
 * @param {Aim} aim - The aim to destroy.
 */
const destroyAim = (aim) => {
    aim.reticle.destroy();
    aim.label.screen.destroy();
    if (aim.ray && aim.rayShown) rays.remove(aim.ray);
};

/** @type {Map<XrInputSource|null, Aim>} */
const aims = new Map();

// the mouse, on the desktop
const mouseAim = createAim(false);

// whether a pin has been dropped in AR, after which the hint goes
let dropped = false;

/**
 * Finds where an aim meets what the sensor saw, and shows how far that is. A select drops a pin
 * there.
 *
 * @param {Aim} aim - The aim.
 * @param {boolean} traced - Whether the depth is recent enough to trace rays through.
 * @param {Vec3} eye - Where you look from.
 */
const aimAt = (aim, traced, eye) => {
    aim.found = aim.pointing && traced && trace(aim.origin, aim.direction, aim.point);
    if (aim.found) surfaceNormal(aim.point, aim.direction, aim.normal);

    if (aim.pending) {
        aim.pending = false;
        if (aim.found) {
            dropPin(aim.point, aim.normal);
            dropped ||= app.xr.active;
        }
    }

    aim.reticle.enabled = aim.found;
    if (!aim.found) {
        aim.label.screen.enabled = false;
        return;
    }

    // the ring lies on the surface, a few millimeters out of it
    aim.reticle.setPosition(lift.copy(aim.normal).mulScalar(0.003).add(aim.point));
    aim.reticle.setRotation(rotation.setFromDirections(Vec3.UP, aim.normal));
    showDistance(aim.label, eye.distance(aim.point), aim.point, eye);
};

const ends = [0, 0, 0, 0, 0, 0];

/**
 * Draws the ray of a controller or a hand: to where it meets what the sensor saw, or fainter, a
 * short way ahead.
 *
 * @param {Aim} aim - The aim.
 */
const drawRay = (aim) => {
    const ray = /** @type {WideLine} */ (aim.ray);
    if (aim.pointing !== aim.rayShown) {
        if (aim.pointing) rays.add(ray);
        else rays.remove(ray);
        aim.rayShown = aim.pointing;
    }
    if (!aim.pointing) return;
    const { origin, direction } = aim;
    const reach = aim.found ? aim.point.distance(origin) : 0.4;
    ends[0] = origin.x;
    ends[1] = origin.y;
    ends[2] = origin.z;
    ends[3] = origin.x + direction.x * reach;
    ends[4] = origin.y + direction.y * reach;
    ends[5] = origin.z + direction.z * reach;
    ray.set(ends, aim.found ? BRIGHT : FAINT, aim.found ? 3 : 2);
};

app.xr.input.on('add', (/** @type {XrInputSource} */ inputSource) => {
    // a tap on a phone's screen drops a pin where the middle of the screen points
    if (inputSource.targetRayMode === XRTARGETRAY_SCREEN) {
        inputSource.on('selectstart', () => {
            const aim = aims.get(null);
            if (aim) aim.pending = true;
        });
        return;
    }

    // a controller or a hand points along its ray
    if (inputSource.targetRayMode !== XRTARGETRAY_POINTER) return;
    const aim = createAim(true);
    aims.set(inputSource, aim);

    // The select is the menu's when it starts on one of the menu's buttons: the menu says so as the
    // select starts, after these handlers of the controller's or hand's own events
    inputSource.on('selectstart', () => {
        aim.pending = true;
    });
});

app.xr.input.on('remove', (/** @type {XrInputSource} */ inputSource) => {
    const aim = aims.get(inputSource);
    if (aim) {
        destroyAim(aim);
        aims.delete(inputSource);
    }
});

app.on('xr:menu:select', (/** @type {XrInputSource} */ inputSource) => {
    const aim = aims.get(inputSource);
    if (aim) aim.pending = false;
});

// On the desktop, the mouse points while it is over the page, and a click in the Studio drops a
// pin, where a drag turns the view. The mouse tells of clicks anywhere over the canvas, on the Enter
// AR button too, which are no clicks in the Studio.
let mouseX = -1;
let mouseY = -1;
let downX = 0;
let downY = 0;
let downInStudio = false;
app.mouse.on('mousemove', (event) => {
    mouseX = event.x;
    mouseY = event.y;
});
app.mouse.on('mousedown', (event) => {
    downX = event.x;
    downY = event.y;
    downInStudio = event.event.target === canvas;
});
app.mouse.on('mouseup', (event) => {
    const moved = Math.abs(event.x - downX) + Math.abs(event.y - downY);
    if (event.button === MOUSEBUTTON_LEFT && downInStudio && event.event.target === canvas && moved < 5) {
        mouseAim.pending = true;
    }
});
const mouseLeave = () => {
    mouseX = -1;
};
canvas.addEventListener('mouseleave', mouseLeave);
app.on('destroy', () => canvas.removeEventListener('mouseleave', mouseLeave));

const near = new Vec3();
const far = new Vec3();

app.on('update', () => {
    const eye = camera.getPosition();
    const traced = gridAge < 0.5;

    // the mouse, while it is over the page
    mouseAim.pointing = !app.xr.active && mouseX >= 0;
    if (mouseAim.pointing) {
        camera.camera.screenToWorld(mouseX, mouseY, camera.camera.nearClip, near);
        camera.camera.screenToWorld(mouseX, mouseY, camera.camera.farClip, far);
        mouseAim.origin.copy(near);
        mouseAim.direction.sub2(far, near).normalize();
    }
    aimAt(mouseAim, traced, eye);

    for (const [inputSource, aim] of aims) {
        if (inputSource) {
            // a controller or a hand points along its ray, but a hand that has lost tracking doesn't
            aim.pointing = !inputSource.hand || inputSource.hand.tracking;
            if (aim.pointing) {
                aim.origin.copy(inputSource.getOrigin());
                aim.direction.copy(inputSource.getDirection());
            }
        } else {
            // the middle of a phone's screen points the way the phone faces
            aim.pointing = true;
            aim.origin.copy(eye);
            aim.direction.copy(camera.forward);
        }
        aimAt(aim, traced, eye);
        if (aim.ray) drawRay(aim);
    }

    // the pins tell how far away they are
    for (const pin of pins) {
        if (pin.entity.enabled) showDistance(pin.label, eye.distance(pin.point), pin.head.getPosition(), eye);
    }
});

// ----- The hint -----

// In AR, a hint floats in front of you until you drop a pin, or says why there is no depth
const hint = createLabel(26);
const HINTS = {
    headset: 'Point at anything to see how far away it is,\nand pull the trigger or pinch to drop a pin',
    phone: 'Aim the middle of the screen at anything to see\nhow far away it is, and tap to drop a pin',
    none: "This browser gives no depth: it doesn't support\ndepth sensing, or you didn't allow it",
    webgpu: 'This browser gives depth to WebGL alone:\nchoose WebGL 2 for this example',
    waiting: 'Waiting for depth from the browser'
};

// when no depth has come for this long, the hint says so
const WAIT_TIME = 2;

let hintPlaced = false;
const forward = new Vec3();

app.on('update', () => {
    if (!app.xr.active) {
        hint.screen.enabled = false;
        return;
    }

    let text = aims.has(null) ? HINTS.phone : HINTS.headset;
    if (!app.xr.views.availableDepth) text = HINTS.none;
    else if (device.isWebGPU && app.xr.views.depthGpuOptimized) text = HINTS.webgpu;
    else if (sinceSensed > WAIT_TIME) text = HINTS.waiting;
    else if (dropped) {
        hint.screen.enabled = false;
        return;
    }

    // it appears 1.2 m ahead of you, a little below your eyes, once the headset or the phone knows
    // where you are
    if (!hintPlaced) {
        if (!app.xr.views.list.length) return;
        hintPlaced = true;
        const head = camera.getPosition();
        forward.copy(camera.forward);
        forward.y = 0;
        forward.normalize().mulScalar(1.2).add(head);
        forward.y -= 0.15;
        hint.screen.setPosition(forward);
        hint.screen.lookAt(target.sub2(forward, head).add(forward), Vec3.UP);
    }
    hint.screen.enabled = true;
    if (hint.text.text !== text) hint.text.text = text;
});

// ----- The menu -----

// The menu shows on your left hand: turn your left palm toward you, or press X on the left
// controller. Touch a button with a fingertip, or point at it and pinch, or pull the trigger: the
// select is the menu's, and drops no pin.
const menu = new Entity('Menu');
menu.addComponent('script');
const xrMenu = menu.script.create(XrMenu, {
    properties: {
        menuItems: [
            { label: 'HIDE BANDS', eventName: 'menu:bands' },
            { label: 'CLEAR PINS', eventName: 'menu:clear' },
            { label: 'EXIT AR', eventName: 'menu:exit' }
        ],
        clickSound: assets.click,
        fontAsset: assets.font,
        buttonTexture: assets.buttonTexture
    }
});
app.root.addChild(menu);

app.on('menu:bands', () => {
    bandsShown = !bandsShown;
    xrMenu?.setItemLabel(0, bandsShown ? 'HIDE BANDS' : 'SHOW BANDS');
});
app.on('menu:clear', clearPins);
app.on('menu:exit', () => app.xr.end());

// ----- The session -----

const backdrop = camera.camera.clearColor.clone();
const transparent = new Color(0, 0, 0, 0);

/**
 * Starts afresh, with no pins, and no depth until the sensor gives it.
 */
const restart = () => {
    clearPins();
    generation++;
    gridAge = Infinity;
    sinceSensed = 0;
    sensing = false;
    sensed.texture = null;
};

if (app.xr.supported) {
    const available = () => app.xr.isAvailable(XRTYPE_AR);
    const update = () => {
        button.disabled = !available();
        message(
            available()
                ? 'In AR, see how far away everything in your room is, and pull the trigger, pinch or tap to drop a pin. Here, click in the Studio to drop one.'
                : 'Immersive AR is not available. Open this page in the browser of an AR headset or phone. Here, click in the Studio to drop a pin.'
        );
    };

    // a browser can find out that AR is available after the page loads, or later stop offering it
    app.xr.on(`available:${XRTYPE_AR}`, update);
    update();

    button.addEventListener('click', () => {
        if (!available()) return;
        camera.camera.startXr(XRTYPE_AR, XRSPACE_LOCALFLOOR, {
            // A phone can give depth on the CPU, laid out as the WebXR Depth Sensing specification
            // describes, which is asked for first. Quest gives it on the GPU alone.
            depthSensing: {
                usagePreference: XRDEPTHSENSINGUSAGE_CPU
            },
            callback: (err) => {
                if (err) message(`Immersive AR failed to start: ${err.message}`);
            }
        });
    });

    // In AR, your room takes the place of the Studio: it shows through wherever the clear color is
    // transparent
    app.xr.on('start', () => {
        button.hidden = true;
        studio.enabled = false;
        sensor.enabled = false;
        camera.camera.clearColor = transparent;
        uiLayer.clearDepthBuffer = false;
        restart();
        dropped = false;
        hintPlaced = false;

        // a phone's screen shows the room, and a headset shows it all around you
        if (app.xr.session?.interactionMode === 'screen-space') aims.set(null, createAim(false));
    });

    // the pins you dropped belong to your room, so they go with it
    app.xr.on('end', () => {
        button.hidden = false;
        studio.enabled = true;
        sensor.enabled = true;
        camera.camera.clearColor = backdrop;
        uiLayer.clearDepthBuffer = true;
        restart();
        for (const aim of aims.values()) destroyAim(aim);
        aims.clear();
    });

    // Escape ends the session, where the browser lets the page see the key
    app.keyboard.on('keydown', (evt) => {
        if (evt.key === KEY_ESCAPE && app.xr.active) {
            app.xr.end();
        }
    });
} else {
    message('This browser does not support WebXR. Here, click in the Studio to drop a pin.');
}
