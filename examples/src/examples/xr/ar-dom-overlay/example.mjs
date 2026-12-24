import {
    AppBase,
    AppOptions,
    Asset,
    AssetListLoader,
    Color,
    DEVICETYPE_NULL,
    Entity,
    FILLMODE_FILL_WINDOW,
    ImageSky,
    KEY_ESCAPE,
    Keyboard,
    LAYERID_SKYBOX,
    Mesh,
    MeshInstance,
    Mouse,
    NullGraphicsDevice,
    Quat,
    RESOLUTION_AUTO,
    StandardMaterial,
    TEXTURETYPE_RGBP,
    TONEMAP_NEUTRAL,
    TorusGeometry,
    TouchDevice,
    Vec2,
    Vec3,
    WASMMODULE_MESHOPT,
    WasmModule,
    XRSPACE_LOCALFLOOR,
    XRSPACE_VIEWER,
    XRTARGETRAY_SCREEN,
    XRTRACKABLE_PLANE,
    XRTYPE_AR,
    createGraphicsDevice,
    featureBackground,
    featureGltfAssets,
    featureRender,
    featureScripts,
    featureTextureAssets,
    featureXr,
    math
} from 'playcanvas';
import { CameraControls } from 'playcanvas/scripts/esm/camera-controls.mjs';

import { deviceType } from 'examples/context';

import uiCss from './ui.css';
import uiHtml from './ui.html';

/** @import { XrInputSource } from 'playcanvas' */

const canvas = /** @type {HTMLCanvasElement} */ (document.getElementById('application-canvas'));
window.focus();

// The page's HTML: a line of status, and a panel to choose the chair's fabric, with the Enter AR
// button. In AR, a phone shows it over the camera image.
const ui = document.createElement('div');
ui.innerHTML = uiHtml;
document.body.appendChild(ui);
const css = document.createElement('style');
css.innerHTML = uiCss;
document.head.appendChild(css);

const panel = /** @type {HTMLElement} */ (ui.querySelector('.fabric-panel'));
const swatches = /** @type {HTMLElement} */ (ui.querySelector('.fabric-swatches'));
const fabricName = /** @type {HTMLElement} */ (ui.querySelector('.fabric-name'));
const button = /** @type {HTMLButtonElement} */ (ui.querySelector('.xr-enter'));
const messageLine = /** @type {HTMLElement} */ (ui.querySelector('.xr-message'));

/**
 * @param {string} msg - The message, or an empty string to hide the line.
 */
const message = (msg) => {
    if (messageLine.textContent !== msg) messageLine.textContent = msg;
};

// The meshes of the chair are meshopt compressed: the decoder loads with them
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

createOptions.features = [
    featureTextureAssets,
    featureGltfAssets,
    featureXr,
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
    chair: new Asset('chair', 'gltf', { url: './assets/models/lounge-chair.glb' }),
    envAtlas: new Asset(
        'env-atlas',
        'texture',
        { url: './assets/cubemaps/xr-studio-env-atlas.png' },
        { type: TEXTURETYPE_RGBP, mipmaps: false }
    )
};

await new Promise((resolve) => {
    new AssetListLoader(Object.values(assets), app.assets).load(resolve);
});

app.start();

// ----- The chair -----

// The daylight of the Studio lights the chair from all around, turned so that its window wall is
// behind your left shoulder, lighting the front of the chair
const sky = new ImageSky({ envLighting: assets.envAtlas.resource });
app.scene.environment.sky = sky;
app.scene.environment.rotation.setFromEulerAngles(0, 150, 0);
app.scene.background.sky = sky;
app.scene.background.rotation.setFromEulerAngles(0, 150, 0);

// On the desktop and on a headset, the chair stands on the floor 1.5 m in front of where you start,
// facing you. A soft contact shadow comes with it: a transparent square that darkens whatever floor
// is under it, the real one in AR included.
const chair = assets.chair.resource.instantiateRenderEntity();
app.root.addChild(chair);

const standInFront = () => {
    chair.setPosition(0, 0, -1.5);
    chair.setEulerAngles(0, 0, 0);
    chair.enabled = true;
};
standInFront();

// ----- The fabric -----

