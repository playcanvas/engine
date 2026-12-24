import {
    AppBase,
    AppOptions,
    Asset,
    AssetListLoader,
    Color,
    DEVICETYPE_NULL,
    ELEMENTTYPE_TEXT,
    Entity,
    FILLMODE_FILL_WINDOW,
    ImageSky,
    KEY_ESCAPE,
    Keyboard,
    LAYERID_SKYBOX,
    LINECAP_ROUND,
    LINEWIDTH_SCREEN,
    Mesh,
    MeshInstance,
    Mouse,
    NullGraphicsDevice,
    Quat,
    RESOLUTION_AUTO,
    StandardMaterial,
    TEXTURETYPE_RGBP,
    TorusGeometry,
    TouchDevice,
    Vec2,
    Vec3,
    Vec4,
    WASMMODULE_MESHOPT,
    WasmModule,
    WideLine,
    WideLineRenderer,
    XRSPACE_LOCALFLOOR,
    XRSPACE_VIEWER,
    XRTARGETRAY_POINTER,
    XRTARGETRAY_SCREEN,
    XRTRACKABLE_MESH,
    XRTRACKABLE_PLANE,
    XRTYPE_AR,
    createGraphicsDevice,
    featureBackground,
    featureFontAssets,
    featureGltfAssets,
    featureRender,
    featureScripts,
    featureSound,
    featureTextureAssets,
    featureUi,
    featureXr,
    math
} from 'playcanvas';
import { CameraControls } from 'playcanvas/scripts/esm/camera-controls.mjs';
import { XrControllers } from 'playcanvas/scripts/esm/xr/xr-controllers.mjs';
import { XrMenu } from 'playcanvas/scripts/esm/xr/xr-menu.mjs';

import { deviceType } from 'examples/context';

import uiCss from './ui.css';
import uiHtml from './ui.html';

/** @import { ElementComponent, XrAnchor, XrInputSource } from 'playcanvas' */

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

// The meshes of the Studio and the pieces are meshopt compressed: the decoder loads with them
WasmModule.setConfig(WASMMODULE_MESHOPT, { url: './assets/wasm/meshopt/meshopt_decoder.mjs' });

const device =
    deviceType === DEVICETYPE_NULL
        ? new NullGraphicsDevice(canvas)
        : await createGraphicsDevice(canvas, { deviceTypes: [deviceType] });
device.maxPixelRatio = Math.min(window.devicePixelRatio, 2);

const createOptions = new AppOptions();
createOptions.graphicsDevice = device;
createOptions.mouse = new Mouse(canvas);
createOptions.touch = new TouchDevice(canvas);
createOptions.keyboard = new Keyboard(window);

// the names over the rings, the notes over the pieces, the hints and the menu are user interface
// elements (featureUi), and the menu clicks when pressed (featureSound)
createOptions.features = [
    featureTextureAssets,
    featureFontAssets,
    featureGltfAssets,
    featureXr,
    featureUi,
    featureSound,
    featureScripts,
    featureRender,
    featureBackground
];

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
    studio: new Asset('studio', 'gltf', { url: './assets/models/xr-studio.glb' }),
    clock: new Asset('clock', 'gltf', { url: './assets/models/wall-clock.glb' }),
    lamp: new Asset('lamp', 'gltf', { url: './assets/models/table-lamp.glb' }),
    plant: new Asset('plant', 'gltf', { url: './assets/models/potted-plant.glb' }),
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

// ----- The pieces -----

// Each kind of surface in a room takes a piece of its own: a wall takes a clock, a table a lamp,
// and the floor a plant. They are the pieces of the ar-hit-test example, models from Blender, lit
// by the environment, each with a soft contact shadow.
/** @type {Record<string, { asset: typeof assets.clock, name: string }>} */
const PIECES = {
    wall: { asset: assets.clock, name: 'CLOCK' },
    table: { asset: assets.lamp, name: 'LAMP' },
    floor: { asset: assets.plant, name: 'PLANT' }
};

// the hands of each clock: hour, minute and second
/** @type {Map<Entity, Entity[]>} */
const clocks = new Map();

