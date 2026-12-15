import {
    AppBase,
    AppOptions,
    Asset,
    AssetListLoader,
    AudioHandler,
    ButtonComponentSystem,
    CameraComponentSystem,
    CollisionComponentSystem,
    Color,
    ContainerHandler,
    ElementComponentSystem,
    Entity,
    EnvLighting,
    FILLMODE_FILL_WINDOW,
    FontHandler,
    KEY_ESCAPE,
    Keyboard,
    Mouse,
    RESOLUTION_AUTO,
    RenderComponentSystem,
    RigidBodyComponentSystem,
    ScreenComponentSystem,
    ScriptComponentSystem,
    SoundComponentSystem,
    SoundManager,
    TEXTURETYPE_RGBM,
    TEXTURETYPE_RGBP,
    TONEMAP_NEUTRAL,
    TextureHandler,
    TouchDevice,
    Vec2,
    Vec3,
    WasmModule,
    XRSPACE_LOCALFLOOR,
    XRTYPE_VR,
    XrManager,
    createGraphicsDevice,
    math,
    meshoptInitialize
} from 'playcanvas';
import { CameraControls } from 'playcanvas/scripts/esm/camera-controls.mjs';
import { XrControllers } from 'playcanvas/scripts/esm/xr/xr-controllers.mjs';
import { XrMenu } from 'playcanvas/scripts/esm/xr/xr-menu.mjs';
import { XrNavigation } from 'playcanvas/scripts/esm/xr/xr-navigation.mjs';

import { data, deviceType } from 'examples/context';

import uiCss from './ui.css';
import uiHtml from './ui.html';

/** @import { StandardMaterial } from 'playcanvas' */

const canvas = /** @type {HTMLCanvasElement} */ (document.getElementById('application-canvas'));
window.focus();

// The Enter VR button and a line of status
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

// The physics engine, ammo.js, loads first: the teleport arc and the ground under your feet are
// found by casting rays against the colliders of the Terrace
WasmModule.setConfig('Ammo', {
    glueUrl: './assets/wasm/ammo/ammo.wasm.js',
    wasmUrl: './assets/wasm/ammo/ammo.wasm.wasm',
    fallbackUrl: './assets/wasm/ammo/ammo.js'
});
await new Promise((resolve) => {
    WasmModule.getInstance('Ammo', () => resolve());
});

