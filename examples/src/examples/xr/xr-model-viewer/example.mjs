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
    Mouse,
    NullGraphicsDevice,
    RESOLUTION_AUTO,
    TEXTURETYPE_RGBP,
    TouchDevice,
    Vec2,
    Vec3,
    Vec4,
    WASMMODULE_MESHOPT,
    WasmModule,
    XRSPACE_LOCALFLOOR,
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
import { XrManipulation } from 'playcanvas/scripts/esm/xr/xr-manipulation.mjs';
import { XrMenu } from 'playcanvas/scripts/esm/xr/xr-menu.mjs';

import { deviceType } from 'examples/context';

import uiCss from './ui.css';
import uiHtml from './ui.html';

/** @import { StandardMaterial, XrInputSource } from 'playcanvas' */

const canvas = /** @type {HTMLCanvasElement} */ (document.getElementById('application-canvas'));
window.focus();

// The Enter VR and Enter AR buttons, and a line of status
const ui = document.createElement('div');
ui.innerHTML = uiHtml;
document.body.appendChild(ui);
const css = document.createElement('style');
css.innerHTML = uiCss;
document.head.appendChild(css);

const enterButtons = /** @type {HTMLElement} */ (document.querySelector('.xr-buttons'));

/**
 * @param {string} msg - The message.
 */
const message = (msg) => {
    /** @type {HTMLElement} */ (document.querySelector('.xr-message')).textContent = msg;
};

// The meshes of the Studio and the chair are meshopt compressed: the decoder loads with them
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

// the menu and the size readout are user interface elements (featureUi), and the menu clicks
// when pressed (featureSound)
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
    chair: new Asset('chair', 'gltf', { url: './assets/models/lounge-chair.glb' }),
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

// The Studio is turned around: you face its back wall, with the window wall behind you, so that
// the daylight falls on the front of the chair. Its own light is baked into its textures. Its
// environment, turned with it, lights the chair, your controllers and your hands.
const studio = assets.studio.resource.instantiateRenderEntity();
studio.setPosition(0, 0, 0.6);
studio.setEulerAngles(0, 180, 0);
app.root.addChild(studio);

const sky = new ImageSky({ envLighting: assets.envAtlas.resource });
app.scene.environment.sky = sky;
app.scene.environment.rotation.setFromEulerAngles(0, 180, 0);
app.scene.background.sky = sky;
app.scene.background.rotation.setFromEulerAngles(0, 180, 0);

// ----- The chair -----

// The chair stands on the floor 1.5 m in front of you, facing you, at its true size
const chair = assets.chair.resource.instantiateRenderEntity();
chair.setPosition(0, 0, -1.5);
app.root.addChild(chair);

// A soft contact shadow comes with the chair: a transparent square that darkens whatever floor is
// under it, the real one in AR included. It is taken from the chair here, so that it can stay on
// the floor under the chair wherever you hold it, and fade as you lift it.
const shadow = /** @type {Entity} */ (chair.findByName('Shadow'));
shadow.reparent(app.root);
const shadowMaterial = /** @type {StandardMaterial} */ (shadow.render.meshInstances[0].material);

// how high the chair is, at its true size, when its shadow has faded away
const FADE_HEIGHT = 0.5;

// When you let go of the chair, it falls back to the floor, as fast as it would in the real world
const GRAVITY = 9.81;

// The chair snaps to its true size when it comes within 5% of it, so that you can always scale it
// back to exactly its true size, and carrying or turning it at its true size keeps it there
const SNAP = 0.05;

// whether you hold the chair, and how fast it falls when you don't
let holding = false;
let fallSpeed = 0;
app.on('xr:manipulation:active', (/** @type {boolean} */ active) => {
    holding = active;
});

