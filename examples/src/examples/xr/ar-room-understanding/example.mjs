import {
    AppBase,
    AppOptions,
    Asset,
    AssetListLoader,
    AudioHandler,
    BLEND_NORMAL,
    BoxGeometry,
    ButtonComponentSystem,
    CULLFACE_NONE,
    CameraComponentSystem,
    Color,
    ContainerHandler,
    ELEMENTTYPE_TEXT,
    ElementComponentSystem,
    Entity,
    FILLMODE_FILL_WINDOW,
    FontHandler,
    KEY_ESCAPE,
    Keyboard,
    LAYERID_SKYBOX,
    LAYERID_UI,
    LINECAP_ROUND,
    LINEWIDTH_SCREEN,
    Mat4,
    Mesh,
    MeshInstance,
    Mouse,
    OrientedBox,
    PRIMITIVE_TRIANGLES,
    Plane,
    Quat,
    RESOLUTION_AUTO,
    Ray,
    RenderComponentSystem,
    ScreenComponentSystem,
    ScriptComponentSystem,
    SoundComponentSystem,
    SoundManager,
    StandardMaterial,
    TEXTURETYPE_RGBP,
    TextureHandler,
    TouchDevice,
    Vec2,
    Vec3,
    Vec4,
    WideLine,
    WideLineRenderer,
    XRSPACE_LOCALFLOOR,
    XRTARGETRAY_POINTER,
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

import uiCss from './ui.css';
import uiHtml from './ui.html';

/** @import { ElementComponent, XrInputSource, XrPlane } from 'playcanvas' */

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
    // the names of what you point at, the hints and the menu are made of user interface elements, and
    // the menu clicks when pressed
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

// On the desktop, the Studio stands in for your room. Its environment lights the models of the
// controllers and hands, in AR too.
const studio = assets.studio.resource.instantiateRenderEntity();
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

// the walls hide the environment, and in AR your room takes its place, so no view draws it as a sky
camera.camera.layers = camera.camera.layers.filter((id) => id !== LAYERID_SKYBOX);

// On the desktop, drag to look around the Studio from inside it. The script leaves the camera alone
// in XR.
camera.setPosition(-2.4, 2.3, -3.3);
camera.addComponent('script');
camera.script.create(CameraControls, {
    properties: {
        focusPoint: new Vec3(0.6, 1, 1.6),
        enableFly: false,
        enablePan: false,
        pitchRange: new Vec2(-50, 15),
        zoomRange: new Vec2(1.5, 4.2)
    }
});

// The models of the controllers and hands come from the WebXR Input Profiles
rig.addComponent('script');
rig.script.create(XrControllers);

// ----- What a headset knows of a room -----

// A headset that has scanned your room knows its planes: the floor, the walls and the ceiling, its
// doors and windows, and the tops of its furniture, each a flat polygon. It knows meshes too: a box
// around each piece of furniture, and on some headsets, a mesh of the whole room. Each can have a
// semantic label, which says what it is, from a list that browsers share:
// https://github.com/immersive-web/semantic-labels. A phone finds planes as its camera sees them, and
// knows only whether each is horizontal or vertical.

// Things of each kind are drawn in a color of their own. Frames are the doors, windows and art on a
// wall.
/** @type {Record<string, Color>} */
const COLORS = {
    floor: new Color(0.3, 0.8, 0.6),
    wall: new Color(0.4, 0.62, 1),
    ceiling: new Color(0.72, 0.62, 0.95),
    frame: new Color(1, 0.76, 0.3),
    furniture: new Color(1, 0.48, 0.42),
    other: new Color(0.75, 0.75, 0.75)
};

/**
 * Tells the kind of a thing from its semantic label.
 *
 * @param {string} label - Its label, such as 'floor', 'wall' or 'table', or '' when it has none.
 * @param {string} [orientation] - A plane's orientation: 'horizontal' or 'vertical', if known.
 * @returns {string} Its kind: one of the keys of COLORS.
 */
const kindOf = (label, orientation) => {
    switch (label) {
        case 'floor':
        case 'wall':
        case 'ceiling':
            return label;
        case 'door':
        case 'window':
        case 'wall art':
            return 'frame';
        case 'other':
            return 'other';
        case '':
            // a plane without a label, as a phone finds them, goes by which way it faces
            if (orientation === 'horizontal') return 'floor';
            return orientation === 'vertical' ? 'wall' : 'other';
        default:
            return 'furniture';
    }
};

/**
 * @param {string} label - Its semantic label, or '' when it has none.
 * @param {string} [orientation] - A plane's orientation: 'horizontal' or 'vertical', if known.
 * @returns {string} The name to show for a plane.
 */
const planeName = (label, orientation) => {
    if (label) return label.toUpperCase();
    return orientation ? `${orientation.toUpperCase()} SURFACE` : 'SURFACE';
};

/**
 * Creates a material that lets your room show through it, of a color unaffected by light. Things
 * don't hide one another, so it doesn't write depth, and a plane shows from either side.
 *
 * @param {Color} color - The color.
 * @param {number} opacity - How opaque it is.
 * @returns {StandardMaterial} The material.
 */
const fillMaterial = (color, opacity) => {
    const material = new StandardMaterial();
    material.useLighting = false;
    material.useSkybox = false;
    material.diffuse = Color.BLACK;
    material.emissive = color;
    material.opacity = opacity;
    material.blendType = BLEND_NORMAL;
    material.depthWrite = false;
    material.cull = CULLFACE_NONE;
    material.update();
    return material;
};

// A thing is filled faintly, and outlined with a thin line, and lights up when you point at it
/** @type {Record<string, { faint: StandardMaterial, lit: StandardMaterial, line: Color }>} */
const STYLES = {};
for (const [kind, color] of Object.entries(COLORS)) {
    STYLES[kind] = {
        faint: fillMaterial(color, 0.1),
        lit: fillMaterial(color, 0.3),
        line: color.clone().mulScalar(0.75)
    };
}
const LINE_WIDTH = 2;
const LIT_LINE_WIDTH = 4;

// the mesh of a whole room is fainter still, and has no outline: it is not a thing you point at
const roomMaterial = fillMaterial(new Color(0.85, 0.85, 0.9), 0.05);

// a mesh with more triangles than this and no label covers the whole room
const ROOM_TRIANGLES = 5000;

/**
 * Something in a room: a plane or a mesh the browser knows, or one of the Studio's made-up scan.
 *
 * @typedef {object} Thing
 * @property {string} kind - Its kind, one of the keys of COLORS, or 'room' for a mesh of a whole room.
 * @property {string} name - What it is, as shown: 'WALL', 'TABLE'...
 * @property {string} label - Its name and its size, as shown over it when you point at it.
 * @property {{ getPosition: () => Vec3, getRotation: () => Quat }} pose - Where it is: an XrPlane or
 * an XrMesh, which the browser moves as its idea of your room improves, or for the Studio, its entity.
 * @property {Entity} entity - Draws its fill, in its own space.
 * @property {MeshInstance} fill - The mesh instance of its fill.
 * @property {number[]} outline - Its outline, in its own space, as the x, y and z of each point.
 * @property {boolean} closed - Whether its outline closes back to its first point.
 * @property {Float32Array} world - Its outline, in world space.
 * @property {WideLine|null} line - Draws its outline. The mesh of a whole room has none.
 * @property {number[]|null} polygon - A plane's polygon, in its own space, as the x and z of its points.
 * @property {Float32Array|null} vertices - A mesh's vertices, as the browser last gave them.
 * @property {Vec3} min - The corner of its box with the least x, y and z, in its own space.
 * @property {Vec3} max - The opposite corner of its box.
 * @property {OrientedBox|null} box - For a mesh that you can point at, its box in world space.
 * @property {Vec3} position - Where it was when its outline was last drawn.
 * @property {Quat} rotation - How it was turned when its outline was last drawn.
 * @property {boolean} changed - Whether its shape has changed since its outline was last drawn.
 * @property {boolean} lit - Whether it is lit up, as something you point at.
 * @property {boolean} pointed - Whether something points at it this frame.
 */

/**
 * The things of a room, and what draws them.
 *
 * @typedef {object} Scan
 * @property {Thing[]} things - The things.
 * @property {Entity} root - The parent of the things' entities.
 * @property {WideLineRenderer} lines - Draws their outlines, a few pixels wide however far away.
 */

/**
 * @param {string} name - The name of its root entity.
 * @returns {Scan} An empty scan.
 */
const createScan = (name) => {
    const root = new Entity(name);
    app.root.addChild(root);
    const lines = new WideLineRenderer(app);
    lines.widthUnits = LINEWIDTH_SCREEN;
    app.on('destroy', () => lines.destroy());
    return { things: [], root, lines };
};

// the Studio's made-up scan, on the desktop, and the things of your room, in AR
const studioScan = createScan('Studio scan');
const roomScan = createScan('Room scan');
roomScan.root.enabled = false;
roomScan.lines.enabled = false;

/**
 * Adds a thing to a scan, without a shape yet.
 *
 * @param {Scan} scan - The scan.
 * @param {string} kind - Its kind.
 * @param {string} name - What it is.
 * @param {Thing['pose']|null} pose - Where it is, or null when its entity says.
 * @returns {Thing} The thing.
 */
const addThing = (scan, kind, name, pose) => {
    const entity = new Entity(name);
    const fill = new MeshInstance(new Mesh(device), kind === 'room' ? roomMaterial : STYLES[kind].faint);
    entity.addComponent('render', { meshInstances: [fill] });
    scan.root.addChild(entity);

    /** @type {Thing} */
    const thing = {
        kind,
        name,
        label: name,
        pose: pose ?? entity,
        entity,
        fill,
        outline: [],
        closed: false,
        world: new Float32Array(0),
        line: kind === 'room' ? null : new WideLine(),
        polygon: null,
        vertices: null,
        min: new Vec3(),
        max: new Vec3(),
        box: null,
        position: new Vec3(),
        rotation: new Quat(),
        changed: true,
        lit: false,
        pointed: false
    };
    scan.things.push(thing);
    return thing;
};

/**
 * @param {Scan} scan - The scan.
 * @param {Thing} thing - The thing to take away from it.
 */
const removeThing = (scan, thing) => {
    const index = scan.things.indexOf(thing);
    if (index < 0) return;
    scan.things.splice(index, 1);
    thing.entity.destroy();
    if (thing.line?.renderer) scan.lines.remove(thing.line);
};

/**
 * @param {Thing} thing - The thing.
 * @param {Float32Array} positions - The x, y and z of each vertex of its fill, in its own space.
 * @param {Uint32Array} indices - Three for each triangle of its fill.
 */
const setFill = (thing, positions, indices) => {
    const mesh = thing.fill.mesh;
    mesh.clear(true, false);
    mesh.setPositions(positions);
    mesh.setIndices(indices);
    mesh.update(PRIMITIVE_TRIANGLES);
};

/**
 * @param {ArrayLike<number>} a - Some lengths, in metres.
 * @param {ArrayLike<number>} b - Some more.
 * @returns {boolean} Whether there are as many of each, and each is within a millimetre of the other.
 */
const same = (a, b) => {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
        if (Math.abs(a[i] - b[i]) > 1e-3) return false;
    }
    return true;
};