/**
 * Creates a piece.
 *
 * @param {string} surface - The kind of surface it is for: 'wall', 'table' or 'floor'.
 * @param {Entity} parent - The entity to add it to.
 * @returns {Entity} The piece.
 */
const createPiece = (surface, parent) => {
    const piece = PIECES[surface].asset.resource.instantiateRenderEntity();
    if (surface === 'wall') {
        const names = ['HourHand', 'MinuteHand', 'SecondHand'];
        clocks.set(
            piece,
            names.map((name) => /** @type {Entity} */ (piece.findByName(name)))
        );
    }
    parent.addChild(piece);
    return piece;
};

/**
 * @param {Entity} piece - The piece to destroy.
 */
const destroyPiece = (piece) => {
    clocks.delete(piece);
    piece.destroy();
};

// The clocks tell the local time. Their hands turn about the middle of the dial, which faces +Z,
// and move on a step each second.
const timeZone = new Date().getTimezoneOffset() * 60;
app.on('update', () => {
    const time = Math.floor(Date.now() / 1000) - timeZone;
    const hours = (time / 3600) % 12;
    const minutes = (time / 60) % 60;
    const seconds = time % 60;
    for (const [hour, minute, second] of clocks.values()) {
        hour.setLocalEulerAngles(0, 0, -30 * hours);
        minute.setLocalEulerAngles(0, 0, -6 * minutes);
        second.setLocalEulerAngles(0, 0, -6 * seconds);
    }
});

// ----- The Studio -----

// On the desktop, the pieces are in the Studio, at its oak slat wall: the clock on the slats, the
// lamp on the bench, which is high enough to count as a table, and the plant on the floor. The
// Studio is turned around, as in ar-hit-test, and its environment, turned with it, lights the
// pieces, in AR too.
const studio = assets.studio.resource.instantiateRenderEntity();
studio.setEulerAngles(0, 180, 0);
app.root.addChild(studio);

const sky = new ImageSky({ envLighting: assets.envAtlas.resource });
app.scene.environment.sky = sky;
app.scene.environment.rotation.setFromEulerAngles(0, 180, 0);
app.scene.background.sky = sky;
app.scene.background.rotation.setFromEulerAngles(0, 180, 0);

const showcase = new Entity('Showcase');
app.root.addChild(showcase);
const showClock = createPiece('wall', showcase);
showClock.setPosition(4.97, 1.62, 0.35);
showClock.setEulerAngles(0, -90, 0);
const showLamp = createPiece('table', showcase);
showLamp.setPosition(4.67, 0.45, -0.65);
showLamp.setEulerAngles(0, -110, 0);
const showPlant = createPiece('floor', showcase);
showPlant.setPosition(4.55, 0, 1.75);
showPlant.setEulerAngles(0, -100, 0);

// ----- You -----

// In XR, the camera follows your head, relative to its parent, the rig. With the local-floor
// reference space, the origin is the floor under where you stood when the session started. The rig
// stays there, so the poses of anchors in the reference space are poses in the scene too.
const rig = new Entity('Rig');
app.root.addChild(rig);

const camera = new Entity('Camera');
camera.addComponent('camera', {
    nearClip: 0.05,
    farClip: 30
});
rig.addChild(camera);

// the walls hide the environment, and in AR your room takes its place, so no view draws it as a sky
camera.camera.layers = camera.camera.layers.filter((id) => id !== LAYERID_SKYBOX);

// On the desktop, drag to orbit around the pieces, on the room's side of the wall. The script
// leaves the camera alone in XR.
camera.setPosition(1.2, 1.45, -1.2);
camera.addComponent('script');
camera.script.create(CameraControls, {
    properties: {
        focusPoint: new Vec3(4.7, 0.85, 0.45),
        enableFly: false,
        enablePan: false,
        pitchRange: new Vec2(-60, 10),
        yawRange: new Vec2(-160, -20),
        zoomRange: new Vec2(1.5, 4)
    }
});

// The models of the controllers and hands come from the WebXR Input Profiles
rig.addComponent('script');
rig.script.create(XrControllers);

// ----- Aiming -----