let shadowOpacity = 1;
app.on('update', (/** @type {number} */ dt) => {
    // near its true size, the chair snaps to it
    const scale = chair.getLocalScale().x;
    const size = Math.abs(scale - 1) < SNAP ? 1 : scale;
    if (size !== scale) {
        chair.setLocalScale(size, size, size);
    }

    // the floor holds the chair up, and the chair falls to it when you let go
    const { x, y: height, z } = chair.getPosition();
    let y = Math.max(height, 0);
    if (!holding && y > 0) {
        fallSpeed += GRAVITY * dt;
        y = Math.max(y - fallSpeed * dt, 0);
    } else {
        fallSpeed = 0;
    }
    if (y !== height) {
        chair.setPosition(x, y, z);
    }

    // the shadow keeps to the floor under the chair, turned and scaled with it
    shadow.setPosition(x, 0, z);
    shadow.setRotation(chair.getRotation());
    shadow.setLocalScale(size, size, size);
    const opacity = math.clamp(1 - y / (FADE_HEIGHT * size), 0, 1);
    if (opacity !== shadowOpacity) {
        shadowOpacity = opacity;
        shadowMaterial.opacity = opacity;
        shadowMaterial.update();
    }
});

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

// On the desktop, drag to orbit around the chair. The script leaves the camera alone in XR.
camera.setPosition(1.1, 1.3, 0.4);
camera.addComponent('script');
camera.script.create(CameraControls, {
    properties: {
        focusPoint: new Vec3(0, 0.45, -1.5),
        enableFly: false,
        enablePan: false,
        pitchRange: new Vec2(-70, 5),
        zoomRange: new Vec2(1.2, 3.5)
    }
});

// The models of the controllers and hands come from the WebXR Input Profiles
rig.addComponent('script');
rig.script.create(XrControllers);

// ----- Holding the chair -----

// Squeeze both grips, or make fists with both hands, to take hold of the chair. While you hold it,
// it follows your hands: move them to carry it, even up off the floor, swing them around each other
// to turn it, and spread them apart or bring them together to scale it, from a fifth of its true
// size to five times, and it snaps to its true size as you pass it. It stays upright, and keeps
// its feet on the floor as it grows and shrinks. Let go, and it falls back to the floor.
rig.script.create(XrManipulation, {
    properties: {
        target: chair
    }
});

// While you hold the chair, its size shows above your hands, as a percentage of its true size
const readout = new Entity('Size');
readout.addComponent('screen', {
    referenceResolution: new Vec2(1000, 1000),
    screenSpace: false,
    scaleBlend: 1
});
// a unit of the screen is a millimetre
readout.setLocalScale(0.001, 0.001, 0.001);
const readoutText = new Entity('Text');
readoutText.addComponent('element', {
    type: ELEMENTTYPE_TEXT,
    anchor: new Vec4(0.5, 0.5, 0.5, 0.5),
    pivot: new Vec2(0.5, 0),
    fontAsset: assets.font,
    fontSize: 36,
    color: new Color(1, 1, 1),
    outlineColor: new Color(0.1, 0.1, 0.1),
    outlineThickness: 0.5,
    text: ''
});
readout.addChild(readoutText);
app.root.addChild(readout);
readout.enabled = false;

app.on('xr:manipulation:active', (/** @type {boolean} */ active) => {
    readout.enabled = active;
});

/**
 * Where a controller or a hand is, for the readout.
 *
 * @param {XrInputSource} source - The controller or hand.
 * @returns {Vec3 | null} Its position, or null when it has none.
 */
const handPosition = (source) => (source.grip ? source.getPosition() : (source.hand?.wrist?.getPosition() ?? null));