/**
 * Gives a thing the shape of a plane: a polygon in the plane's own space, whose y axis is the
 * plane's normal. It is filled by a fan of triangles from the middle of the plane, where its own
 * space has its origin.
 *
 * @param {Thing} thing - The thing.
 * @param {ArrayLike<{ x: number, z: number }>} points - The points of the polygon.
 */
const setPlane = (thing, points) => {
    const count = points.length;
    /** @type {number[]} */
    const polygon = [];
    for (let i = 0; i < count; i++) polygon.push(points[i].x, points[i].z);

    // Quest Browser says that a plane has changed whenever it has moved, even a little: when its
    // shape is the same, it stays as it is
    if (thing.polygon && same(polygon, thing.polygon)) return;

    const positions = new Float32Array((count + 1) * 3);
    const indices = new Uint32Array(count * 3);
    /** @type {number[]} */
    const outline = [];
    thing.min.set(Infinity, 0, Infinity);
    thing.max.set(-Infinity, 0, -Infinity);
    for (let i = 0; i < count; i++) {
        const x = polygon[i * 2];
        const z = polygon[i * 2 + 1];
        positions[i * 3 + 3] = x;
        positions[i * 3 + 5] = z;

        // each triangle starts from the first vertex, the middle, whose index is 0
        indices[i * 3 + 1] = i + 1;
        indices[i * 3 + 2] = ((i + 1) % count) + 1;
        outline.push(x, 0, z);
        thing.min.x = Math.min(thing.min.x, x);
        thing.min.z = Math.min(thing.min.z, z);
        thing.max.x = Math.max(thing.max.x, x);
        thing.max.z = Math.max(thing.max.z, z);
    }
    setFill(thing, positions, indices);
    thing.outline = outline;
    thing.closed = true;
    thing.world = new Float32Array(outline.length);
    thing.polygon = polygon;
    thing.changed = true;
};