// Each controller and hand aims along its ray, and on a phone, the middle of the screen aims. A hit
// test finds the surface of your room that it aims at, and a ring lies on the surface, with the
// name of the piece the surface takes floating over it, or grey and nameless on a surface that
// takes no piece, such as a ceiling.

// a surface within 30 degrees of level that faces up is the floor or a table, and a surface within
// 30 degrees of upright is a wall
const LEVEL = Math.cos(30 * math.DEG_TO_RAD);
const UPRIGHT = Math.sin(30 * math.DEG_TO_RAD);

// a level surface less than 30 cm above the floor of the reference space is the floor. A headset
// knows where the floor is, but a phone may only guess (Chrome on Android puts it 1.2 m below where
// the phone was when AR started)
const TABLE_HEIGHT = 0.3;

/**
 * Tells which kind of surface the hit test found.
 *
 * @param {Vec3} position - Where it found it.
 * @param {Vec3} normal - The direction the surface faces.
 * @returns {string|null} 'wall', 'table' or 'floor', or null for a surface that takes no piece.
 */
const surfaceKind = (position, normal) => {
    if (normal.y > LEVEL) {
        return position.y < TABLE_HEIGHT ? 'floor' : 'table';
    }
    return Math.abs(normal.y) < UPRIGHT ? 'wall' : null;
};

// The hit test reports only when it finds a surface, so a ring hides when it hasn't for a moment
const LOST_TIME = 0.15;

/**
 * @param {Color} color - The color.
 * @returns {StandardMaterial} A material of the color, unaffected by light.
 */
const unlit = (color) => {
    const material = new StandardMaterial();
    material.useLighting = false;
    material.useEnvironment = false;
    material.diffuse = Color.BLACK;
    material.emissive = color;
    material.update();
    return material;
};
const BRIGHT = new Color(0.95, 0.95, 0.92);
const FAINT = new Color(0.5, 0.5, 0.52);
const ringMaterial = unlit(BRIGHT);
const faintMaterial = unlit(FAINT);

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

// The rays of the controllers and hands are wide lines a few pixels across, so they're as easy to
// see far away as up close
const rays = new WideLineRenderer(app);
rays.widthUnits = LINEWIDTH_SCREEN;
rays.capacity = 4;
app.on('destroy', () => rays.destroy());

/**
 * @typedef {object} Placed
 * @property {Entity} piece - The piece.
 * @property {string} surface - The kind of surface it is for.
 * @property {number} time - When it was placed, in milliseconds since 1970.
 * @property {XrAnchor|null} anchor - Its anchor, while the browser keeps track of it.
 * @property {string|null} uuid - The UUID of its anchor, once the browser has saved it.
 * @property {Entity} note - A note that floats over it for a few seconds, such as when it was
 * placed.
 * @property {ElementComponent} text - The text of the note.
 * @property {number} noteTime - How much longer the note shows, in seconds.
 */

/**
 * @typedef {object} Aim
 * @property {Entity} reticle - The ring, on the surface aimed at.
 * @property {MeshInstance} ring - The mesh instance of the ring.
 * @property {Entity} label - The name of the piece the surface takes, floating over the ring.
 * @property {ElementComponent} text - The text of the name.
 * @property {WideLine|null} ray - The ray of a controller or a hand, drawn to the ring.
 * @property {boolean} rayShown - Whether the ray is drawn.
 * @property {Vec3} position - Where the surface aimed at is.
 * @property {Quat} rotation - The pose of the surface, whose y axis is its normal.
 * @property {Vec3} normal - The direction the surface faces.
 * @property {string|null} surface - The kind of surface: 'wall', 'table' or 'floor', or null.
 * @property {number} sinceFound - The time since the hit test last found a surface, in seconds.
 * @property {boolean} pending - Whether a select has started, which places a piece as soon as the
 * aim is on a surface that takes one.
 * @property {Placed|null} held - The piece that the select placed, which follows the aim while the
 * select is held.
 */

/** @type {Map<XrInputSource|null, Aim>} */
const aims = new Map();