const between = new Vec3();
const away = new Vec3();
let shownSize = 0;
app.on('update', () => {
    if (!holding) return;

    // the readout floats 10 cm above the middle of the two hands holding the chair, facing you
    between.set(0, 0, 0);
    let hands = 0;
    for (const source of app.xr.input.inputSources) {
        const position = source.squeezing ? handPosition(source) : null;
        if (position) {
            between.add(position);
            hands++;
        }
    }
    if (hands < 2) return;
    between.mulScalar(1 / hands);
    between.y += 0.1;
    readout.setPosition(between);
    away.sub2(between, camera.getPosition()).add(between);
    readout.lookAt(away);

    const size = Math.round(chair.getLocalScale().x * 100);
    if (size !== shownSize) {
        shownSize = size;
        readoutText.element.text = `${size}%`;
    }
});

// ----- The menu -----

// The menu shows on your left hand: turn your left palm toward you, or press X on the left
// controller. Touch a button with a fingertip, or point at it and pinch, or pull the trigger. The
// menu shows the chair's size, and brings the chair back to its true size, or back where it started.
const menu = new Entity('Menu');
menu.addComponent('script');
const MENU_SIZE = 0;
const MENU_EXIT = 3;
const xrMenu = /** @type {XrMenu} */ (
    menu.script.create(XrMenu, {
        properties: {
            menuItems: [
                { label: 'SIZE: 100%' },
                { label: 'TRUE SIZE', eventName: 'menu:true-size' },
                // XrManipulation puts the chair back where it started on this event
                { label: 'RESET', eventName: 'xr:manipulation:reset' },
                { label: 'EXIT VR', eventName: 'menu:exit' }
            ],
            clickSound: assets.click,
            fontAsset: assets.font,
            buttonTexture: assets.buttonTexture
        }
    })
);
app.root.addChild(menu);

const showSize = () => {
    xrMenu.setItemLabel(MENU_SIZE, `SIZE: ${Math.round(chair.getLocalScale().x * 100)}%`);
};
app.on('xr:manipulation:active', (/** @type {boolean} */ active) => {
    if (!active) showSize();
});
app.on('xr:manipulation:reset', showSize);
app.on('menu:true-size', () => {
    // the chair grows or shrinks around its feet, where it stands
    chair.setLocalScale(1, 1, 1);
    showSize();
});
app.on('menu:exit', () => app.xr.end());

// ----- The session -----

const backdrop = camera.camera.clearColor.clone();
const transparent = new Color(0, 0, 0, 0);

if (app.xr.supported) {
    const buttons = /** @type {NodeListOf<HTMLButtonElement>} */ (document.querySelectorAll('.xr-enter'));
    const update = () => {
        let any = false;
        buttons.forEach((button) => {
            button.disabled = !app.xr.isAvailable(button.dataset.xr ?? '');
            any ||= !button.disabled;
        });
        message(
            any
                ? 'In VR or AR, squeeze both grips, or make fists with both hands, to move, turn and scale the chair.'
                : 'Immersive VR and AR are not available. Open this page in the browser of an XR headset.'
        );
    };

    // a browser can find out that VR or AR is available after the page loads, or later stop offering it
    app.xr.on('available', update);
    update();

    buttons.forEach((button) => {
        button.addEventListener('click', () => {
            const type = button.dataset.xr ?? '';
            if (!app.xr.isAvailable(type)) return;
            camera.camera.startXr(type, XRSPACE_LOCALFLOOR, {
                callback: (err) => {
                    if (err) message(`${button.textContent} failed: ${err.message}`);
                }
            });
        });
    });

    // In AR, your room takes the place of the Studio: it shows through wherever the clear color is
    // transparent, and the chair stands on your floor
    app.xr.on('start', () => {
        enterButtons.hidden = true;
        const ar = app.xr.type === XRTYPE_AR;
        studio.enabled = !ar;
        camera.camera.clearColor = ar ? transparent : backdrop;
        xrMenu.setItemLabel(MENU_EXIT, ar ? 'EXIT AR' : 'EXIT VR');
    });

    // the chair goes back where it started, for the view on the desktop
    app.xr.on('end', () => {
        enterButtons.hidden = false;
        studio.enabled = true;
        camera.camera.clearColor = backdrop;
        app.fire('xr:manipulation:reset');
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
