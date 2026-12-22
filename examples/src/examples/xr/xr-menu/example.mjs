import {
    AppBase,
    AppOptions,
    Asset,
    AssetListLoader,
    DEVICETYPE_NULL,
    Entity,
    FILLMODE_FILL_WINDOW,
    ImageSky,
    KEY_ESCAPE,
    Keyboard,
    Mouse,
    NullGraphicsDevice,
    RESOLUTION_AUTO,
    TEXTURETYPE_RGBP,
    TouchDevice,
    Vec2,
    Vec3,
    WASMMODULE_MESHOPT,
    WasmModule,
    XRSPACE_LOCALFLOOR,
    XRTYPE_VR,
    createGraphicsDevice,
    featureBackground,
    featureFontAssets,
    featureGltfAssets,
    featureRender,
    featureScripts,
    featureSound,
    featureTextureAssets,
    featureUi,
    featureXr
} from 'playcanvas';
import { CameraControls } from 'playcanvas/scripts/esm/camera-controls.mjs';
import { XrControllers } from 'playcanvas/scripts/esm/xr/xr-controllers.mjs';
import { XrMenu } from 'playcanvas/scripts/esm/xr/xr-menu.mjs';

import { data, deviceType } from 'examples/context';

import uiCss from './ui.css';
import uiHtml from './ui.html';

/** @import { StandardMaterial, Texture } from 'playcanvas' */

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

// The meshes of the Studio are meshopt compressed: the decoder loads with them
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

// the menu is made of user interface elements (featureUi), and clicks when pressed (featureSound)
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

// The Studio is lit three ways: by day, at dusk and at night. Its light is baked into the images
// of its four meshes, its floor, walls, furniture and windows. The day images come in the Studio's
// file; those for dusk and night were baked onto the same meshes, so they can take their place.
// Each lighting also has an environment, which lights what moves in the room: your controllers
// and hands.
const LIGHTINGS = ['day', 'dusk', 'night'];
const PARTS = ['floor', 'walls', 'furniture', 'lights'];

/** @type {Record<string, Asset<'texture'>>} */
const environments = {};
/** @type {Record<string, Record<string, Asset<'texture'>>>} */
const lightmaps = {};
for (const lighting of LIGHTINGS) {
    const name = lighting === 'day' ? 'xr-studio' : `xr-studio-${lighting}`;
    environments[lighting] = new Asset(
        `${lighting}-env`,
        'texture',
        { url: `./assets/cubemaps/${name}-env-atlas.png` },
        { type: TEXTURETYPE_RGBP, mipmaps: false }
    );
    if (lighting === 'day') continue;
    lightmaps[lighting] = {};
    for (const part of PARTS) {
        lightmaps[lighting][part] = new Asset(
            `${lighting}-${part}`,
            'texture',
            { url: `./assets/textures/xr-studio/${lighting}-${part}.webp` },
            { srgb: true }
        );
    }
}

const assets = {
    studio: new Asset('studio', 'gltf', { url: './assets/models/xr-studio.glb' }),
    font: new Asset('font', 'font', { url: './assets/fonts/roboto-regular.json' }),
    click: new Asset('click', 'audio', { url: './assets/sounds/click.mp3' }),
    buttonTexture: new Asset('button', 'texture', { url: './assets/ui/menu-button.png' }, { srgb: true })
};

await new Promise((resolve) => {
    new AssetListLoader(
        [
            ...Object.values(assets),
            ...Object.values(environments),
            ...Object.values(lightmaps).flatMap((parts) => Object.values(parts))
        ],
        app.assets
    ).load(resolve);
});

app.start();

// ----- The Studio -----

// Its four meshes, xr-studio-floor and so on, are unlit: each shows its image as it is, as the
// emissive map of its material. A lighting swaps the images of all four.
const studio = assets.studio.resource.instantiateRenderEntity();
app.root.addChild(studio);

/** @type {{ material: StandardMaterial, images: Record<string, Texture> }[]} */
const surfaces = [];
for (const render of studio.findComponents('render')) {
    const part = render.entity.name.replace('xr-studio-', '');
    for (const meshInstance of render.meshInstances) {
        const material = /** @type {StandardMaterial} */ (meshInstance.material);
        surfaces.push({
            material,
            images: {
                day: material.emissiveMap,
                dusk: lightmaps.dusk[part].resource,
                night: lightmaps.night[part].resource
            }
        });
    }
}

const sky = new ImageSky();
app.scene.environment.sky = sky;
app.scene.background.sky = sky;

/**
 * Shows the Studio in a lighting.
 *
 * @param {string} lighting - 'day', 'dusk' or 'night'.
 */
const show = (lighting) => {
    for (const { material, images } of surfaces) {
        material.emissiveMap = images[lighting];
        material.update();
    }
    sky.envLighting = environments[lighting].resource;
};

// The Studio fades up from black as the example starts. A change of lighting dims it for a moment,
// then brings the new lighting up: down in a tenth of a second, then the images swap, and up in
// three tenths.
const DIM_TIME = 0.1;
const RAISE_TIME = 0.3;
let showing = '';
let level = 0;

// Brightness scales the light of the room, and of what you hold in it. Both are uniforms of the
// shaders, so changing them costs nothing.
const brighten = () => {
    const intensity = (level * data.get('data.brightness')) / 100;
    for (const { material } of surfaces) {
        material.emissiveIntensity = intensity;
        material.update();
    }
    app.scene.environment.intensity = intensity;
    app.scene.background.intensity = intensity;
};