/**
 * Creates an aim, for a controller or a hand, or for the middle of a phone's screen.
 *
 * @param {boolean} withRay - Whether a ray is drawn to the ring.
 * @returns {Aim} The aim.
 */
const createAim = (withRay) => {
    // the ring is 20 cm across, and its mesh goes with it
    const reticle = new Entity('Reticle');
    const geometry = new TorusGeometry({ ringRadius: 0.1, tubeRadius: 0.004, segments: 64, sides: 8 });
    const ring = new MeshInstance(Mesh.fromGeometry(device, geometry), ringMaterial);
    reticle.addComponent('render', { meshInstances: [ring] });
    reticle.enabled = false;
    app.root.addChild(reticle);

    const { screen: label, text } = createText(30);
    const ray = withRay ? new WideLine() : null;
    if (ray) ray.cap = LINECAP_ROUND;

    return {
        reticle,
        ring,
        label,
        text,
        ray,
        rayShown: false,
        position: new Vec3(),
        rotation: new Quat(),
        normal: new Vec3(),
        surface: null,
        sinceFound: Infinity,
        pending: false,
        held: null
    };
};

/**
 * @param {Aim} aim - The aim to destroy.
 */
const destroyAim = (aim) => {
    aim.reticle.destroy();
    aim.label.destroy();
    if (aim.ray && aim.rayShown) rays.remove(aim.ray);
};

/**
 * Takes a result of an aim's hit test: a surface, where it is and which way it faces.
 *
 * @param {Aim} aim - The aim.
 * @param {Vec3} position - Where the hit test found a surface.
 * @param {Quat} rotation - The pose of the surface, whose y axis is its normal.
 */
const onResult = (aim, position, rotation) => {
    aim.position.copy(position);
    aim.rotation.copy(rotation);
    rotation.transformVector(Vec3.UP, aim.normal);
    aim.surface = surfaceKind(aim.position, aim.normal);
    aim.sinceFound = 0;
};

/**
 * Starts the hit test of a controller or a hand, against the planes and meshes of your room, or
 * its planes alone, in a browser that finds no meshes.
 *
 * @param {XrInputSource} inputSource - The controller or hand.
 * @param {string[]} entityTypes - What the hit test finds.
 */
const startHitTest = (inputSource, entityTypes) => {
    inputSource.hitTestStart({
        entityTypes,
        callback: (err) => {
            if (err && entityTypes.length > 1) startHitTest(inputSource, [XRTRACKABLE_PLANE]);
        }
    });
};

// ----- Saving -----

// A browser that keeps anchors between sessions keeps them for the whole site, each with a UUID,
// and the page keeps which piece stands on each, and when it was placed, in local storage
const STORAGE_KEY = 'playcanvas-examples/xr/ar-anchors';

/** @type {Record<string, { surface: string, time: number }>} */
let saved = {};
try {
    saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') ?? {};
} catch {
    saved = {};
}
const store = () => localStorage.setItem(STORAGE_KEY, JSON.stringify(saved));

const DAYS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

/**
 * @param {number} time - When a piece was placed, in milliseconds since 1970.
 * @returns {string} When it was placed: 'PLACED TODAY 09:41', 'PLACED TUE 18:05' within the week
 * or 'PLACED 9 DEC 18:05' before that.
 */
const placedText = (time) => {
    const date = new Date(time);
    const now = new Date();
    let day = `${date.getDate()} ${MONTHS[date.getMonth()]}`;
    if (date.toDateString() === now.toDateString()) day = 'TODAY';
    else if (now.getTime() - time < 6 * 24 * 3600 * 1000) day = DAYS[date.getDay()];
    const hours = String(date.getHours()).padStart(2, '0');
    const minutes = String(date.getMinutes()).padStart(2, '0');
    return `PLACED ${day} ${hours}:${minutes}`;
};

// ----- Placing -----

// Pull the trigger or pinch, or tap on a phone, to place the piece the surface takes where the ring
// is. Hold on, and the piece slides with the ring, across surfaces of its kind. When you let go, it
// is anchored where it is: the browser keeps it there in your room, as its idea of the room
// improves. A browser keeps only a few anchors for each site (Quest Browser keeps 8), so placing
// more than 8 pieces takes away the oldest, and forgets its anchor to make room.
const MAX_PIECES = 8;

