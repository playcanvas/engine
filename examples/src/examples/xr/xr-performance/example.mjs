import {
    AppBase,
    AppOptions,
    Asset,
    AssetListLoader,
    BoundingBox,
    Color,
    DEVICETYPE_NULL,
    ELEMENTTYPE_IMAGE,
    ELEMENTTYPE_TEXT,
    Entity,
    FILLMODE_FILL_WINDOW,
    ImageSky,
    KEY_ESCAPE,
    Keyboard,
    LIGHTFALLOFF_INVERSESQUARED,
    Mesh,
    MeshInstance,
    Mouse,
    NullGraphicsDevice,
    PRIMITIVE_TRIANGLES,
    RESOLUTION_AUTO,
    SHADOW_PCF3_32F,
    SHADOW_PCF5_32F,
    StandardMaterial,
    TEXTURETYPE_RGBP,
    TONEMAP_NEUTRAL,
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
    featureGpuProfiler,
    featureLights,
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

/** @import { Material, Texture } from 'playcanvas' */

const canvas = /** @type {HTMLCanvasElement} */ (document.getElementById('application-canvas'));
window.focus();

// The Enter VR button, the MSAA switch and a line of status
const ui = document.createElement('div');
ui.innerHTML = uiHtml;
document.body.appendChild(ui);
const css = document.createElement('style');
css.innerHTML = uiCss;
document.head.appendChild(css);

const actions = /** @type {HTMLElement} */ (document.querySelector('.xr-actions'));
const button = /** @type {HTMLButtonElement} */ (document.querySelector('.xr-enter'));
const msaaButton = /** @type {HTMLButtonElement} */ (document.querySelector('.xr-msaa'));

/**
 * @param {string} msg - The message.
 */
const message = (msg) => {
    /** @type {HTMLElement} */ (document.querySelector('.xr-message')).textContent = msg;
};

// MSAA is fixed when the graphics device is created, so it is chosen on the page, before entering
// VR. The switch loads the page again, with msaa=1 in its address for MSAA on.
const params = new URLSearchParams(location.search);
const msaa = params.get('msaa') === '1';
msaaButton.textContent = `MSAA: ${msaa ? 'ON' : 'OFF'}`;
msaaButton.setAttribute('aria-pressed', String(msaa));
msaaButton.addEventListener('click', () => {
    if (msaa) {
        params.delete('msaa');
    } else {
        params.set('msaa', '1');
    }
    location.search = params.toString();
});

// The meshes of the Studio are meshopt compressed: the decoder loads with them
WasmModule.setConfig(WASMMODULE_MESHOPT, { url: './assets/wasm/meshopt/meshopt_decoder.mjs' });

const device =
    deviceType === DEVICETYPE_NULL
        ? new NullGraphicsDevice(canvas)
        : await createGraphicsDevice(canvas, { deviceTypes: [deviceType], antialias: msaa });

// In VR, the resolution of each eye's view is the framebuffer scale factor, times the graphics
// device's max pixel ratio over the browser's pixel ratio. With the two ratios the same, it is the
// framebuffer scale factor alone.
device.maxPixelRatio = window.devicePixelRatio;

const createOptions = new AppOptions();
createOptions.graphicsDevice = device;
createOptions.mouse = new Mouse(canvas);
createOptions.touch = new TouchDevice(canvas);
createOptions.keyboard = new Keyboard(window);

// the graph and the settings menu are user interface elements (featureUi), the menu clicks when
// pressed (featureSound), and featureGpuProfiler measures the time of the GPU
createOptions.features = [
    featureTextureAssets,
    featureFontAssets,
    featureGltfAssets,
    featureLights,
    featureXr,
    featureUi,
    featureSound,
    featureScripts,
    featureRender,
    featureGpuProfiler,
    featureBackground
];

const app = new AppBase(canvas);
app.init(createOptions);

// The GPU's time is measured where the graphics device can: on WebGPU with timestamp queries, and
// on WebGL with a timer query extension, which not every browser has. featureGpuProfiler creates
// the profiler when the application starts, and the null device has none
if (device.gpuProfiler) {
    device.gpuProfiler.enabled = true;
}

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

/**
 * @param {string} part - A part of the Studio: floor, walls or furniture.
 * @returns {Asset<'texture'>} The image of the light of its lamps at night, baked into it.
 */
const nightImage = (part) => {
    return new Asset(
        `night-${part}`,
        'texture',
        { url: `./assets/textures/xr-studio/night-${part}.webp` },
        { srgb: true }
    );
};

const assets = {
    studio: new Asset('studio', 'gltf', { url: './assets/models/xr-studio-lit.glb' }),
    floor: nightImage('floor'),
    walls: nightImage('walls'),
    furniture: nightImage('furniture'),
    envAtlas: new Asset(
        'env-atlas',
        'texture',
        { url: './assets/cubemaps/xr-studio-night-env-atlas.png' },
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

// The Studio at night, lit in one of two ways. Baked, the light of its lamps is in images, which
// its floor, walls and furniture show as they are, as in the other examples set in the Studio: the
// cheapest light there is, for a room whose light doesn't change. Lit, the same meshes have
// materials that take light, with their colors, and the shade in their corners, in images of their
// own. The light comes from the lamps, as lights of the engine, and from an environment captured in
// the room, as the light that bounces around it.
const studio = assets.studio.resource.instantiateRenderEntity();
app.root.addChild(studio);
const sky = new ImageSky({ envLighting: assets.envAtlas.resource });
app.scene.environment.sky = sky;
app.scene.background.sky = sky;

/** @type {Record<string, Texture>} */
const nightImages = {
    floor: assets.floor.resource,
    walls: assets.walls.resource,
    furniture: assets.furniture.resource
};

/** @type {{ meshInstance: MeshInstance, lit: Material, baked: Material }[]} */
const surfaces = [];
for (const render of studio.findComponents('render')) {
    const image = nightImages[render.entity.name.replace('xr-studio-', '')];
    if (!image) {
        // xr-studio-lights, the glass and the lenses and shade of the lamps, glows the same either
        // way: its image as it is, without tone mapping
        for (const meshInstance of render.meshInstances) {
            const material = /** @type {StandardMaterial} */ (meshInstance.material);
            material.useTonemap = false;
            material.update();
        }
        continue;
    }

    const baked = new StandardMaterial();
    baked.useLighting = false;
    baked.useEnvironment = false;
    baked.useTonemap = false;
    baked.diffuse.set(0, 0, 0);
    baked.emissive.set(1, 1, 1);
    baked.emissiveMap = image;
    baked.update();
    for (const meshInstance of render.meshInstances) {
        surfaces.push({ meshInstance, lit: meshInstance.material, baked });
    }
}

// ----- The lamps -----

// The lamps of the Studio, as lights of the engine, where utils/blender/xr-studio.py puts them:
// Blender's x, y and z are the engine's x, -z and y. The downlights are warm white spots, just
// under the ceiling, and the bulb of the floor lamp is an omni light. Their intensities were chosen
// by eye, to come close to the light that is baked.
const WARM = new Color(1, 0.81, 0.62);
const CEILING = 3.565;

/** @type {Entity[]} */
const lamps = [];
/** @type {Entity[]} */
const spots = [];

/**
 * Adds a downlight: a spot on the ceiling, shining toward a point.
 *
 * @param {number} x - The x of the downlight.
 * @param {number} z - The z of the downlight.
 * @param {number[]} target - The point it shines toward.
 * @param {number} intensity - The intensity of its light.
 * @param {number} cone - The angle of its cone, in degrees.
 * @param {number} blend - The part of its cone its light fades over, from 0 to 1.
 * @returns {Entity} The downlight.
 */
const downlight = (x, z, target, intensity, cone, blend) => {
    const entity = new Entity('Downlight');
    entity.addComponent('light', {
        type: 'spot',
        color: WARM,
        intensity,
        range: 8,
        falloffMode: LIGHTFALLOFF_INVERSESQUARED,
        outerConeAngle: cone / 2,
        innerConeAngle: (cone / 2) * (1 - blend)
    });
    entity.setPosition(x, CEILING, z);
    // a spot shines along its entity's -Z, which this aims at the target
    entity.lookAt(target[0], target[1], target[2]);
    app.root.addChild(entity);
    lamps.push(entity);
    spots.push(entity);
    return entity;
};

// four crossed over the table, so its top is lit evenly
const tableSpots = [
    [-2.4, 0.7],
    [2.4, 0.7],
    [-2.4, -2.9],
    [2.4, -2.9]
].map(([x, z]) => downlight(x, z, [0.45 * Math.sign(x), 1.05, -1.1], 1.9, 26, 0.6));

// four grazing the slat wall, one on the print, and two washing the window wall
for (const z of [2.25, 0.75, -0.75, -2.25]) {
    downlight(-4.72, z, [-5, 0, z], 0.9, 50, 0.8);
}
downlight(0, 3.3, [0, 1.8, 5], 0.75, 28, 0.6);
for (const x of [-3, 3]) {
    downlight(x, -4, [x, 0, -4.2], 0.9, 60, 0.8);
}

// the bulb of the floor lamp, in its shade
const bulb = new Entity('Bulb');
bulb.addComponent('light', {
    type: 'omni',
    color: WARM,
    intensity: 0.6,
    range: 4,
    falloffMode: LIGHTFALLOFF_INVERSESQUARED
});
bulb.setPosition(1.85, 1.43, 4.6);
app.root.addChild(bulb);
lamps.push(bulb);

// ----- Lighting -----

// How the Studio is lit, from the cheapest to the most expensive: raise it to drive the GPU past
// its budget, then bring the frames back under it with the other settings
const LIGHTINGS = [
    { name: 'BAKED', description: 'LIGHT BAKED INTO IMAGES' },
    { name: 'LIT', description: '12 LIGHTS' },
    { name: 'SHADOWS', description: '12 LIGHTS, 4 CASTING SHADOWS' },
    { name: 'ALL SHADOWS', description: '12 LIGHTS, 11 CASTING SHADOWS' },
    { name: 'SOFT SHADOWS', description: '12 LIGHTS, 11 CASTING SOFT SHADOWS' }
];

// the shadows of all the lights share one texture, an atlas, split between them
app.scene.lighting.shadowsEnabled = true;

let lighting = -1;

/**
 * Lights the Studio.
 *
 * @param {number} level - The index of a lighting in LIGHTINGS.
 */
const setLighting = (level) => {
    if (level === lighting) return;
    lighting = level;

    const lit = level >= 1;
    for (const { meshInstance, lit: litMaterial, baked } of surfaces) {
        meshInstance.material = lit ? litMaterial : baked;
    }
    for (const lamp of lamps) {
        lamp.enabled = lit;
    }

    // The environment was captured in the room with the lamps on, their light baked in, so it lights
    // the room as brightly as the lamps do. With the lamps lighting it as well, it is turned down to
    // what bounces from them. Baked, it lights what you hold, such as your controllers.
    const envIntensity = lit ? 0.35 : 1;
    app.scene.environment.intensity = envIntensity;
    app.scene.background.intensity = envIntensity;
    for (const spot of spots) {
        spot.light.castShadows = level >= 3 || (level >= 2 && tableSpots.includes(spot));
    }

    // soft shadows have an atlas of four times the size, so twice the detail, and are filtered over
    // 5 by 5 samples of it rather than 3 by 3
    app.scene.lighting.shadowAtlasResolution = level >= 4 ? 4096 : 2048;
    app.scene.lighting.shadowType = level >= 4 ? SHADOW_PCF5_32F : SHADOW_PCF3_32F;
};

// ----- You -----

// The camera rig is the parent of the camera: in VR, the camera follows your head, relative to it
const rig = new Entity('Rig');
app.root.addChild(rig);

const camera = new Entity('Camera');
camera.addComponent('camera', {
    nearClip: 0.05,
    farClip: 30,
    // lit, the Studio is brighter than 1 under its lamps, so the colors are tone mapped
    toneMapping: TONEMAP_NEUTRAL
});
rig.addChild(camera);

// On the desktop, drag to orbit around the graph, from inside the room. The script leaves the
// camera alone in VR.
camera.setPosition(1.2, 1.75, -2.25);
camera.addComponent('script');
camera.script.create(CameraControls, {
    properties: {
        focusPoint: new Vec3(5.1, 1.75, 0),
        enableFly: false,
        enablePan: false,
        pitchRange: new Vec2(-30, 10),
        yawRange: new Vec2(-150, -30),
        zoomRange: new Vec2(2, 8)
    }
});

// The models of the controllers and hands come from the WebXR Input Profiles
rig.addComponent('script');
rig.script.create(XrControllers);

// Each session starts 3 m from the graph, on the wall to the right, facing it: the rig moves toward
// it and turns a quarter turn to the right
app.xr.on('start', () => {
    rig.setPosition(2, 0, 0);
    rig.setEulerAngles(0, -90, 0);
});
app.xr.on('end', () => {
    rig.setPosition(0, 0, 0);
    rig.setEulerAngles(0, 0, 0);
});

// ----- The graph -----

const DARK = new Color(0.1, 0.11, 0.14);
const LIGHT = new Color(0.95, 0.96, 0.98);
const MUTED = new Color(0.6, 0.64, 0.72);
const RULE = new Color(0.22, 0.24, 0.29);

// The graph is a screen in world space, in the niche of the right wall, facing into the room. It is
// 1600 by 900 units, at 1.875 mm a unit, so 3 m by 1.69 m.
const PANEL_WIDTH = 1600;
const PANEL_HEIGHT = 900;
const UNIT = 3 / PANEL_WIDTH;
const panel = new Entity('Graph');
panel.addComponent('screen', {
    screenSpace: false,
    resolution: [PANEL_WIDTH, PANEL_HEIGHT]
});
panel.setLocalScale(UNIT, UNIT, UNIT);
panel.setPosition(5.1, 1.8, 0);
panel.setEulerAngles(0, -90, 0);
app.root.addChild(panel);

/**
 * Creates an element on the graph, at a point in units from its lower left corner, by the element's
 * lower left corner, unless its pivot says otherwise.
 *
 * @param {string} name - The entity name.
 * @param {number} x - The x of the point.
 * @param {number} y - The y of the point.
 * @param {object} properties - Properties of the element component.
 * @returns {Entity} The entity.
 */
const createElement = (name, x, y, properties) => {
    const entity = new Entity(name);
    entity.addComponent('element', {
        anchor: [0, 0, 0, 0],
        pivot: [0, 0],
        fontAsset: assets.font.id,
        color: LIGHT,
        ...properties
    });
    entity.setLocalPosition(x, y, 0);
    panel.addChild(entity);
    return entity;
};

/**
 * Creates a line of text on the graph.
 *
 * @param {string} name - The entity name.
 * @param {number} x - The x of its lower left corner, or of the point its pivot says.
 * @param {number} y - The y of its lower left corner, or of the point its pivot says.
 * @param {number} fontSize - The size of its font.
 * @param {Color} color - Its color.
 * @param {string} [text] - The text.
 * @param {number[]} [pivot] - The point of the text at x and y.
 * @returns {Entity} The entity.
 */
const createText = (name, x, y, fontSize, color, text = '', pivot = [0, 0]) => {
    return createElement(name, x, y, {
        type: ELEMENTTYPE_TEXT,
        text,
        fontSize,
        color,
        pivot,
        autoWidth: true,
        autoHeight: true
    });
};

const MARGIN = 70;
createElement('Backing', 0, 0, {
    type: ELEMENTTYPE_IMAGE,
    width: PANEL_WIDTH,
    height: PANEL_HEIGHT,
    color: DARK
});
createText('Title', MARGIN, 790, 60, LIGHT, 'FRAME TIME');
createText(
    'Device',
    PANEL_WIDTH - MARGIN,
    796,
    40,
    MUTED,
    `${device.isWebGPU ? 'WEBGPU' : 'WEBGL 2'}  ·  MSAA ${msaa ? 'ON' : 'OFF'}`,
    [1, 0]
);

// The area of the bars, and their scale: from 0 at the bottom to 33.3 ms, two refreshes at 60 Hz,
// at the top
const GRAPH_X = 170;
const GRAPH_Y = 300;
const GRAPH_WIDTH = PANEL_WIDTH - MARGIN - GRAPH_X;
const GRAPH_HEIGHT = 440;
const GRAPH_MS = 100 / 3;

// rules every 10 ms
for (const ms of [0, 10, 20, 30]) {
    const y = GRAPH_Y + (ms / GRAPH_MS) * GRAPH_HEIGHT;
    createElement('Rule', GRAPH_X, y - 2, {
        type: ELEMENTTYPE_IMAGE,
        width: GRAPH_WIDTH,
        height: 4,
        color: RULE
    });
    createText('Rule label', GRAPH_X - 20, y, 28, MUTED, `${ms} MS`, [1, 0.5]);
}

// The bars, side by side, one for each of the latest frames, the newest on the right, each as tall
// as the time since the frame before. They are one mesh, drawn in one go and updated each frame, a
// unit in front of the graph.
const FRAMES = 180;
const BAR_WIDTH = GRAPH_WIDTH / FRAMES;
const positions = new Float32Array(FRAMES * 4 * 3);
const colors = new Uint8Array(FRAMES * 4 * 4);
const indices = new Uint16Array(FRAMES * 6);
for (let i = 0; i < FRAMES; i++) {
    const left = GRAPH_X + i * BAR_WIDTH;
    const right = left + BAR_WIDTH;
    // lower left, lower right, upper right and upper left: the upper ones rise each frame
    positions.set([left, GRAPH_Y, 1, right, GRAPH_Y, 1, right, GRAPH_Y, 1, left, GRAPH_Y, 1], i * 12);
    indices.set(
        [0, 1, 2, 0, 2, 3].map((corner) => i * 4 + corner),
        i * 6
    );
}
const barMesh = new Mesh(device);
barMesh.clear(true, false);
barMesh.setPositions(positions);
barMesh.setColors32(colors);
barMesh.setIndices(indices);
barMesh.update();
// the bars stay inside the graph, so their bounds are its own, rather than computed each frame
barMesh.aabb = new BoundingBox(
    new Vec3(GRAPH_X + GRAPH_WIDTH / 2, GRAPH_Y + GRAPH_HEIGHT / 2, 1),
    new Vec3(GRAPH_WIDTH / 2, GRAPH_HEIGHT / 2, 1)
);

const barMaterial = new StandardMaterial();
barMaterial.useLighting = false;
barMaterial.useEnvironment = false;
barMaterial.useTonemap = false;
barMaterial.diffuse.set(0, 0, 0);
barMaterial.emissive.set(1, 1, 1);
barMaterial.emissiveVertexColor = true;
// the colors of the bars are sRGB, as the colors of the elements are
barMaterial.vertexColorGamma = true;
barMaterial.update();

const bars = new Entity('Bars');
bars.addComponent('render', {
    meshInstances: [new MeshInstance(barMesh, barMaterial)],
    castShadows: false,
    receiveShadows: false
});
// the mesh is in units from the lower left corner of the graph, whose origin is its middle
bars.setLocalPosition(-PANEL_WIDTH / 2, -PANEL_HEIGHT / 2, 0);
panel.addChild(bars);

// The budget: the time between refreshes of the display. A frame that takes longer misses one.
// The line is in front of the bars.
const budgetLine = createElement('Budget', GRAPH_X, GRAPH_Y, {
    type: ELEMENTTYPE_IMAGE,
    width: GRAPH_WIDTH,
    height: 6,
    color: LIGHT,
    pivot: [0, 0.5]
});
const budgetText = createText('Budget label', GRAPH_X + GRAPH_WIDTH, GRAPH_Y, 30, LIGHT, '', [1, 0]);

// The numbers under the graph, in four columns
const COLUMN = (PANEL_WIDTH - 2 * MARGIN) / 4;

/**
 * Creates a number under the graph, with its label above it.
 *
 * @param {number} column - The column, from 0 on the left.
 * @param {string} label - The label.
 * @returns {Entity} The entity of the number's text.
 */
const createNumber = (column, label) => {
    createText(`${label} label`, MARGIN + column * COLUMN, 230, 30, MUTED, label);
    return createText(label, MARGIN + column * COLUMN, 150, 68, LIGHT);
};
const fpsText = createNumber(0, 'FRAME RATE');
const cpuText = createNumber(1, 'CPU');
const gpuText = createNumber(2, 'GPU');
const missedText = createNumber(3, 'MISSED FRAMES');

// and the settings, along the bottom
const settingsText = createText('Settings', MARGIN, 60, 32, MUTED);

// ----- Settings -----

// On WebGL, the engine draws with MSAA into a buffer of its own, then copies it into the headset's
// layer, which foveation doesn't reach. Foveation has no effect then, so it isn't set.
const foveationWorks = !(device.isWebGL2 && device.samples > 1);

const FOVEATION_STEP = 0.25;
const RESOLUTION_STEP = 0.1;
const MIN_RESOLUTION = 0.5;
const MAX_RESOLUTION = 1.5;

// In VR, the menu shows on your left hand: press X on the left controller, or turn your left palm
// toward you. Point at it and pull the trigger, or touch it with a finger.
const menu = new Entity('Menu');
menu.addComponent('script');
const MENU_REFRESH = 0;
const MENU_FOVEATION = 1;
const MENU_RESOLUTION = 2;
const MENU_LIGHTING = 3;
const xrMenu = /** @type {XrMenu} */ (
    menu.script.create(XrMenu, {
        properties: {
            menuItems: [
                { type: 'number', label: 'REFRESH', value: '', decEvent: 'menu:slower', incEvent: 'menu:faster' },
                {
                    type: 'number',
                    label: 'FOVEATION',
                    value: '',
                    decEvent: 'menu:foveation-down',
                    incEvent: 'menu:foveation-up'
                },
                {
                    type: 'number',
                    label: 'RESOLUTION',
                    value: '',
                    decEvent: 'menu:resolution-down',
                    incEvent: 'menu:resolution-up'
                },
                {
                    type: 'number',
                    label: 'LIGHTING',
                    value: '',
                    decEvent: 'menu:lighting-down',
                    incEvent: 'menu:lighting-up'
                },
                { label: 'EXIT VR', eventName: 'menu:exit' }
            ],
            // wide enough for the longest label, LIGHTING: SOFT SHADOWS, at full size
            buttonWidth: 0.13,
            clickSound: assets.click,
            fontAsset: assets.font,
            buttonTexture: assets.buttonTexture
        }
    })
);
app.root.addChild(menu);

// The menu shows the settings
const showSettings = () => {
    const rate = app.xr.frameRate;
    const foveation = app.xr.fixedFoveation === null ? 'N/A' : `${data.get('data.foveation')}`;
    xrMenu.setItemValue(MENU_REFRESH, rate ? `${Math.round(rate)} HZ` : 'N/A');
    xrMenu.setItemValue(MENU_FOVEATION, foveationWorks ? foveation : 'NO EFFECT');
    xrMenu.setItemValue(MENU_RESOLUTION, `${Math.round(data.get('data.resolution') * 100)}%`);
    xrMenu.setItemValue(MENU_LIGHTING, LIGHTINGS[lighting].name);
};

// The settings apply to the Studio, and in VR, to the session. A refresh rate of 0 leaves the
// headset's own; any other is the nearest the headset supports.
const apply = () => {
    setLighting(data.get('data.lighting'));

    if (app.xr.active) {
        const rate = data.get('data.refreshRate');
        const rates = app.xr.supportedFrameRates;
        if (rate && rates?.length) {
            const nearest = rates.reduce((a, b) => (Math.abs(b - rate) < Math.abs(a - rate) ? b : a));
            if (nearest !== app.xr.frameRate) {
                app.xr.updateTargetFrameRate(nearest);
            }
        }
        if (foveationWorks) {
            app.xr.fixedFoveation = data.get('data.foveation');
        }
        app.xr.framebufferScaleFactor = data.get('data.resolution');
    }

    showSettings();
};
data.on('*:set', apply);
data.set('data', {
    lighting: 0,
    foveation: 0,
    resolution: 1,
    refreshRate: 0
});

app.xr.on('start', apply);
app.xr.on('frameratechange', showSettings);

/**
 * Steps a setting up or down, within its range.
 *
 * @param {string} path - The path of the setting.
 * @param {number} step - How much to step it by.
 * @param {number} min - Its least value.
 * @param {number} max - Its greatest value.
 */
const stepSetting = (path, step, min, max) => {
    // rounded, so steps of a tenth add up to tenths
    const value = Math.round((data.get(path) + step) * 100) / 100;
    data.set(path, Math.min(Math.max(value, min), max));
};

/**
 * Asks for the next refresh rate the headset supports, slower or faster than the last asked for,
 * which may not have come yet, or else than the headset's.
 *
 * @param {number} step - -1 for slower, 1 for faster.
 */
const stepRate = (step) => {
    const rates = [...(app.xr.supportedFrameRates ?? [])].sort((a, b) => a - b);
    if (!rates.length) return;
    const current = data.get('data.refreshRate') || app.xr.frameRate || rates[0];
    let index = 0;
    for (let i = 1; i < rates.length; i++) {
        if (Math.abs(rates[i] - current) < Math.abs(rates[index] - current)) {
            index = i;
        }
    }
    data.set('data.refreshRate', rates[Math.min(Math.max(index + step, 0), rates.length - 1)]);
};

app.on('menu:slower', () => stepRate(-1));
app.on('menu:faster', () => stepRate(1));
app.on('menu:foveation-down', () => stepSetting('data.foveation', -FOVEATION_STEP, 0, 1));
app.on('menu:foveation-up', () => stepSetting('data.foveation', FOVEATION_STEP, 0, 1));
app.on('menu:resolution-down', () => {
    stepSetting('data.resolution', -RESOLUTION_STEP, MIN_RESOLUTION, MAX_RESOLUTION);
});
app.on('menu:resolution-up', () => {
    stepSetting('data.resolution', RESOLUTION_STEP, MIN_RESOLUTION, MAX_RESOLUTION);
});
app.on('menu:lighting-down', () => stepSetting('data.lighting', -1, 0, LIGHTINGS.length - 1));
app.on('menu:lighting-up', () => stepSetting('data.lighting', 1, 0, LIGHTINGS.length - 1));
app.on('menu:exit', () => app.xr.end());

// ----- Measuring -----

// The times of the latest frames, in milliseconds, in a ring: the oldest follows the newest
const times = new Float32Array(FRAMES);
let newest = 0;

// the colors of the bars, for a frame on time and a frame late
const ON_TIME = new Uint8Array([92, 204, 117, 255]);
const LATE = new Uint8Array([242, 92, 82, 255]);

// The numbers are averages over a quarter of a second, and change that often
let count = 0;
let total = 0;
let cpuTotal = 0;
let gpuTotal = 0;
let gpuCount = 0;

/**
 * @param {number} ms - A time, in milliseconds.
 * @returns {string} The time, to a tenth of a millisecond.
 */
const formatTime = (ms) => `${ms.toFixed(1)} MS`;

/**
 * @param {number} rate - The refresh rate, in Hz.
 * @returns {string} The settings, as the graph shows them.
 */
const describeSettings = (rate) => {
    const lightingText = LIGHTINGS[lighting].description;
    if (!app.xr.active) {
        return `DESKTOP  ·  ${rate} HZ  ·  ${canvas.width} × ${canvas.height}  ·  ${lightingText}`;
    }

    // the size of each eye's view is the layer's, which the headset may have limited
    const viewport = app.xr.views.list[0]?.viewport;
    const size = viewport ? `${viewport.z} × ${viewport.w} PER EYE  ·  ` : '';
    const foveation = app.xr.fixedFoveation;
    const foveationText =
        foveation === null ? 'NO FOVEATION' : foveationWorks ? `FOVEATION ${foveation}` : 'NO FOVEATION WITH MSAA';
    return `${rate} HZ  ·  ${foveationText}  ·  ${size}${lightingText}`;
};

app.on('update', () => {
    const stats = app.stats;
    const frameTime = stats.frameTime;
    newest = (newest + 1) % FRAMES;
    times[newest] = frameTime;

    // The refresh rate: the headset's, or else measured. No frame comes sooner than the display
    // refreshes, so the frames near the shortest came after one refresh, give or take how late the
    // browser was to start them: one refresh is the average of their times.
    let shortest = Infinity;
    for (let i = 0; i < FRAMES; i++) {
        if (times[i] > 0) {
            shortest = Math.min(shortest, times[i]);
        }
    }
    let onTime = 0;
    let onTimeTotal = 0;
    for (let i = 0; i < FRAMES; i++) {
        if (times[i] > 0 && times[i] < shortest * 1.25) {
            onTime++;
            onTimeTotal += times[i];
        }
    }
    const rate = (app.xr.active && app.xr.frameRate) || (onTime ? Math.round((1000 * onTime) / onTimeTotal) : 60);
    const refresh = 1000 / rate;

    // Each bar rises to its frame's time. A frame that took more than one and a half refreshes left
    // the frame before it on show for another refresh or more, so it missed one or more: its bar is
    // red, and they count as missed.
    let missed = 0;
    for (let i = 0; i < FRAMES; i++) {
        const ms = times[(newest + 1 + i) % FRAMES];
        const top = GRAPH_Y + Math.min(ms / GRAPH_MS, 1) * GRAPH_HEIGHT;
        positions[i * 12 + 7] = top;
        positions[i * 12 + 10] = top;

        const late = ms > refresh * 1.5;
        if (late) {
            missed += Math.round(ms / refresh) - 1;
        }
        const color = late ? LATE : ON_TIME;
        for (let corner = 0; corner < 4; corner++) {
            colors.set(color, (i * 4 + corner) * 4);
        }
    }
    barMesh.setPositions(positions);
    barMesh.setColors32(colors);
    barMesh.update(PRIMITIVE_TRIANGLES, false);

    // The CPU's time is the application's update and render. The GPU's is measured where it can
    // be, and comes a few frames late.
    count++;
    total += frameTime;
    cpuTotal += stats.cpuUpdateTime + stats.cpuRenderTime;
    const gpuTime = stats.gpuFrameTime;
    if (gpuTime !== undefined) {
        gpuTotal += gpuTime;
        gpuCount++;
    }
    if (total < 250) return;

    fpsText.element.text = `${Math.round((1000 * count) / total)} FPS`;
    cpuText.element.text = formatTime(cpuTotal / count);
    gpuText.element.text = gpuCount ? formatTime(gpuTotal / gpuCount) : '—';
    missedText.element.text = `${missed}`;

    const budgetY = GRAPH_Y + Math.min(refresh / GRAPH_MS, 1) * GRAPH_HEIGHT;
    budgetLine.setLocalPosition(GRAPH_X, budgetY, 2);
    budgetText.setLocalPosition(GRAPH_X + GRAPH_WIDTH, budgetY + 10, 2);
    budgetText.element.text = `BUDGET ${formatTime(refresh)} AT ${Math.round(rate)} HZ`;
    settingsText.element.text = describeSettings(Math.round(rate));

    count = 0;
    total = 0;
    cpuTotal = 0;
    gpuTotal = 0;
    gpuCount = 0;
});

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
        app.xr.start(camera.camera, XRTYPE_VR, XRSPACE_LOCALFLOOR, {
            // the session starts at the resolution chosen, which it can change as it goes
            framebufferScaleFactor: data.get('data.resolution'),
            callback: (err) => {
                if (err) message(`Immersive VR failed to start: ${err.message}`);
            }
        });
    });

    app.xr.on('start', () => {
        actions.hidden = true;
    });
    app.xr.on('end', () => {
        actions.hidden = false;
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