// A path along all twelve edges of a box, three of them twice, by corner: 1 for the corner's x at
// the box's max x rather than its min, 2 for its y and 4 for its z
const BOX_PATH = [0, 1, 5, 4, 0, 2, 3, 7, 6, 2, 3, 1, 5, 7, 6, 4];

/**
 * Gives a thing the shape of a mesh. A mesh you can point at, such as a piece of furniture, is
 * outlined by the box around it in its own space, and pointed at by that box too.
 *
 * @param {Thing} thing - The thing.
 * @param {Float32Array} vertices - The x, y and z of each vertex, in its own space.
 * @param {Uint32Array} indices - Three for each triangle.
 */
const setMesh = (thing, vertices, indices) => {
    // as for a plane, a mesh whose shape is the same stays as it is
    if (thing.vertices && same(vertices, thing.vertices)) return;
    thing.vertices = vertices.slice();
    setFill(thing, vertices, indices);
    if (thing.kind === 'room') return;

    const { min, max } = thing;
    min.set(Infinity, Infinity, Infinity);
    max.set(-Infinity, -Infinity, -Infinity);
    for (let i = 0; i < vertices.length; i += 3) {
        min.x = Math.min(min.x, vertices[i]);
        min.y = Math.min(min.y, vertices[i + 1]);
        min.z = Math.min(min.z, vertices[i + 2]);
        max.x = Math.max(max.x, vertices[i]);
        max.y = Math.max(max.y, vertices[i + 1]);
        max.z = Math.max(max.z, vertices[i + 2]);
    }
    thing.outline = [];
    for (const corner of BOX_PATH) {
        thing.outline.push(corner & 1 ? max.x : min.x, corner & 2 ? max.y : min.y, corner & 4 ? max.z : min.z);
    }
    thing.closed = false;
    thing.world = new Float32Array(thing.outline.length);
    thing.box = new OrientedBox(new Mat4(), new Vec3().sub2(max, min).mulScalar(0.5));
    thing.changed = true;
};