/** @type {Placed[]} */
const placed = [];

/**
 * Shows a note over a piece, for a while.
 *
 * @param {Placed} entry - The piece.
 * @param {string} text - The note.
 * @param {number} time - How long it shows, in seconds.
 */
const showNote = (entry, text, time) => {
    entry.text.text = text;
    entry.noteTime = time;
};

/**
 * Takes a piece away, and its anchor.
 *
 * @param {Placed} entry - The piece.
 * @param {boolean} forget - Whether it is gone for good: it doesn't come back next time.
 */
const removePiece = (entry, forget) => {
    placed.splice(placed.indexOf(entry), 1);
    destroyPiece(entry.piece);
    entry.note.destroy();
    if (forget && entry.uuid) {
        delete saved[entry.uuid];
        store();
        app.xr.anchors.forget(entry.uuid);
    }

    // only once it is forgotten: Quest Browser can't forget an anchor it has deleted
    entry.anchor?.destroy();
};

/**
 * Adds a piece to those placed.
 *
 * @param {string} surface - The kind of surface it is for.
 * @param {number} time - When it was placed, in milliseconds since 1970.
 * @returns {Placed} The piece.
 */
const addPiece = (surface, time) => {
    const { screen: note, text } = createText(26);
    const piece = createPiece(surface, app.root);
    /** @type {Placed} */
    const entry = { piece, surface, time, anchor: null, uuid: null, note, text, noteTime: 0 };
    placed.push(entry);
    return entry;
};

/**
 * Keeps a piece on its anchor, which the browser moves as its idea of your room improves.
 *
 * @param {Placed} entry - The piece.
 * @param {XrAnchor} anchor - Its anchor.
 */
const follow = (entry, anchor) => {
    entry.anchor = anchor;
    const move = () => {
        entry.piece.setPosition(anchor.getPosition());
        entry.piece.setRotation(anchor.getRotation());
        entry.piece.enabled = true;
    };
    anchor.on('change', move);

    // an anchor the browser loses leaves its piece where it last was
    anchor.once('destroy', () => {
        anchor.off('change', move);
        if (entry.anchor === anchor) entry.anchor = null;
    });
};

/**
 * Anchors a piece where it is and, in a browser that keeps anchors, saves it for next time. A note
 * over the piece says whether it was saved.
 *
 * @param {Placed} entry - The piece.
 */
const anchorPiece = (entry) => {
    if (!app.xr.anchors.available) return;
    app.xr.anchors.create(entry.piece.getPosition(), entry.piece.getRotation(), (err, anchor) => {
        if (err || !anchor) return;

        // the piece may have gone while the browser made the anchor
        if (!placed.includes(entry)) {
            anchor.destroy();
            return;
        }
        follow(entry, anchor);

        if (!app.xr.anchors.persistence) return;
        anchor.persist((err, uuid) => {
            const here = placed.includes(entry);
            if (!uuid) {
                if (here) showNote(entry, 'NOT SAVED', 3);
                return;
            }

            // a piece cleared away while the browser saved it is forgotten, but one that went
            // because you left AR comes back next time
            if (!here && app.xr.active) {
                app.xr.anchors.forget(uuid);
                return;
            }
            entry.uuid = uuid;
            saved[uuid] = { surface: entry.surface, time: entry.time };
            store();
            if (here) showNote(entry, 'SAVED', 2);
        });
    });
};

/**
 * Brings back the pieces placed before, each with a note of when it was placed, as the browser
 * finds their anchors in your room.
 */
const restorePieces = () => {
    if (!app.xr.anchors.persistence) return;
    for (const uuid of app.xr.anchors.uuids ?? []) {
        // the browser keeps the anchors of the whole site, and only this example's come back here
        const record = saved[uuid];
        if (!record) continue;
        app.xr.anchors.restore(uuid, (err, anchor) => {
            if (!anchor) return;

            // you may have left AR while the browser looked for it
            if (!app.xr.active) {
                anchor.destroy();
                return;
            }

            // the piece shows once the browser knows where the anchor is
            const entry = addPiece(record.surface, record.time);
            entry.uuid = uuid;
            entry.piece.enabled = false;
            follow(entry, anchor);
            showNote(entry, placedText(record.time), 6);
        });
    }
};
app.xr.anchors.on('available', restorePieces);