// The meshes of the Terrace are meshopt compressed: the decoder loads with them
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
    CollisionComponentSystem,
    RigidBodyComponentSystem,
    // the settings menu is made of user interface elements, and clicks when pressed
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
    terrace: new Asset('terrace', 'container', { url: './assets/models/xr-terrace.glb' }),
    lightmap: new Asset(
        'lightmap',
        'texture',
        { url: './assets/textures/xr-terrace-lightmap.webp' },
        { type: TEXTURETYPE_RGBM }
    ),
    sky: new Asset(
        'sky',
        'texture',
        { url: './assets/hdri/xr-terrace-sky.webp' },
        { type: TEXTURETYPE_RGBP, mipmaps: false }
    ),
    envAtlas: new Asset(
        'env-atlas',
        'texture',
        { url: './assets/cubemaps/xr-terrace-env-atlas.png' },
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

// ----- The Terrace -----

// The light of the Terrace is baked into a lightmap, which the materials multiply their colors by,
// so the scene needs no lights. With no lights and no reflections, nothing is shiny either, which
// spares the meshes their normals.
for (const asset of assets.terrace.resource.materials) {
    const material = /** @type {StandardMaterial} */ (asset.resource);
    material.lightMap = assets.lightmap.resource;
    material.lightMapUv = 1;
    material.useLighting = false;
    material.useSkybox = false;
    material.useMetalness = false;
    material.specular = Color.BLACK;
    material.update();
}
const terrace = assets.terrace.resource.instantiateRenderEntity();
app.root.addChild(terrace);

// The colliders of the Terrace are boxes: empty nodes named collider-..., scaled to half their
// size. Each becomes a box that doesn't move, for the teleport arc to land on and for your feet to
// find the ground on.
for (const node of terrace.find((node) => node.name.startsWith('collider-'))) {
    const entity = /** @type {Entity} */ (node);
    const halfExtents = entity.getLocalScale().clone();
    entity.setLocalScale(1, 1, 1);
    entity.addComponent('collision', { type: 'box', halfExtents });
    entity.addComponent('rigidbody', { type: 'static' });
}

// The sky, the sea and the hills around the Terrace are a panorama, shown as the skybox. What you
// hold in VR, your controllers or hands, is lit by an environment captured on the Terrace.
app.scene.skybox = EnvLighting.generateSkyboxCubemap(assets.sky.resource);
app.scene.envAtlas = assets.envAtlas.resource;

// the panorama is only needed to make the skybox, so its memory is freed
assets.sky.unload();

// ----- You -----

// The camera rig is the parent of the camera, and what moves you about the Terrace: in VR, the
// camera follows your head, relative to the rig
const rig = new Entity('Rig');
app.root.addChild(rig);

const camera = new Entity('Camera');
camera.addComponent('camera', {
    nearClip: 0.05,
    farClip: 100,
    // the lightmap is brighter than 1 in the sun, so the colors are tone mapped
    toneMapping: TONEMAP_NEUTRAL
});
rig.addChild(camera);

// On the desktop, drag to orbit around the Terrace. The camera looks down on it from high enough to
// stay clear of the villa's roof. The script leaves the camera alone in VR.
camera.setPosition(5.2, 4.6, 3.2);
camera.addComponent('script');
camera.script.create(CameraControls, {
    properties: {
        focusPoint: new Vec3(-1.2, 0.5, -4.6),
        enableFly: false,
        enablePan: false,
        pitchRange: new Vec2(-80, -22),
        zoomRange: new Vec2(5, 11)
    }
});

// The models of the controllers and hands come from the WebXR Input Profiles. The navigation
// moves the rig: aim and pull the trigger, or pinch, to teleport, push the left thumbstick to move
// and the right one to turn.
rig.addComponent('script');
rig.script.create(XrControllers);
const navigation = /** @type {XrNavigation} */ (rig.script.create(XrNavigation));

// The navigation finds where you can stand by casting rays at the colliders: the teleport arc lands
// on the ground, and moving follows it up and down the steps, the ramp and the stairs
navigation.castRay = (start, end) => app.systems.rigidbody.raycastFirst(start, end)?.point ?? null;

// Each session starts in the middle of the courtyard, facing north, toward the deck and the sea
app.xr.on('start', () => {
    rig.setPosition(0, 0, 0);
    rig.setEulerAngles(0, 0, 0);
});

// Back to the start, from the menu: you're in the middle of the courtyard again, facing north, as
// when the session started, whichever way you face in your room. The navigation keeps track of the
// height of the ground the rig stands on, so it is told it when the rig is put down somewhere.
const headForward = new Vec3();
const headOffset = new Vec3();
const backToStart = () => {
    // the rig turns against the way your head faces in it
    camera.getLocalRotation().transformVector(Vec3.FORWARD, headForward);
    rig.setEulerAngles(0, -Math.atan2(-headForward.x, -headForward.z) * math.RAD_TO_DEG, 0);

    // and moves to put your head over the middle of the courtyard
    rig.getRotation().transformVector(camera.getLocalPosition(), headOffset);
    rig.setPosition(-headOffset.x, 0, -headOffset.z);
    navigation.currentGroundHeight = 0;
};

// ----- Settings -----

// The ways to move, changed in VR on the menu, and on the desktop in the controls panel. Moving
// with the thumbstick goes up to 3 meters a second, in steps of half a meter a second, and stops
// at 0.
const MAX_SPEED = 3;
const SPEED_STEP = 0.5;
const TURNS = ['snap', 'smooth', 'none'];

/**
 * @param {boolean} on - Whether it is on.
 * @returns {string} ON or OFF.
 */
const onOff = (on) => (on ? 'ON' : 'OFF');

/**
 * @param {string} turn - How the right thumbstick turns you: 'snap', 'smooth' or 'none'.
 * @returns {string} What the menu shows for it.
 */
const turnLabel = (turn) => (turn === 'snap' ? 'SNAP' : turn === 'smooth' ? 'SMOOTH' : 'OFF');

// In VR, the menu shows on your left hand: press X on the left controller, or turn your left palm
// toward you. Point at it and pull the trigger, or touch it with a finger.
const menu = new Entity('Menu');
menu.addComponent('script');
const MENU_TELEPORT = 0;
const MENU_SPEED = 1;
const MENU_TURN = 2;
const MENU_GROUND = 3;
const MENU_VERTICAL = 4;
const xrMenu = /** @type {XrMenu} */ (
    menu.script.create(XrMenu, {
        properties: {
            menuItems: [
                { label: 'TELEPORT', eventName: 'menu:teleport' },
                { type: 'number', label: 'MOVE', value: '', decEvent: 'menu:slower', incEvent: 'menu:faster' },
                { label: 'TURN', eventName: 'menu:turn' },
                { label: 'FOLLOW GROUND', eventName: 'menu:ground' },
                { label: 'SNAP UP AND DOWN', eventName: 'menu:vertical' },
                { label: 'BACK TO START', eventName: 'menu:start' },
                { label: 'EXIT VR', eventName: 'menu:exit' }
            ],
            // wide enough for the longest label, SNAP UP AND DOWN: OFF, at full size
            buttonWidth: 0.11,
            clickSound: assets.click,
            fontAsset: assets.font,
            buttonTexture: assets.buttonTexture
        }
    })
);
app.root.addChild(menu);

// The settings apply to the navigation, and show on the menu
const apply = () => {
    const speed = data.get('data.speed');
    navigation.enableTeleport = data.get('data.teleport');
    navigation.movementSpeed = speed;
    navigation.turnMode = data.get('data.turn');
    navigation.followGround = data.get('data.followGround');
    navigation.enableSnapVertical = data.get('data.snapVertical');

    xrMenu.setItemLabel(MENU_TELEPORT, `TELEPORT: ${onOff(navigation.enableTeleport)}`);
    xrMenu.setItemValue(MENU_SPEED, speed > 0 ? `${speed} M/S` : 'OFF');
    xrMenu.setItemLabel(MENU_TURN, `TURN: ${turnLabel(navigation.turnMode)}`);
    xrMenu.setItemLabel(MENU_GROUND, `FOLLOW GROUND: ${onOff(navigation.followGround)}`);
    xrMenu.setItemLabel(MENU_VERTICAL, `SNAP UP AND DOWN: ${onOff(navigation.enableSnapVertical)}`);
};
data.on('*:set', apply);
data.set('data', {
    teleport: true,
    speed: 1.5,
    turn: 'snap',
    followGround: true,
    snapVertical: false
});

/**
 * Steps the speed of moving to the next one slower or faster.
 *
 * @param {number} step - -1 for slower, 1 for faster.
 */
const stepSpeed = (step) => {
    const speed = Math.round(data.get('data.speed') / SPEED_STEP + step) * SPEED_STEP;
    data.set('data.speed', Math.min(Math.max(speed, 0), MAX_SPEED));
};

app.on('menu:teleport', () => data.set('data.teleport', !data.get('data.teleport')));
app.on('menu:slower', () => stepSpeed(-1));
app.on('menu:faster', () => stepSpeed(1));
app.on('menu:turn', () => data.set('data.turn', TURNS[(TURNS.indexOf(data.get('data.turn')) + 1) % TURNS.length]));
app.on('menu:ground', () => data.set('data.followGround', !data.get('data.followGround')));
app.on('menu:vertical', () => data.set('data.snapVertical', !data.get('data.snapVertical')));
app.on('menu:start', backToStart);
app.on('menu:exit', () => app.xr.end());

// ----- The session -----

if (app.xr.supported) {
    const available = () => app.xr.isAvailable(XRTYPE_VR);
    const update = () => {
        button.disabled = !available();
        message(
            available()
                ? 'In VR, press X on the left controller, or turn your left palm toward you, for the settings.'
                : 'Immersive VR is not available. Open this page in the browser of a VR headset.'
        );
    };

    // a browser can find out that VR is available after the page loads, or later stop offering it
    app.xr.on(`available:${XRTYPE_VR}`, update);
    update();

    button.addEventListener('click', () => {
        if (!available()) return;
        camera.camera.startXr(XRTYPE_VR, XRSPACE_LOCALFLOOR, {
            callback: (err) => {
                if (err) message(`Immersive VR failed to start: ${err.message}`);
            }
        });
    });

    app.xr.on('start', () => {
        button.hidden = true;
    });
    app.xr.on('end', () => {
        button.hidden = false;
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