const AXES = [Vec3.RIGHT, Vec3.UP, Vec3.BACK];
const axis = new Vec3();

/**
 * Tells how big a thing is: across and along a level plane, across and up an upright plane, and
 * across, along and up a box.
 *
 * @param {Thing} thing - The thing.
 * @returns {string} Its size, to the centimetre, such as '4.21 x 2.58 m'.
 */
const sizeOf = (thing) => {
    // the axis of its own space that is nearest to upright
    let up = 0;
    let upright = -1;
    for (let i = 0; i < 3; i++) {
        thing.rotation.transformVector(AXES[i], axis);
        if (Math.abs(axis.y) > upright) {
            upright = Math.abs(axis.y);
            up = i;
        }
    }
    const sizes = [thing.max.x - thing.min.x, thing.max.y - thing.min.y, thing.max.z - thing.min.z];
    const height = sizes[up];
    const [across, along] = sizes.filter((size, i) => i !== up).sort((a, b) => b - a);

    // a plane has no depth: a level one measures across and along, and an upright one across and up
    let measures = [across, along, height];
    if (height < 0.005) measures = [across, along];
    else if (along < 0.005) measures = [across, height];
    return `${measures.map((size) => size.toFixed(2)).join(' x ')} m`;
};

const point = new Vec3();
const middle = new Vec3();
const inverse = new Quat();
const boxTransform = new Mat4();

/**
 * Keeps a thing where the browser says it is, and draws its outline again when it moves or changes
 * shape.
 *
 * @param {Scan} scan - The scan it belongs to.
 * @param {Thing} thing - The thing.
 */
const follow = (scan, thing) => {
    const position = thing.pose.getPosition();
    const rotation = thing.pose.getRotation();
    if (thing.pose !== thing.entity) {
        thing.entity.setPosition(position);
        thing.entity.setRotation(rotation);
    }
    // a move of less than a millimetre leaves the outline where it is
    if (!thing.changed && position.equalsApprox(thing.position, 1e-3) && rotation.equalsApprox(thing.rotation, 1e-4)) {
        return;
    }
    thing.changed = false;
    thing.position.copy(position);
    thing.rotation.copy(rotation);
    if (!thing.line) return;

    // the outline, in world space
    const { outline, world, line } = thing;
    for (let i = 0; i < outline.length; i += 3) {
        point.set(outline[i], outline[i + 1], outline[i + 2]);
        rotation.transformVector(point, point).add(position);
        world[i] = point.x;
        world[i + 1] = point.y;
        world[i + 2] = point.z;
    }
    line.closed = thing.closed;
    line.set(world, thing.lit ? COLORS[thing.kind] : STYLES[thing.kind].line, thing.lit ? LIT_LINE_WIDTH : LINE_WIDTH);
    if (!line.renderer) scan.lines.add(line);

    // the box of a mesh, in world space, for pointing at
    if (thing.box) {
        middle.add2(thing.min, thing.max).mulScalar(0.5);
        rotation.transformVector(middle, middle).add(position);
        thing.box.worldTransform = boxTransform.setTRS(middle, rotation, Vec3.ONE);
    }
    thing.label = `${thing.name}\n${sizeOf(thing)}`;
};

/**
 * Lights a thing up, as something you point at, or dims it again.
 *
 * @param {Thing} thing - The thing.
 * @param {boolean} lit - Whether it is lit up.
 */
const light = (thing, lit) => {
    thing.lit = lit;
    const style = STYLES[thing.kind];
    thing.fill.material = lit ? style.lit : style.faint;
    if (thing.line?.renderer) {
        thing.line.setColors(lit ? COLORS[thing.kind] : style.line);
        thing.line.setWidths(lit ? LIT_LINE_WIDTH : LINE_WIDTH);
    }
};

// ----- Your room -----

// In AR, each plane and mesh that the browser knows of your room is a thing. The browser can find
// more as it goes, change their shapes, and take them away. The things go when you leave AR.

// Quest Browser labels the box around a table, but not the boxes around other furniture: their labels
// come with their planes instead, such as the seat of a couch or a shelf of a bookcase. A box without
// a label takes the label of a plane of furniture within it.
let naming = false;

/**
 * @param {Scan} scan - The scan.
 */
const nameBoxes = (scan) => {
    naming = false;
    for (const box of scan.things) {
        if (!box.box || box.name !== 'OBJECT') continue;
        for (const plane of scan.things) {
            if (!plane.polygon || plane.kind !== 'furniture') continue;

            // the middle of the plane, in the box's own space, and how far outside the box it is
            middle.add2(plane.min, plane.max).mulScalar(0.5);
            plane.rotation.transformVector(middle, middle).add(plane.position).sub(box.position);
            inverse.copy(box.rotation).invert().transformVector(middle, middle);
            const { min, max } = box;
            const outside = Math.max(
                min.x - middle.x,
                middle.x - max.x,
                min.y - middle.y,
                middle.y - max.y,
                min.z - middle.z,
                middle.z - max.z
            );
            if (outside < 0.05) {
                box.kind = plane.kind;
                box.name = plane.name;
                box.entity.name = plane.name;
                box.changed = true;
                light(box, box.lit);
                break;
            }
        }
    }
};