/**
 * @param {Aim} aim - The aim whose select ended, which anchors the piece it held.
 */
const release = (aim) => {
    aim.pending = false;
    if (aim.held) anchorPiece(aim.held);
    aim.held = null;
};

// Clearing takes every piece away for good. It forgets every anchor the browser keeps for the
// site: those of pieces that didn't come back this time too, and any that an earlier version of this
// page left behind, which would otherwise take up room. It forgets them before it takes the pieces
// away, with their anchors.
const clear = () => {
    for (const aim of aims.values()) {
        aim.pending = false;
        aim.held = null;
    }
    for (const uuid of app.xr.anchors.uuids ?? []) {
        app.xr.anchors.forget(uuid);
    }
    while (placed.length) {
        removePiece(placed[placed.length - 1], false);
    }
    saved = {};
    store();
};

const target = new Vec3();

/**
 * Puts a piece on a surface: a clock flat on a wall and upright, and a lamp or a plant upright,
 * turned to face you.
 *
 * @param {Entity} piece - The piece.
 * @param {string} surface - The kind of surface it is for.
 * @param {Vec3} position - Where it goes.
 * @param {Vec3} normal - The direction the surface faces.
 */
const putPiece = (piece, surface, position, normal) => {
    piece.setPosition(position);
    if (surface === 'wall') {
        piece.lookAt(target.sub2(position, normal), Vec3.UP);
        return;
    }
    // looking at a point beyond it, away from you, so that its front faces you
    const head = camera.getPosition();
    target.set(2 * position.x - head.x, position.y, 2 * position.z - head.z);
    if (target.distance(position) > 0.01) {
        piece.lookAt(target, Vec3.UP);
    }
};

app.xr.input.on('add', (/** @type {XrInputSource} */ inputSource) => {
    // a tap on a phone's screen places a piece where the middle of the screen aims
    if (inputSource.targetRayMode === XRTARGETRAY_SCREEN) {
        inputSource.on('selectstart', () => {
            const aim = aims.get(null);
            if (aim) aim.pending = true;
        });
        inputSource.on('selectend', () => {
            const aim = aims.get(null);
            if (aim) release(aim);
        });
        return;
    }

    // a controller or a hand aims along its ray
    if (inputSource.targetRayMode !== XRTARGETRAY_POINTER) return;
    const aim = createAim(true);
    aims.set(inputSource, aim);
    startHitTest(inputSource, [XRTRACKABLE_PLANE, XRTRACKABLE_MESH]);
    inputSource.on('hittest:result', (hitTestSource, position, rotation) => onResult(aim, position, rotation));

    // The select is the menu's when it starts on one of the menu's buttons: the menu says so as the
    // select starts, after these handlers of the controller's or hand's own events
    inputSource.on('selectstart', () => {
        aim.pending = true;
    });
    inputSource.on('selectend', () => release(aim));
});

app.xr.input.on('remove', (/** @type {XrInputSource} */ inputSource) => {
    const aim = aims.get(inputSource);
    if (aim) {
        release(aim);
        destroyAim(aim);
        aims.delete(inputSource);
    }
});

app.on('xr:menu:select', (/** @type {XrInputSource} */ inputSource) => {
    const aim = aims.get(inputSource);
    if (aim) aim.pending = false;
});

const ends = [0, 0, 0, 0, 0, 0];
const lift = new Vec3();
const ahead = new Vec3();

// the hint goes once you have placed a piece
let hinting = false;

