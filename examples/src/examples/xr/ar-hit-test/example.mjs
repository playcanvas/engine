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

/** @import { ElementComponent, XrInputSource } from 'playcanvas' */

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

// the names over the rings, the hints and the menu are user interface elements (featureUi), and
// the menu clicks when pressed (featureSound)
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
// and the floor a plant. They are models from Blender, lit by the environment, and each comes with
// a soft contact shadow: a transparent square that darkens the surface it hangs or stands on, the
// real one in AR included.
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

// On the desktop, the pieces are in the Studio, each on the kind of surface it's for: the clock on
// the back wall, the lamp on the sideboard and the plant on the floor. The Studio is turned around,
// so that the daylight from its window wall falls on them. Its environment, turned with it, lights
// the pieces, in AR too.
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
createPiece('wall', showcase).setPosition(1.65, 1.75, -5);
createPiece('table', showcase).setPosition(0.3, 0.7, -4.75);
createPiece('floor', showcase).setPosition(1.65, 0, -4.6);

// ----- You -----

// In XR, the camera follows your head, relative to its parent, the rig. With the local-floor
// reference space, the origin is the floor under where you stood when the session started.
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

// On the desktop, drag to orbit around the pieces. The script leaves the camera alone in XR.
camera.setPosition(0.15, 1.35, -2.05);
camera.addComponent('script');
camera.script.create(CameraControls, {
    properties: {
        focusPoint: new Vec3(0.95, 1, -4.7),
        enableFly: false,
        enablePan: false,
        pitchRange: new Vec2(-60, 10),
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
 * @property {Entity|null} held - The piece that the select placed, which follows the aim while the
 * select is held.
 * @property {string|null} heldSurface - The kind of surface the piece held is for.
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
        held: null,
        heldSurface: null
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

// ----- Placing -----

// Pull the trigger or pinch, or tap on a phone, to place the piece the surface takes where the ring
// is. Hold on, and the piece slides with the ring, across surfaces of its kind, then stays when you
// let go. Placing more than 16 pieces takes away the oldest.
const MAX_PIECES = 16;

/** @type {Entity[]} */
const placed = [];

/**
 * @param {Aim} aim - The aim whose select ended.
 */
const release = (aim) => {
    aim.pending = false;
    aim.held = null;
    aim.heldSurface = null;
};

const clear = () => {
    for (const piece of placed) destroyPiece(piece);
    placed.length = 0;
    for (const aim of aims.values()) release(aim);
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

        // place a piece where the ring is, once the select is on a surface that takes one
        if (aim.pending && found && aim.surface) {
            aim.pending = false;
            aim.held = createPiece(aim.surface, app.root);
            aim.heldSurface = aim.surface;
            placed.push(aim.held);
            if (placed.length > MAX_PIECES) {
                destroyPiece(/** @type {Entity} */ (placed.shift()));
            }
            hinting = false;
        }

        // the piece held slides with the ring, while the ring is on a surface of its kind
        if (aim.held && found && aim.surface === aim.heldSurface) {
            putPiece(aim.held, aim.surface, aim.position, aim.normal);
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
});

// ----- The hint -----

// In AR, a hint floats in front of you until you place a piece
const hint = createText(26);
const HINTS = {
    headset: 'Point at a wall, a table or the floor, and pull\nthe trigger or pinch to place a piece there',
    phone: 'Move your phone slowly to find surfaces,\nthen tap to place a piece on the ring',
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
        message(
            available()
                ? 'In AR, point at a wall, a table or the floor, and pull the trigger, pinch or tap to place a clock, a lamp or a plant there.'
                : 'Immersive AR is not available. Open this page in the browser of an AR headset or phone.'
        );
    };

    // a browser can find out that AR is available after the page loads, or later stop offering it
    app.xr.on(`available:${XRTYPE_AR}`, update);
    update();

    button.addEventListener('click', () => {
        if (!available()) return;
        camera.camera.startXr(XRTYPE_AR, XRSPACE_LOCALFLOOR, {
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

    // the pieces you placed belong to your room, so they go with it
    app.xr.on('end', () => {
        button.hidden = false;
        studio.enabled = true;
        showcase.enabled = true;
        camera.camera.clearColor = backdrop;
        app.xr.hitTest.off('available', startPhoneAim);
        clear();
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