app.xr.planeDetection.on('add', (/** @type {XrPlane} */ xrPlane) => {
    const thing = addThing(
        roomScan,
        kindOf(xrPlane.label, xrPlane.orientation),
        planeName(xrPlane.label, xrPlane.orientation),
        xrPlane
    );
    setPlane(thing, xrPlane.points);
    xrPlane.on('change', () => setPlane(thing, xrPlane.points));
    xrPlane.once('remove', () => removeThing(roomScan, thing));
    naming ||= thing.kind === 'furniture';
});

app.xr.meshDetection.on('add', (xrMesh) => {
    const label = xrMesh.label;
    const room = label === 'global mesh' || (!label && xrMesh.indices.length / 3 > ROOM_TRIANGLES);
    const thing = addThing(roomScan, room ? 'room' : kindOf(label), label ? label.toUpperCase() : 'OBJECT', xrMesh);
    setMesh(thing, xrMesh.vertices, xrMesh.indices);
    xrMesh.on('change', () => setMesh(thing, xrMesh.vertices, xrMesh.indices));
    xrMesh.once('remove', () => removeThing(roomScan, thing));
    naming ||= thing.name === 'OBJECT';
});

// ----- The Studio's scan -----

// On the desktop, a made-up scan of the Studio shows what AR draws of your room: planes for its
// floor, ceiling and walls, its window and its print, and boxes around its furniture, each a little
// off the Studio's own surfaces, as a headset's would be, with labels like those Quest Browser gives.

// a plane: its label, its middle, the Euler angles that turn +Y, its normal, to face into the room,
// and its size along its own x and z
/** @type {[string, number[], number[], number, number][]} */
const STUDIO_PLANES = [
    ['floor', [0, 0.01, 0], [0, 0, 0], 9.96, 9.96],
    ['ceiling', [0, 3.59, 0], [180, 0, 0], 9.96, 9.96],
    ['wall', [0, 1.8, -4.99], [90, 0, 0], 9.96, 3.58],
    ['wall', [0, 1.8, 4.99], [-90, 0, 0], 9.96, 3.58],
    ['wall', [-4.99, 1.8, 0], [0, 0, -90], 3.58, 9.96],
    ['wall', [4.99, 1.8, 0], [0, 0, 90], 3.58, 9.96],
    ['window', [0, 1.63, -4.97], [90, 0, 0], 9.9, 3.2],
    ['wall art', [0, 1.8, 4.95], [-90, 0, 0], 1.5, 1.05]
];

// a box: its label, its middle and its size
/** @type {[string, number[], number[]][]} */
const STUDIO_BOXES = [
    ['table', [0, 0.53, -1.1], [1.82, 1.06, 0.82]],
    ['couch', [-4.67, 0.23, 0], [0.44, 0.46, 2.42]],
    ['shelf', [0, 0.36, 4.75], [2.42, 0.72, 0.48]],
    ['shelf', [3.4, 1.06, 4.82], [1.85, 2.12, 0.34]],
    ['lamp', [1.85, 0.8, 4.6], [0.4, 1.6, 0.4]]
];

for (const [label, [x, y, z], [ex, ey, ez], sizeX, sizeZ] of STUDIO_PLANES) {
    const thing = addThing(studioScan, kindOf(label), planeName(label), null);
    thing.entity.setPosition(x, y, z);
    thing.entity.setEulerAngles(ex, ey, ez);
    const hx = sizeX / 2;
    const hz = sizeZ / 2;
    setPlane(thing, [
        { x: -hx, z: -hz },
        { x: hx, z: -hz },
        { x: hx, z: hz },
        { x: -hx, z: hz }
    ]);
}

for (const [label, [x, y, z], [sx, sy, sz]] of STUDIO_BOXES) {
    const thing = addThing(studioScan, kindOf(label), label.toUpperCase(), null);
    thing.entity.setPosition(x, y, z);
    const geometry = new BoxGeometry({ halfExtents: new Vec3(sx / 2, sy / 2, sz / 2) });
    setMesh(thing, new Float32Array(geometry.positions), new Uint32Array(geometry.indices));
}

// ----- Pointing -----

// Each controller and hand points along its ray, the middle of a phone's screen points the way the
// phone faces, and on the desktop, the mouse points into the Studio. The nearest thing it points at
// lights up, and its name and size float there.