app.on('update', (/** @type {number} */ dt) => {
    const head = camera.getPosition();
    for (const [inputSource, aim] of aims) {
        aim.sinceFound += dt;

        // a hand that has lost tracking aims nowhere
        const tracked = !inputSource?.hand || inputSource.hand.tracking;
        const found = tracked && aim.sinceFound < LOST_TIME;

        // place a piece where the ring is, once the select is on a surface that takes one, and
        // take away the oldest when there are too many
        if (aim.pending && found && aim.surface) {
            aim.pending = false;
            aim.held = addPiece(aim.surface, Date.now());
            if (placed.length > MAX_PIECES) {
                removePiece(
                    placed.reduce((a, b) => (b.time < a.time ? b : a)),
                    true
                );
            }
            hinting = false;
        }

        // the piece held slides with the ring, while the ring is on a surface of its kind
        if (aim.held && found && aim.surface === aim.held.surface) {
            putPiece(aim.held.piece, aim.surface, aim.position, aim.normal);
        }

        // the ring lies on the surface, under the name of the piece it takes
        aim.reticle.enabled = found;
        aim.label.enabled = found && !!aim.surface;
        if (found) {
            aim.reticle.setPosition(aim.position);
            aim.reticle.setRotation(aim.rotation);
            const material = aim.surface ? ringMaterial : faintMaterial;
            if (aim.ring.material !== material) aim.ring.material = material;
            if (aim.surface) {
                const name = PIECES[aim.surface].name;
                if (aim.text.text !== name) aim.text.text = name;

                // a little off the surface, over the top of the ring on a wall, and over its middle
                // on a level surface, facing you and upright, however you tilt your head
                lift.copy(aim.normal).mulScalar(0.02).add(aim.position);
                lift.y += aim.surface === 'wall' ? 0.13 : 0.04;
                aim.label.setPosition(lift);
                aim.label.lookAt(target.sub2(lift, head).add(lift), Vec3.UP);
            }
        }

        // the ray of a controller or a hand reaches to the ring, or a short way ahead, fainter
        if (aim.ray && inputSource) {
            const shown = tracked;
            if (shown !== aim.rayShown) {
                if (shown) rays.add(aim.ray);
                else rays.remove(aim.ray);
                aim.rayShown = shown;
            }
            if (shown) {
                const origin = inputSource.getOrigin();
                const end = found ? aim.position : ahead.copy(inputSource.getDirection()).mulScalar(0.4).add(origin);
                ends[0] = origin.x;
                ends[1] = origin.y;
                ends[2] = origin.z;
                ends[3] = end.x;
                ends[4] = end.y;
                ends[5] = end.z;
                aim.ray.set(ends, found ? BRIGHT : FAINT, found ? 3 : 2);
            }
        }
    }

    // a note floats over the top of its piece, facing you and upright: over a clock and a little out
    // from the wall, and over the shade of a lamp and the leaves of a plant
    for (const entry of placed) {
        const shown = entry.noteTime > 0 && entry.piece.enabled;
        entry.note.enabled = shown;
        if (!shown) continue;
        entry.noteTime -= dt;
        const wall = entry.surface === 'wall';
        lift.copy(entry.piece.forward)
            .mulScalar(wall ? -0.03 : 0)
            .add(entry.piece.getPosition());
        lift.y += wall ? 0.22 : entry.surface === 'table' ? 0.56 : 1.2;
        entry.note.setPosition(lift);
        entry.note.lookAt(target.sub2(lift, head).add(lift), Vec3.UP);
    }
});

// ----- The hint -----

// In AR, a hint floats in front of you until you place a piece. It says whether what you place
// comes back next time: in a browser that keeps anchors between sessions, it does.
const kept = app.xr.anchors.persistence
    ? 'What you place will still be there next time'
    : 'What you place stays put until you leave AR';
const hint = createText(26);
const HINTS = {
    headset: `Point at a wall, a table or the floor, and pull\nthe trigger or pinch to place a piece there.\n${kept}`,
    phone: `Move your phone slowly to find surfaces,\nthen tap to place a piece on the ring.\n${kept}`,
    none: "No surfaces found yet. If your room isn't set up,\nset it up in your headset's settings",
    unavailable: 'This browser finds no surfaces:\nit does not support hit testing'
};

// on a headset, when no surface turns up for this long, the hint says why there may be none
const NONE_TIME = 5;