// The chair's wool is one material. Its color texture holds only the shading of the loops of the
// yarn, and its diffuse color, the base color of the glTF material, is the color of the yarn. So a
// fabric is a diffuse color, with the color of its sheen: the soft shine at the edges of the fibers.
// The daylight of the Studio is warm, so the charcoal is a little blue, to look grey in it.
const FABRICS = [
    { name: 'Olive', color: '#717b5a', sheen: '#cdd3bd' },
    { name: 'Oat', color: '#dcd6cb', sheen: '#f6f4ef' },
    { name: 'Rust', color: '#a4553a', sheen: '#e8c3ae' },
    { name: 'Ink', color: '#2f3c57', sheen: '#a9b4c9' },
    { name: 'Charcoal', color: '#5a6067', sheen: '#bcc2c9' }
];

const wool = assets.chair.resource.materials
    .map((/** @type {Asset} */ asset) => /** @type {StandardMaterial} */ (asset.resource))
    .find((/** @type {StandardMaterial} */ material) => material.name === 'Wool');

/**
 * Dresses the chair in a fabric, and shows it chosen on the panel.
 *
 * @param {{ name: string, color: string, sheen: string }} fabric - The fabric.
 */
const choose = (fabric) => {
    wool.diffuse.fromString(fabric.color);
    wool.sheen.fromString(fabric.sheen);
    wool.update();
    fabricName.textContent = fabric.name;
    for (const swatch of swatches.children) {
        swatch.setAttribute('aria-pressed', String(swatch.getAttribute('aria-label') === fabric.name));
    }
};

for (const fabric of FABRICS) {
    const swatch = document.createElement('button');
    swatch.className = 'fabric-swatch';
    swatch.style.backgroundColor = fabric.color;
    swatch.setAttribute('aria-label', fabric.name);
    swatch.addEventListener('click', () => choose(fabric));
    swatches.appendChild(swatch);
}
choose(FABRICS[0]);

// In AR, a tap on the page's HTML is also a select of the session, which would move the chair.
// The panel cancels the select of a tap on it, so the tap only chooses a fabric, or leaves AR.
panel.addEventListener('beforexrselect', (evt) => evt.preventDefault());

// ----- The camera -----

// On the desktop, the chair stands in front of a plain backdrop. In AR, the real world shows
// through wherever the clear color is transparent.
const backdrop = new Color(0.9, 0.89, 0.87);
const transparent = new Color(0, 0, 0, 0);

// In AR, the camera follows your head, relative to its parent: the root here. With the local-floor
// reference space, the origin is the floor under where you stood when the session started.
const camera = new Entity('Camera');
camera.addComponent('camera', {
    clearColor: backdrop,
    nearClip: 0.05,
    farClip: 30,
    toneMapping: TONEMAP_NEUTRAL
});

// the environment lights the chair, but neither view shows it as a sky
camera.camera.layers = camera.camera.layers.filter((id) => id !== LAYERID_SKYBOX);
app.root.addChild(camera);

// the field of view spans the view's shorter side, so a phone held upright sees the whole chair
const fitView = () => {
    camera.camera.horizontalFov = device.width < device.height;
};
fitView();
device.on('resizecanvas', fitView);
app.on('destroy', () => {
    device.off('resizecanvas', fitView);
});

// On the desktop, drag to orbit around the chair. The script leaves the camera alone in AR. It
// looks at a point under the middle of the chair, so the chair stands above the panel.
camera.setPosition(1.1, 1.05, 0.1);
camera.addComponent('script');
camera.script.create(CameraControls, {
    properties: {
        focusPoint: new Vec3(0, 0.18, -1.5),
        enableFly: false,
        enablePan: false,
        pitchRange: new Vec2(-70, -3),
        zoomRange: new Vec2(1.2, 4)
    }
});

// ----- Placing the chair on a phone -----

// A phone doesn't know where the floor is (Chrome on Android puts it 1.2 m below where the phone
// was when AR started), so there the chair waits for you to place it. The middle of the screen
// aims: a hit test finds the floor as you move the phone, and a ring as wide as the chair lies on
// it. A tap anywhere but on the panel puts the chair on the ring, facing you.

// a surface within 30 degrees of level that faces up takes the chair
const LEVEL = Math.cos(30 * math.DEG_TO_RAD);

// the hit test reports only when it finds a surface, so the ring hides when it hasn't for a moment
const LOST_TIME = 0.15;

const ringMaterial = new StandardMaterial();
ringMaterial.useLighting = false;
ringMaterial.useEnvironment = false;
ringMaterial.diffuse = Color.BLACK;
ringMaterial.emissive = new Color(0.95, 0.95, 0.92);
ringMaterial.update();