/**
 * Something that points: a controller, a hand, a phone or the mouse.
 *
 * @typedef {object} Aim
 * @property {Ray} ray - Where it points from, and which way.
 * @property {boolean} pointing - Whether it points this frame.
 * @property {Thing|null} thing - The thing it points at.
 * @property {Vec3} point - Where it meets the thing.
 * @property {Entity} label - The name and size of the thing, floating there.
 * @property {ElementComponent} text - The text of the label.
 * @property {WideLine|null} ray3d - The ray of a controller or a hand, as drawn.
 * @property {boolean} rayShown - Whether the ray is drawn.
 */

/**
 * Creates a text that floats in the world: a screen in world space whose units are millimetres,
 * holding a text element, which faces +Z.
 *
 * @param {number} fontSize - The height of its letters, in millimetres.
 * @returns {{ screen: Entity, text: ElementComponent }} The screen, and the text element.
 */
const createText = (fontSize) => {
    const screen = new Entity('Text');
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
    return { screen, text: /** @type {ElementComponent} */ (text.element) };
};

// The rays of the controllers and hands are wide lines a few pixels across, as easy to see far away
// as up close
const rays = new WideLineRenderer(app);
rays.widthUnits = LINEWIDTH_SCREEN;
rays.capacity = 4;
app.on('destroy', () => rays.destroy());

const BRIGHT = new Color(0.95, 0.95, 0.92);
const FAINT = new Color(0.5, 0.5, 0.52);

/**
 * @param {boolean} withRay - Whether a ray is drawn from it to what it points at.
 * @returns {Aim} An aim.
 */
const createAim = (withRay) => {
    const { screen: label, text } = createText(26);
    const ray3d = withRay ? new WideLine() : null;
    if (ray3d) ray3d.cap = LINECAP_ROUND;
    return { ray: new Ray(), pointing: false, thing: null, point: new Vec3(), label, text, ray3d, rayShown: false };
};

/**
 * @param {Aim} aim - The aim to destroy.
 */
const destroyAim = (aim) => {
    aim.label.destroy();
    if (aim.ray3d && aim.rayShown) rays.remove(aim.ray3d);
};

/** @type {Map<XrInputSource|null, Aim>} */
const aims = new Map();

// the mouse, on the desktop
const mouseAim = createAim(false);

app.xr.input.on('add', (/** @type {XrInputSource} */ inputSource) => {
    if (inputSource.targetRayMode === XRTARGETRAY_POINTER) aims.set(inputSource, createAim(true));
});

app.xr.input.on('remove', (/** @type {XrInputSource} */ inputSource) => {
    const aim = aims.get(inputSource);
    if (aim) {
        destroyAim(aim);
        aims.delete(inputSource);
    }
});

/**
 * Whether a point is within a polygon: whether a line from it crosses the polygon's edges an odd
 * number of times.
 *
 * @param {number[]} polygon - The x and z of the polygon's points.
 * @param {number} x - The x of the point.
 * @param {number} z - The z of the point.
 * @returns {boolean} Whether the point is within.
 */
const within = (polygon, x, z) => {
    let crossings = 0;
    for (let i = 0, j = polygon.length - 2; i < polygon.length; j = i, i += 2) {
        const xi = polygon[i];
        const zi = polygon[i + 1];
        const xj = polygon[j];
        const zj = polygon[j + 1];
        if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) crossings++;
    }
    return crossings % 2 === 1;
};

const plane = new Plane();
const normal = new Vec3();
const hit = new Vec3();
const local = new Vec3();

/**
 * Finds the nearest thing of a scan along a ray. Where two meet, as a window meets its wall, or a
 * table's top its box, what's in or on the wall or floor counts as nearer, and a box nearer still.
 *
 * @param {Scan} scan - The scan.
 * @param {Ray} ray - The ray.
 * @param {Vec3} meets - Set to where the ray meets the thing found.
 * @returns {Thing|null} The thing found, if any.
 */
const pick = (scan, ray, meets) => {
    let found = null;
    let nearest = Infinity;
    for (const thing of scan.things) {
        if (thing.kind === 'room') continue;
        let distance;
        if (thing.polygon) {
            // where the ray meets the plane, within its polygon
            thing.rotation.transformVector(Vec3.UP, normal);
            plane.setFromPointNormal(thing.position, normal);
            if (!plane.intersectsRay(ray, hit)) continue;
            inverse.copy(thing.rotation).invert().transformVector(local.sub2(hit, thing.position), local);
            if (!within(thing.polygon, local.x, local.z)) continue;
            const structure = thing.kind === 'floor' || thing.kind === 'wall' || thing.kind === 'ceiling';
            distance = hit.distance(ray.origin) - (structure ? 0 : 0.02);
        } else {
            if (!thing.box?.intersectsRay(ray, hit)) continue;
            distance = hit.distance(ray.origin) - 0.03;
        }
        if (distance < nearest) {
            nearest = distance;
            found = thing;
            meets.copy(hit);
        }
    }
    return found;
};

const target = new Vec3();
const lift = new Vec3();

// On the desktop, the names float over the Studio's furniture, never hidden by it: the camera clears
// the depth buffer before it draws the user interface. Not in AR, where a hand or a controller in
// front of a name should hide it, as it hides the menu's buttons.
const uiLayer = app.scene.layers.getLayerById(LAYERID_UI);
uiLayer.clearDepthBuffer = true;