app.on('update', (/** @type {number} */ dt) => {
    const lighting = data.get('data.lighting');
    if (lighting !== showing) {
        level = Math.max(0, level - dt / DIM_TIME);
        if (level === 0) {
            show(lighting);
            showing = lighting;
        }
        brighten();
    } else if (level < 1) {
        level = Math.min(1, level + dt / RAISE_TIME);
        brighten();
    }
});

// ----- You -----

// In VR, the camera follows your head, relative to its parent, the rig. With the local-floor
// reference space, the origin is the floor under where you stood when the session started, so you
// stand in the middle of the Studio facing the window wall, with the table in front of you.
const rig = new Entity('Rig');
app.root.addChild(rig);

const camera = new Entity('Camera');
camera.addComponent('camera', {
    // a wide view of the room on the desktop: in VR, the headset sets its own
    fov: 60,
    nearClip: 0.05,
    farClip: 30
});
rig.addChild(camera);

// On the desktop, drag to orbit around the table, within the walls. You start by the window wall,
// looking across the room at the shelves, the print and the floor lamp, where the low sun lands at
// dusk. The script leaves the camera alone in VR.
camera.setPosition(1.3, 1.65, -3.9);
camera.addComponent('script');
camera.script.create(CameraControls, {
    properties: {
        focusPoint: new Vec3(0, 0.95, -1.1),
        enableFly: false,
        enablePan: false,
        pitchRange: new Vec2(-70, 5),
        zoomRange: new Vec2(1.5, 3.5)
    }
});

// The models of the controllers and hands come from the WebXR Input Profiles
rig.addComponent('script');
rig.script.create(XrControllers);

// ----- The menu -----

// In VR, the menu shows on your left hand: turn your left palm toward you, or press X on the left
// controller. Touch a button with a fingertip, or point at it and pinch, or pull the trigger.
// PIN TO VIEW keeps the menu in front of you, where either hand can reach it, until you unpin it.
const menu = new Entity('Menu');
menu.addComponent('script');
const MENU_LIGHTING = 0;
const MENU_BRIGHTNESS = 4;
const MENU_PIN = 5;
const xrMenu = /** @type {XrMenu} */ (
    menu.script.create(XrMenu, {
        properties: {
            menuItems: [
                { label: 'LIGHTING' },
                { label: 'DAY', eventName: 'menu:day' },
                { label: 'DUSK', eventName: 'menu:dusk' },
                { label: 'NIGHT', eventName: 'menu:night' },
                { type: 'number', label: 'BRIGHTNESS', value: '', decEvent: 'menu:dimmer', incEvent: 'menu:brighter' },
                { label: 'PIN TO VIEW', eventName: 'menu:pin' },
                { label: 'EXIT VR', eventName: 'menu:exit' }
            ],
            // wide enough for BRIGHTNESS: 150% at full size, beside its - and + buttons
            buttonWidth: 0.12,
            clickSound: assets.click,
            fontAsset: assets.font,
            buttonTexture: assets.buttonTexture
        }
    })
);
app.root.addChild(menu);

// ----- Settings -----

// The lighting and its brightness, changed in VR on the menu, and on the desktop in the controls
// panel. Brightness goes from 50% to 150%, in steps of 10%.
const MIN_BRIGHTNESS = 50;
const MAX_BRIGHTNESS = 150;
const BRIGHTNESS_STEP = 10;

// The settings show on the menu, and take effect in the Studio
const apply = () => {
    const lighting = data.get('data.lighting');
    xrMenu.setItemLabel(MENU_LIGHTING, `LIGHTING: ${lighting.toUpperCase()}`);
    xrMenu.setItemValue(MENU_BRIGHTNESS, `${data.get('data.brightness')}%`);
    brighten();
};
data.on('*:set', apply);
data.set('data', {
    lighting: 'dusk',
    brightness: 100
});

/**
 * Steps the brightness to the next one dimmer or brighter.
 *
 * @param {number} step - -1 for dimmer, 1 for brighter.
 */
const stepBrightness = (step) => {
    const brightness = Math.round(data.get('data.brightness') / BRIGHTNESS_STEP + step) * BRIGHTNESS_STEP;
    data.set('data.brightness', Math.min(Math.max(brightness, MIN_BRIGHTNESS), MAX_BRIGHTNESS));
};

app.on('menu:day', () => data.set('data.lighting', 'day'));
app.on('menu:dusk', () => data.set('data.lighting', 'dusk'));
app.on('menu:night', () => data.set('data.lighting', 'night'));
app.on('menu:dimmer', () => stepBrightness(-1));
app.on('menu:brighter', () => stepBrightness(1));
app.on('menu:pin', () => {
    xrMenu.alwaysVisible = !xrMenu.alwaysVisible;
    xrMenu.setItemLabel(MENU_PIN, xrMenu.alwaysVisible ? 'UNPIN' : 'PIN TO VIEW');
});
app.on('menu:exit', () => app.xr.end());

// ----- The session -----

if (app.xr.supported) {
    const available = () => app.xr.isAvailable(XRTYPE_VR);
    const update = () => {
        button.disabled = !available();
        message(
            available()
                ? 'In VR, turn your left palm toward you, or press X on the left controller, for the menu.'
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