let hintPlaced = false;
let sinceAnyFound = 0;
const forward = new Vec3();

app.on('update', (/** @type {number} */ dt) => {
    if (!app.xr.active || !hinting) {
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

    let any = false;
    for (const aim of aims.values()) any ||= aim.sinceFound < LOST_TIME;
    sinceAnyFound = any ? 0 : sinceAnyFound + dt;

    let text = HINTS.headset;
    if (!app.xr.hitTest.available) text = HINTS.unavailable;
    else if (aims.has(null)) text = HINTS.phone;
    else if (sinceAnyFound > NONE_TIME) text = HINTS.none;
    if (hint.text.text !== text) hint.text.text = text;
});

// ----- The menu -----

// The menu shows on your left hand: turn your left palm toward you, or press X on the left
// controller. Touch a button with a fingertip, or point at it and pinch, or pull the trigger: the
// select is the menu's, and places no piece.
const menu = new Entity('Menu');
menu.addComponent('script');
menu.script.create(XrMenu, {
    properties: {
        menuItems: [
            { label: 'CLEAR', eventName: 'menu:clear' },
            { label: 'EXIT AR', eventName: 'menu:exit' }
        ],
        clickSound: assets.click,
        fontAsset: assets.font,
        buttonTexture: assets.buttonTexture
    }
});
app.root.addChild(menu);

app.on('menu:clear', clear);
app.on('menu:exit', () => app.xr.end());

// ----- The session -----

const backdrop = camera.camera.clearColor.clone();
const transparent = new Color(0, 0, 0, 0);

/**
 * On a phone, the middle of the screen aims, with a hit test along the viewer's ray. A phone finds
 * surfaces in its camera image as you move it, so it can miss plain walls, and until it has found a
 * surface, the ring can fall through it to the floor beyond.
 */
const startPhoneAim = () => {
    const aim = createAim(false);
    aims.set(null, aim);
    app.xr.hitTest.start({
        spaceType: XRSPACE_VIEWER,
        entityTypes: [XRTRACKABLE_PLANE],
        callback: (err, hitTestSource) => {
            hitTestSource?.on('result', (position, rotation) => onResult(aim, position, rotation));
        }
    });
};

if (app.xr.supported) {
    const available = () => app.xr.isAvailable(XRTYPE_AR);
    const update = () => {
        button.disabled = !available();
        let text = 'Immersive AR is not available. Open this page in the browser of an AR headset or phone.';
        if (available()) {
            text = 'In AR, place a clock, a lamp or a plant on a wall, a table or the floor. ';
            if (!app.xr.anchors.supported) {
                text += 'This browser does not support anchors, so they may drift from where you put them.';
            } else if (!app.xr.anchors.persistence) {
                text += 'They stay where you put them until you leave AR: this browser does not keep anchors.';
            } else {
                text += 'They stay where you put them, and come back the next time you enter AR.';
            }
        }
        message(text);
    };

    // a browser can find out that AR is available after the page loads, or later stop offering it
    app.xr.on(`available:${XRTYPE_AR}`, update);
    update();

    button.addEventListener('click', () => {
        if (!available()) return;
        camera.camera.startXr(XRTYPE_AR, XRSPACE_LOCALFLOOR, {
            anchors: true,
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
        showcase.enabled = false;
        camera.camera.clearColor = transparent;
        hinting = true;
        hintPlaced = false;
        sinceAnyFound = 0;

        // a phone's screen shows the room, and a headset shows it all around you
        if (app.xr.session?.interactionMode === 'screen-space') {
            if (app.xr.hitTest.available) startPhoneAim();
            else app.xr.hitTest.once('available', startPhoneAim);
        }
    });

    // the pieces go with your room, while the anchors of those saved stay saved for next time
    app.xr.on('end', () => {
        button.hidden = false;
        studio.enabled = true;
        showcase.enabled = true;
        camera.camera.clearColor = backdrop;
        app.xr.hitTest.off('available', startPhoneAim);
        for (const aim of aims.values()) destroyAim(aim);
        aims.clear();
        while (placed.length) {
            removePiece(placed[placed.length - 1], false);
        }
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