/**
 * Puts the name and size of what an aim points at where it meets it: a little toward you and above,
 * facing you, upright however you tilt your head, and as big to you however far away.
 *
 * @param {Aim} aim - The aim.
 * @param {Vec3} eye - Where you look from.
 */
const showLabel = (aim, eye) => {
    const thing = /** @type {Thing} */ (aim.thing);
    if (aim.text.text !== thing.label) aim.text.text = thing.label;
    const distance = eye.distance(aim.point);
    const scale = 0.001 * math.clamp(distance, 0.4, 6);
    aim.label.setLocalScale(scale, scale, scale);
    lift.sub2(eye, aim.point)
        .normalize()
        .mulScalar(Math.min(0.1, distance / 4))
        .add(aim.point);
    lift.y += 30 * scale;
    aim.label.setPosition(lift);
    aim.label.lookAt(target.sub2(lift, eye).add(lift), Vec3.UP);
};

// On the desktop, the mouse points while it is over the page
let mouseX = -1;
let mouseY = -1;
app.mouse.on('mousemove', (event) => {
    mouseX = event.x;
    mouseY = event.y;
});
const mouseLeave = () => {
    mouseX = -1;
};
canvas.addEventListener('mouseleave', mouseLeave);
app.on('destroy', () => canvas.removeEventListener('mouseleave', mouseLeave));

const near = new Vec3();
const far = new Vec3();
const ends = [0, 0, 0, 0, 0, 0];

// whether a controller, a hand or the phone has pointed at something in AR
let pointed = false;

/**
 * Finds what an aim points at, and floats its name and size there.
 *
 * @param {Aim} aim - The aim.
 * @param {Scan} scan - The things it can point at.
 * @param {Vec3} eye - Where you look from.
 */
const aimAt = (aim, scan, eye) => {
    aim.thing = aim.pointing ? pick(scan, aim.ray, aim.point) : null;
    aim.label.enabled = !!aim.thing;
    if (!aim.thing) return;
    aim.thing.pointed = true;
    showLabel(aim, eye);
};

/**
 * Draws the ray of a controller or a hand: to what it points at, or fainter, a short way ahead.
 *
 * @param {Aim} aim - The aim.
 */
const drawRay = (aim) => {
    const ray3d = /** @type {WideLine} */ (aim.ray3d);
    if (aim.pointing !== aim.rayShown) {
        if (aim.pointing) rays.add(ray3d);
        else rays.remove(ray3d);
        aim.rayShown = aim.pointing;
    }
    if (!aim.pointing) return;
    const { origin, direction } = aim.ray;
    const reach = aim.thing ? aim.point.distance(origin) : 0.4;
    ends[0] = origin.x;
    ends[1] = origin.y;
    ends[2] = origin.z;
    ends[3] = origin.x + direction.x * reach;
    ends[4] = origin.y + direction.y * reach;
    ends[5] = origin.z + direction.z * reach;
    ray3d.set(ends, aim.thing ? BRIGHT : FAINT, aim.thing ? 3 : 2);
};

app.on('update', () => {
    const scan = app.xr.active ? roomScan : studioScan;
    for (const thing of scan.things) {
        follow(scan, thing);
        thing.pointed = false;
    }
    if (naming && scan === roomScan) nameBoxes(scan);
    const eye = camera.getPosition();

    // the mouse, while it is over the page
    mouseAim.pointing = !app.xr.active && mouseX >= 0;
    if (mouseAim.pointing) {
        camera.camera.screenToWorld(mouseX, mouseY, camera.camera.nearClip, near);
        camera.camera.screenToWorld(mouseX, mouseY, camera.camera.farClip, far);
        mouseAim.ray.set(near, far.sub(near).normalize());
    }
    aimAt(mouseAim, scan, eye);

    for (const [inputSource, aim] of aims) {
        if (inputSource) {
            // a controller or a hand points along its ray, but a hand that has lost tracking doesn't
            aim.pointing = !inputSource.hand || inputSource.hand.tracking;
            if (aim.pointing) aim.ray.set(inputSource.getOrigin(), inputSource.getDirection());
        } else {
            // the middle of a phone's screen points the way the phone faces
            aim.ray.set(eye, camera.forward);
            aim.pointing = true;
        }
        aimAt(aim, scan, eye);
        pointed ||= !!aim.thing;
        if (aim.ray3d) drawRay(aim);
    }

    // the things pointed at light up, and the others dim
    for (const thing of scan.things) {
        if (thing.line && thing.pointed !== thing.lit) light(thing, thing.pointed);
    }
});

// ----- The hint -----