const ring = new Entity('Ring');
const ringGeometry = new TorusGeometry({ ringRadius: 0.42, tubeRadius: 0.006, segments: 96, sides: 8 });
ring.addComponent('render', {
    meshInstances: [new MeshInstance(Mesh.fromGeometry(device, ringGeometry), ringMaterial)]
});
ring.enabled = false;
app.root.addChild(ring);

// where the middle of the screen aims, and the time since the hit test last found a surface there
const aim = {
    position: new Vec3(),
    rotation: new Quat(),
    normal: new Vec3(),
    sinceFound: Infinity
};
let phone = false;
let placed = false;

const startAim = () => {
    app.xr.hitTest.start({
        spaceType: XRSPACE_VIEWER,
        entityTypes: [XRTRACKABLE_PLANE],
        callback: (err, hitTestSource) => {
            hitTestSource?.on('result', (position, rotation) => {
                aim.position.copy(position);
                aim.rotation.copy(rotation);
                rotation.transformVector(Vec3.UP, aim.normal);
                aim.sinceFound = 0;
            });
        }
    });
};

const onLevelSurface = () => aim.sinceFound < LOST_TIME && aim.normal.y > LEVEL;

const target = new Vec3();

app.xr.input.on('select', (/** @type {XrInputSource} */ inputSource) => {
    if (!phone || inputSource.targetRayMode !== XRTARGETRAY_SCREEN || !onLevelSurface()) return;

    // the chair's front is its +Z axis, so it looks away from you to face you
    const head = camera.getPosition();
    target.set(2 * aim.position.x - head.x, aim.position.y, 2 * aim.position.z - head.z);
    chair.setPosition(aim.position);
    if (target.distance(aim.position) > 0.01) {
        chair.lookAt(target, Vec3.UP);
    }
    chair.enabled = true;
    placed = true;
    message('');
});

app.on('update', (/** @type {number} */ dt) => {
    if (!phone) return;

    aim.sinceFound += dt;
    const found = onLevelSurface();
    ring.enabled = found;
    if (found) {
        ring.setPosition(aim.position);
        ring.setRotation(aim.rotation);
    }

    if (!placed) {
        message(found ? 'Tap to put the chair on the ring' : 'Move your phone slowly to find the floor');
    }
});

// ----- The session -----

// The page's HTML is the DOM overlay of AR sessions: a phone shows it over the camera image, and
// gives it the taps on it. It has to be set before AR starts.
app.xr.domOverlay.root = ui;

// whether the last session showed the page: a headset shows none
let overlaid = true;

if (app.xr.supported) {
    const available = () => app.xr.isAvailable(XRTYPE_AR);
    const update = () => {
        button.disabled = !available();
        if (!available()) {
            message('Immersive AR is not available. Open this page in the browser of an AR phone or headset.');
        } else if (!app.xr.domOverlay.supported || !overlaid) {
            message("This browser doesn't show the page in AR, so the panel stays here. Chrome on Android does.");
        } else {
            message('');
        }
    };

    // a browser can find out that AR is available after the page loads, or later stop offering it
    app.xr.on(`available:${XRTYPE_AR}`, update);
    update();

    // the button enters AR, and in AR, on a phone, it leaves
    button.addEventListener('click', () => {
        if (app.xr.active) {
            app.xr.end();
            return;
        }
        if (!available()) return;
        camera.camera.startXr(XRTYPE_AR, XRSPACE_LOCALFLOOR, {
            callback: (err) => {
                if (err) message(`Immersive AR failed to start: ${err.message}`);
            }
        });
    });

    app.xr.on('start', () => {
        button.textContent = 'Exit AR';
        camera.camera.clearColor = transparent;
        overlaid = app.xr.domOverlay.available;

        // a phone's screen shows the room, and a headset shows it all around you
        phone = app.xr.session?.interactionMode === 'screen-space';
        if (phone) {
            chair.enabled = false;
            placed = false;
            aim.sinceFound = Infinity;
            if (app.xr.hitTest.available) startAim();
            else app.xr.hitTest.once('available', startAim);
        }
    });

    app.xr.on('end', () => {
        button.textContent = 'Enter AR';
        camera.camera.clearColor = backdrop;
        app.xr.hitTest.off('available', startAim);
        phone = false;
        ring.enabled = false;
        standInFront();
        update();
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