// In AR, a hint floats in front of you until you have pointed at something, and a notice says what
// happened when the room setup can't open
const hint = createText(26);
const HINTS = {
    headset: 'Point at a wall, the floor or a piece of furniture\nto see what your headset knows it as',
    phone: 'Move your phone slowly to find surfaces,\nthen aim the middle of the screen at one',
    none: "Your headset hasn't shared any of this room.\nPress SET UP ROOM on the menu (left palm or X)",
    nothing: "This page can't see your room: the browser\ndoesn't share it, or you didn't allow it"
};

// the hint shows for this long at least, and on a headset, when nothing of the room has turned up
// by then, it says how to set the room up
const HINT_TIME = 4;

let hintPlaced = false;
let sinceStart = 0;
let notice = '';
let noticeTime = 0;
const forward = new Vec3();

/**
 * Shows a notice in front of you for a while, in place of the hint.
 *
 * @param {string} text - The notice.
 */
const showNotice = (text) => {
    notice = text;
    noticeTime = 5;
    hintPlaced = false;
};

app.on('update', (/** @type {number} */ dt) => {
    noticeTime = Math.max(0, noticeTime - dt);
    sinceStart += dt;
    if (!app.xr.active || (pointed && sinceStart > HINT_TIME && !noticeTime)) {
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

    let text = HINTS.headset;
    if (noticeTime) text = notice;
    else if (!app.xr.planeDetection.available && !app.xr.meshDetection.available) text = HINTS.nothing;
    else if (aims.has(null)) text = HINTS.phone;
    else if (!roomScan.things.length && sinceStart > HINT_TIME) text = HINTS.none;
    if (hint.text.text !== text) hint.text.text = text;
});

// ----- The menu -----

// The menu shows on your left hand: turn your left palm toward you, or press X on the left
// controller. Touch a button with a fingertip, or point at it and pinch, or pull the trigger.
const menu = new Entity('Menu');
menu.addComponent('script');
menu.script.create(XrMenu, {
    properties: {
        menuItems: [
            { label: 'SET UP ROOM', eventName: 'menu:setup' },
            { label: 'EXIT AR', eventName: 'menu:exit' }
        ],
        buttonWidth: 0.1,
        clickSound: assets.click,
        fontAsset: assets.font,
        buttonTexture: assets.buttonTexture
    }
});
app.root.addChild(menu);

// SET UP ROOM opens the headset's room setup, where you mark out your walls and furniture. A session
// can open it only once.
let setUp = false;
app.on('menu:setup', () => {
    if (setUp) {
        showNotice('The room setup opens once each time you enter AR.\nLeave AR and enter again to open it again');
        return;
    }
    setUp = true;
    app.xr.initiateRoomCapture((err) => {
        if (!err) return;
        setUp = false;
        showNotice(`The room setup did not open:\n${err.message}`);
    });
});
app.on('menu:exit', () => app.xr.end());

// ----- The session -----

const backdrop = camera.camera.clearColor.clone();
const transparent = new Color(0, 0, 0, 0);

/**
 * @param {Scan} scan - The scan.
 * @param {boolean} shown - Whether it is shown.
 */
const showScan = (scan, shown) => {
    scan.root.enabled = shown;
    scan.lines.enabled = shown;
};

if (app.xr.supported) {
    const available = () => app.xr.isAvailable(XRTYPE_AR);
    const update = () => {
        button.disabled = !available();
        if (!available()) {
            message('Immersive AR is not available. Open this page in the browser of an AR headset or phone.');
            return;
        }
        const planes = app.xr.planeDetection.supported;
        const meshes = app.xr.meshDetection.supported;
        if (!planes && !meshes) {
            message('This browser shares nothing of your room in AR: it supports neither plane nor mesh detection.');
            return;
        }
        let text =
            'In AR, see the floor, walls and furniture that your headset knows of your room, and point at one to see what it is and how big.';
        if (!meshes) text += ' This browser finds surfaces, but not furniture.';
        if (!planes) text += ' This browser knows furniture, but not surfaces.';
        message(text);
    };

    // a browser can find out that AR is available after the page loads, or later stop offering it
    app.xr.on(`available:${XRTYPE_AR}`, update);
    update();

    button.addEventListener('click', () => {
        if (!available()) return;
        camera.camera.startXr(XRTYPE_AR, XRSPACE_LOCALFLOOR, {
            planeDetection: true,
            meshDetection: true,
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
        showScan(studioScan, false);
        showScan(roomScan, true);
        mouseAim.label.enabled = false;
        camera.camera.clearColor = transparent;
        uiLayer.clearDepthBuffer = false;
        pointed = false;
        hintPlaced = false;
        sinceStart = 0;
        noticeTime = 0;
        setUp = false;

        // a phone's screen shows the room, and a headset shows it all around you
        if (app.xr.session?.interactionMode === 'screen-space') aims.set(null, createAim(false));
    });

    app.xr.on('end', () => {
        button.hidden = false;
        studio.enabled = true;
        showScan(studioScan, true);
        showScan(roomScan, false);
        camera.camera.clearColor = backdrop;
        uiLayer.clearDepthBuffer = true;
        while (roomScan.things.length) removeThing(roomScan, roomScan.things[0]);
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
    message('This browser does not support WebXR.');
}
