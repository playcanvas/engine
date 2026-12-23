import {
    AppBase,
    AppOptions,
    Asset,
    AssetListLoader,
    Color,
    DEVICETYPE_NULL,
    ELEMENTTYPE_GROUP,
    ELEMENTTYPE_IMAGE,
    ELEMENTTYPE_TEXT,
    ElementInput,
    Entity,
    FILLMODE_FILL_WINDOW,
    ImageSky,
    KEY_ESCAPE,
    Keyboard,
    LAYERID_SKYBOX,
    LINECAP_ROUND,
    LINEWIDTH_SCREEN,
    Mat4,
    Mouse,
    NullGraphicsDevice,
    ORIENTATION_HORIZONTAL,
    ORIENTATION_VERTICAL,
    RESOLUTION_AUTO,
    SCROLL_MODE_BOUNCE,
    SHADOW_PCF5_16F,
    SPRITE_RENDERMODE_SIMPLE,
    SPRITE_RENDERMODE_SLICED,
    Sprite,
    StandardMaterial,
    TEXTURETYPE_RGBP,
    TouchDevice,
    Vec2,
    Vec3,
    Vec4,
    WASMMODULE_MESHOPT,
    WasmModule,
    WideLine,
    WideLineRenderer,
    XRSPACE_LOCALFLOOR,
    XRTARGETRAY_POINTER,
    XRTYPE_AR,
    createGraphicsDevice,
    featureBackground,
    featureFontAssets,
    featureGltfAssets,
    featureLights,
    featureRender,
    featureScripts,
    featureTextureAssets,
    featureTextureAtlasAssets,
    featureUi,
    featureXr,
    math
} from 'playcanvas';
import { CameraControls } from 'playcanvas/scripts/esm/camera-controls.mjs';
import { ShadowCatcher } from 'playcanvas/scripts/esm/shadow-catcher.mjs';
import { XrControllers } from 'playcanvas/scripts/esm/xr/xr-controllers.mjs';

import { uiAtlasData } from 'examples/assets/ui/ui-atlas.mjs';
import { deviceType } from 'examples/context';

import notes from './notes.txt';
import uiCss from './ui.css';
import uiHtml from './ui.html';

/** @import { RenderComponent, XrInputSource } from 'playcanvas' */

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

// The meshes of the Studio are meshopt compressed: the decoder loads with them
WasmModule.setConfig(WASMMODULE_MESHOPT, { url: './assets/wasm/meshopt/meshopt_decoder.mjs' });

const device =
    deviceType === DEVICETYPE_NULL
        ? new NullGraphicsDevice(canvas)
        : await createGraphicsDevice(canvas, { deviceTypes: [deviceType] });
device.maxPixelRatio = Math.min(window.devicePixelRatio, 2);

// The element input lets the mouse, touch, and the rays of the controllers and hands use the panel.
// Dragging a slider needs the mouse and touch devices too.
const createOptions = new AppOptions();
createOptions.graphicsDevice = device;
createOptions.elementInput = new ElementInput(canvas);
createOptions.mouse = new Mouse(canvas);
createOptions.touch = new TouchDevice(canvas);
createOptions.keyboard = new Keyboard(window);

createOptions.features = [
    featureTextureAssets,
    featureTextureAtlasAssets,
    featureFontAssets,
    featureGltfAssets,
    featureLights,
    featureUi,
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
    studio: new Asset('studio', 'gltf', { url: './assets/models/xr-studio.glb' }),
    envAtlas: new Asset(
        'env-atlas',
        'texture',
        { url: './assets/cubemaps/xr-studio-env-atlas.png' },
        { type: TEXTURETYPE_RGBP, mipmaps: false }
    ),
    font: new Asset('font', 'font', { url: './assets/fonts/roboto-regular.json' }),
    bold: new Asset('bold', 'font', { url: './assets/fonts/roboto-bold.json' }),
    ui: new Asset('ui', 'textureatlas', { url: './assets/ui/ui-atlas.png' }, uiAtlasData)
};

await new Promise((resolve) => {
    new AssetListLoader(Object.values(assets), app.assets).load(resolve);
});

app.start();

// ----- The Studio -----

// The lighting of the Studio is baked into its textures, so it casts no shadows of its own. The
// display piece is lit by the daylight of the Studio too: an environment captured inside it.
const studio = assets.studio.resource.instantiateRenderEntity();
studio.findComponents('render').forEach((/** @type {RenderComponent} */ render) => {
    render.castShadows = false;
});
app.root.addChild(studio);
const sky = new ImageSky({ envLighting: assets.envAtlas.resource });
app.scene.environment.sky = sky;
app.scene.background.sky = sky;

// The height of the top of the table in the middle of the Studio
const TABLE_TOP = 1.05;

// ----- You -----

// In XR, the camera follows your head. With the local-floor reference space you stand on the floor
// of the Studio, facing the table, with the panel on it in front of you and the turntable beside it.
const camera = new Entity('Camera');
camera.addComponent('camera', {
    nearClip: 0.05,
    farClip: 30
});
// the walls hide the environment, so the camera has no need to draw it as a skybox
camera.camera.layers = camera.camera.layers.filter((id) => id !== LAYERID_SKYBOX);
app.root.addChild(camera);

// On the desktop, drag to orbit around the table. The script leaves the camera alone in XR.
camera.setPosition(0.02, 1.75, 0.66);
camera.addComponent('script');
camera.script.create(CameraControls, {
    properties: {
        focusPoint: new Vec3(-0.1, 1.18, -0.98),
        enableFly: false,
        enablePan: false,
        pitchRange: new Vec2(-70, 5),
        zoomRange: new Vec2(0.6, 3)
    }
});

// On portrait canvases, the view fits the width of the scene rather than its height
const layout = () => {
    camera.camera.horizontalFov = device.height > device.width;
};
device.on('resizecanvas', layout);
layout();

// The models of the controllers and hands come from the WebXR Input Profiles
const controllers = new Entity('Controllers');
controllers.addComponent('script');
controllers.script.create(XrControllers);
app.root.addChild(controllers);

// ----- The display piece -----

/**
 * @param {Color} color - The diffuse color.
 * @param {number} roughness - The roughness.
 * @returns {StandardMaterial} The material.
 */
const createMaterial = (color, roughness) => {
    const material = new StandardMaterial();
    material.diffuse = color;
    material.useMetalness = true;
    material.metalness = 0;
    material.roughness = roughness;
    material.update();
    return material;
};

// A turntable on the table, to the right of the panel: a base, and a platter that turns on it
const turntable = new Entity('Turntable');
turntable.setPosition(0.34, TABLE_TOP, -1.12);
app.root.addChild(turntable);

const base = new Entity('Base');
base.addComponent('render', {
    type: 'cylinder',
    material: createMaterial(new Color(0.12, 0.12, 0.13), 0.6),
    castShadows: false
});
base.setLocalScale(0.36, 0.02, 0.36);
base.setLocalPosition(0, 0.01, 0);
turntable.addChild(base);

const PLATTER_TOP = 0.028;
const platter = new Entity('Platter');
platter.addComponent('render', {
    type: 'cylinder',
    material: createMaterial(new Color(0.78, 0.77, 0.75), 0.45),
    castShadows: false
});
platter.setLocalScale(0.32, 0.008, 0.32);
platter.setLocalPosition(0, PLATTER_TOP - 0.004, 0);
turntable.addChild(platter);

// The shape turns with the platter, hovering over it at a tilt, so that you can see it turn. Each
// shape has its tilt, and how far its lowest point is below its middle, at a size of 1.
/** @type {{ name: string, type: 'box' | 'cone' | 'cylinder' | 'torus', angles: number[], drop: number }[]} */
const SHAPES = [
    { name: 'Cube', type: 'box', angles: [35.26, 0, 45], drop: 0.866 },
    { name: 'Cone', type: 'cone', angles: [0, 0, 25], drop: 0.665 },
    { name: 'Cylinder', type: 'cylinder', angles: [0, 0, 60], drop: 0.684 },
    { name: 'Torus', type: 'torus', angles: [70, 0, 0], drop: 0.482 }
];
const COLORS = [
    new Color(1, 0.4, 0),
    new Color(0.1, 0.62, 0.56),
    new Color(0.45, 0.32, 0.82),
    new Color(0.92, 0.9, 0.86)
];

const spinner = new Entity('Spinner');
turntable.addChild(spinner);
const shapeMaterial = createMaterial(COLORS[0], 0.3);
const shape = new Entity('Shape');
shape.addComponent('render', { type: 'box', material: shapeMaterial });
spinner.addChild(shape);

// The shape's shadow falls on the platter, from a light straight down from the skylight over the
// table. The light adds no light of its own, as the environment lights the shape: a shadow catcher on
// the platter darkens it where the shadow falls.
const skylight = new Entity('Skylight');
skylight.addComponent('light', {
    type: 'directional',
    intensity: 0,
    castShadows: true,
    shadowType: SHADOW_PCF5_16F,
    shadowResolution: 1024,
    shadowDistance: 3,
    shadowIntensity: 0.6
});

// a light shines along the negative z-axis of its entity, so it is turned to point down
skylight.setLocalEulerAngles(-90, 0, 0);
app.root.addChild(skylight);

const catcher = new Entity('Shadow');
catcher.addComponent('render', { type: 'cylinder', castShadows: false });
catcher.addComponent('script');
catcher.script.create(ShadowCatcher, { properties: { scale: new Vec3(0.32, 0.001, 0.32) } });
catcher.setLocalPosition(0, PLATTER_TOP + 0.0005, 0);
turntable.addChild(catcher);

// What the panel sets
const piece = {
    shape: 0,
    size: 0.16,
    spin: true,
    rpm: 8
};

// The shape hovers 2 cm over the platter
const placeShape = () => {
    const { type, angles, drop } = SHAPES[piece.shape];
    shape.render.type = type;
    shape.setLocalEulerAngles(angles[0], angles[1], angles[2]);
    shape.setLocalScale(piece.size, piece.size, piece.size);
    shape.setLocalPosition(0, PLATTER_TOP + 0.02 + drop * piece.size, 0);
};

let turned = 0;
app.on('update', (dt) => {
    if (piece.spin) {
        turned = (turned + dt * piece.rpm * 6) % 360;
        spinner.setLocalEulerAngles(0, turned, 0);
    }
});

// ----- The panel -----

const ORANGE = new Color(1, 0.55, 0.2);
const PANEL = new Color(0.16, 0.18, 0.23);
const SLATE = new Color(0.26, 0.29, 0.36);
const DARK = new Color(0.1, 0.11, 0.14);
const LIGHT = new Color(0.95, 0.96, 0.98);
const MUTED = new Color(0.6, 0.64, 0.72);

// The panel is a screen in world space, 1280 by 720 units. The scale of its entity makes a unit
// 0.6 mm, so it is about 77 by 43 cm. It stands on the table, leaning back, and turned toward where
// you stand.
const PANEL_WIDTH = 1280;
const PANEL_HEIGHT = 720;
const panel = new Entity('Panel');
panel.addComponent('screen', {
    screenSpace: false,
    resolution: [PANEL_WIDTH, PANEL_HEIGHT]
});
panel.setLocalScale(0.0006, 0.0006, 0.0006);
panel.setPosition(-0.36, TABLE_TOP + 0.218, -0.84);
panel.setEulerAngles(-20, 18, 0);
app.root.addChild(panel);

const atlas = assets.ui.resource;

/**
 * Create a sprite of a frame of the UI kit.
 *
 * @param {string} frame - The frame.
 * @param {number} [pixelsPerUnit] - The pixels of the frame per unit of the panel, for a sliced
 * sprite, which keeps its borders that size. Without it, the sprite stretches to fit its element.
 * @returns {Sprite} The sprite.
 */
const createSprite = (frame, pixelsPerUnit) => {
    return new Sprite(device, {
        atlas,
        frameKeys: [frame],
        pixelsPerUnit: pixelsPerUnit ?? 1,
        renderMode: pixelsPerUnit ? SPRITE_RENDERMODE_SLICED : SPRITE_RENDERMODE_SIMPLE
    });
};

// The frames of the UI kit are drawn at 2 pixels per unit. The panel's corners are twice as large
// as the buttons', and each track is as round as it is high.
const SLIDER_HEIGHT = 14;
const SWITCH_HEIGHT = 56;
const sprites = {
    panel: createSprite('panel', 1),
    button: createSprite('panel', 2),
    slider: createSprite('track', 32 / SLIDER_HEIGHT),
    switch: createSprite('track', 32 / SWITCH_HEIGHT),
    knob: createSprite('knob'),
    circle: createSprite('circle'),
    ring: createSprite('radio')
};
app.on('destroy', () => Object.values(sprites).forEach((sprite) => sprite.destroy()));

/**
 * Create an element, centered on its parent unless the properties say otherwise.
 *
 * @param {Entity} parent - The parent entity.
 * @param {string} name - The entity name.
 * @param {object} properties - Properties of the element component.
 * @returns {Entity} The entity.
 */
const createElement = (parent, name, properties) => {
    const entity = new Entity(name);
    entity.addComponent('element', {
        type: ELEMENTTYPE_IMAGE,
        anchor: [0.5, 0.5, 0.5, 0.5],
        pivot: [0.5, 0.5],
        fontAsset: assets.font.id,
        color: LIGHT,
        ...properties
    });
    parent.addChild(entity);
    return entity;
};

/**
 * Create a button: an image of a color, which turns lighter while hovered and darker while pressed.
 * It also takes hits a little below itself: the ray of a hand dips as its fingers pinch, so a pinch
 * aimed at a button often lands just under it.
 *
 * @param {Entity} parent - The parent entity.
 * @param {string} name - The entity name.
 * @param {object} properties - Properties of the element component.
 * @returns {Entity} The button entity.
 */
const createButton = (parent, name, properties) => {
    const button = createElement(parent, name, { useInput: true, ...properties });
    button.addComponent('button', {
        imageEntity: button,
        // left, bottom, right and top, in units: the rows are 40 units apart
        hitPadding: new Vec4(0, 24, 0, 0)
    });
    return button;
};

/**
 * Set the color of a button, and the tints that it takes while hovered and pressed.
 *
 * @param {Entity} button - The button entity.
 * @param {Color} color - The color.
 */
const paint = (button, color) => {
    button.button.hoverTint = new Color().lerp(color, Color.WHITE, 0.25);
    button.button.pressedTint = new Color().lerp(color, Color.BLACK, 0.25);
    button.element.color = color;
};

// The layout, in units from the middle of the panel. The controls are on the left, a label and a
// widget on each row, and the notes on the right.
const LEFT = -592;
const WIDGET_X = -420;
const VALUE_X = 140;
const NOTES_X = 180;
const TOP = 292;
const ROWS = [180, 76, -28, -132, -236];
const left = { pivot: [0, 0.5] };

createElement(panel, 'Background', {
    sprite: sprites.panel,
    color: PANEL,
    anchor: [0, 0, 1, 1],
    margin: [0, 0, 0, 0]
});

/**
 * Create a text, which starts at x.
 *
 * @param {string} text - The text.
 * @param {number} x - Where it starts.
 * @param {number} y - The height of its middle.
 * @param {object} [properties] - More properties of its element.
 * @returns {Entity} The text entity.
 */
const createText = (text, x, y, properties) => {
    const entity = createElement(panel, text, { ...left, type: ELEMENTTYPE_TEXT, text, fontSize: 32, ...properties });
    entity.setLocalPosition(x, y, 0);
    return entity;
};

createText('Turntable', LEFT, TOP, { fontAsset: assets.bold.id, fontSize: 48 });
['Shape', 'Color', 'Spin', 'Speed', 'Size'].forEach((label, i) => {
    createText(label, LEFT, ROWS[i], { color: MUTED });
});

// A radio group of the shapes: buttons, of which the one of the shape is orange
/** @type {Entity[]} */
const shapeButtons = [];

/**
 * @param {number} index - The index of the shape.
 */
const setShape = (index) => {
    piece.shape = index;
    shapeButtons.forEach((button, i) => {
        paint(button, i === index ? ORANGE : SLATE);
        /** @type {Entity} */ (button.findByName('Label')).element.color = i === index ? DARK : LIGHT;
    });
    placeShape();
};

const SEGMENT_WIDTH = 136;
SHAPES.forEach(({ name }, i) => {
    const button = createButton(panel, name, { sprite: sprites.button, width: SEGMENT_WIDTH, height: 64 });
    button.setLocalPosition(WIDGET_X + SEGMENT_WIDTH / 2 + i * (SEGMENT_WIDTH + 8), ROWS[0], 0);
    createElement(button, 'Label', { type: ELEMENTTYPE_TEXT, text: name, fontSize: 28 });
    button.button.on('click', () => setShape(i));
    shapeButtons.push(button);
});

// Swatches of the colors: round buttons, with a ring around the one of the shape's color
/** @type {Entity[]} */
const colorButtons = [];

/**
 * @param {number} index - The index of the color.
 */
const setColor = (index) => {
    shapeMaterial.diffuse = COLORS[index];
    shapeMaterial.update();
    colorButtons.forEach((button, i) => {
        /** @type {Entity} */ (button.findByName('Ring')).enabled = i === index;
    });
};

COLORS.forEach((color, i) => {
    const button = createButton(panel, `Color ${i + 1}`, { sprite: sprites.circle, width: 64, height: 64 });
    button.setLocalPosition(WIDGET_X + 32 + i * 96, ROWS[1], 0);
    paint(button, color);
    createElement(button, 'Ring', { sprite: sprites.ring, width: 92, height: 92 });
    button.button.on('click', () => setColor(i));
    colorButtons.push(button);
});

// A switch: a button whose knob is on the right, on orange, while the turntable spins
const spinSwitch = createButton(panel, 'Spin switch', {
    ...left,
    sprite: sprites.switch,
    width: 104,
    height: SWITCH_HEIGHT
});
spinSwitch.setLocalPosition(WIDGET_X, ROWS[2], 0);
const switchKnob = createElement(spinSwitch, 'Knob', { sprite: sprites.knob, width: 48, height: 48 });

/**
 * @param {boolean} spin - Whether the turntable spins.
 */
const setSpin = (spin) => {
    piece.spin = spin;
    paint(spinSwitch, spin ? ORANGE : SLATE);
    switchKnob.setLocalPosition(spin ? 24 : -24, 0, 0);
};
spinSwitch.button.on('click', () => setSpin(!piece.spin));

/**
 * Create a slider: a scrollbar along a track, whose handle is a knob, with its value beside it. The
 * handle is larger than the knob, so that a ray finds it easily. The track fills up to the knob.
 *
 * @param {string} name - The entity name.
 * @param {number} y - The height of its middle.
 * @param {(value: number) => string} onChange - Called with the value, from 0 to 1, whenever it
 * changes. Returns the text of the value.
 * @returns {Entity} The slider entity, with the scrollbar component.
 */
const createSlider = (name, y, onChange) => {
    const width = 420;
    const handleWidth = 72;
    const slider = createElement(panel, name, {
        ...left,
        sprite: sprites.slider,
        color: DARK,
        width,
        height: SLIDER_HEIGHT
    });
    slider.setLocalPosition(WIDGET_X, y, 0);
    const fill = createElement(slider, 'Fill', {
        anchor: [0, 0.5, 0, 0.5],
        pivot: [0, 0.5],
        sprite: sprites.slider,
        color: ORANGE,
        height: SLIDER_HEIGHT
    });
    const handle = createElement(slider, 'Handle', {
        type: ELEMENTTYPE_GROUP,
        anchor: [0, 0.5, 0, 0.5],
        pivot: [0, 0.5],
        height: handleWidth,
        useInput: true
    });
    createElement(handle, 'Knob', { sprite: sprites.knob, width: 48, height: 48 });
    const text = createText('', VALUE_X, y, { pivot: [1, 0.5], fontSize: 30 });

    slider.addComponent('scrollbar', { orientation: ORIENTATION_HORIZONTAL, handleEntity: handle });
    slider.scrollbar.handleSize = handleWidth / width;
    slider.scrollbar.on('set:value', (/** @type {number} */ value) => {
        fill.element.width = handleWidth / 2 + value * (width - handleWidth);
        text.element.text = onChange(value);
    });
    return slider;
};

// Up to 20 turns a minute, and from 8 to 24 cm
const speed = createSlider('Speed slider', ROWS[3], (value) => {
    piece.rpm = Math.round(value * 20);
    return `${piece.rpm} rpm`;
});
const size = createSlider('Size slider', ROWS[4], (value) => {
    piece.size = 0.08 + Math.round(value * 16) / 100;
    placeShape();
    return `${Math.round(piece.size * 100)} cm`;
});

// The notes: a text in a scroll view, which a ray, the mouse or touch drags up and down, or its
// scrollbar. Its viewport is a mask, which shows the text only inside it. The mask is a plain
// rectangle: masks are drawn with an alpha test, so the rounded corners of a sprite would cut the
// text with jagged edges, which shimmer in a headset.
createText('About', NOTES_X, TOP, { fontAsset: assets.bold.id, fontSize: 36 });
const notesView = createElement(panel, 'Notes', {
    type: ELEMENTTYPE_GROUP,
    pivot: [0, 1],
    width: 592 - NOTES_X,
    height: 548
});
notesView.setLocalPosition(NOTES_X, 244, 0);
const viewport = createElement(notesView, 'Viewport', {
    anchor: [0, 0, 1, 1],
    margin: [0, 0, 36, 0],
    mask: true
});
const content = createElement(viewport, 'Content', {
    type: ELEMENTTYPE_GROUP,
    anchor: [0, 1, 1, 1],
    pivot: [0, 1],
    margin: [0, 0, 0, 0],
    useInput: true
});
const notesText = createElement(content, 'Text', {
    type: ELEMENTTYPE_TEXT,
    anchor: [0, 1, 1, 1],
    pivot: [0, 1],
    margin: [0, 0, 40, 0],
    alignment: [0, 1],
    wrapLines: true,
    text: notes.trim(),
    fontSize: 26,
    lineHeight: 34,
    color: LIGHT
});
notesText.setLocalPosition(0, -20, 0);
content.element.height = notesText.element.height + 40;

const scrollbar = createElement(notesView, 'Scrollbar', {
    sprite: sprites.slider,
    color: DARK,
    anchor: [1, 0, 1, 1],
    pivot: [1, 0.5],
    margin: [0, 0, 0, 0],
    width: 24
});
const scrollHandle = createElement(scrollbar, 'Handle', {
    sprite: sprites.slider,
    color: MUTED,
    anchor: [0, 1, 1, 1],
    pivot: [1, 1],
    margin: [0, 0, 0, 0],
    useInput: true
});
scrollbar.addComponent('scrollbar', { orientation: ORIENTATION_VERTICAL, handleEntity: scrollHandle });
notesView.addComponent('scrollview', {
    viewportEntity: viewport,
    contentEntity: content,
    verticalScrollbarEntity: scrollbar,
    horizontal: false,
    vertical: true,
    scrollMode: SCROLL_MODE_BOUNCE,
    bounceAmount: 0.1,
    friction: 0.05
});

// How it starts: a cube, orange, 16 cm, turning 8 times a minute
setShape(0);
setColor(0);
setSpin(true);
speed.scrollbar.value = 0.4;
size.scrollbar.value = 0.5;

// ----- Pointing at the panel -----

// Where a ray meets the panel. The panel faces along its z axis, and its units are from its middle.
const toPanel = new Mat4();
const localOrigin = new Vec3();
const localDirection = new Vec3();

/**
 * Find where a ray meets the front of the panel.
 *
 * @param {Vec3} origin - Where the ray starts.
 * @param {Vec3} direction - The direction of the ray.
 * @param {Vec3} [point] - Set to where the ray meets the panel, if it does.
 * @returns {boolean} Whether the ray meets the panel.
 */
const hitPanel = (origin, direction, point) => {
    toPanel.copy(panel.getWorldTransform()).invert();
    toPanel.transformPoint(origin, localOrigin);
    toPanel.transformVector(direction, localDirection);
    if (localOrigin.z <= 0 || localDirection.z >= 0) return false;
    const distance = -localOrigin.z / localDirection.z;
    const x = localOrigin.x + localDirection.x * distance;
    const y = localOrigin.y + localDirection.y * distance;
    if (Math.abs(x) > PANEL_WIDTH / 2 || Math.abs(y) > PANEL_HEIGHT / 2) return false;
    point?.copy(direction).mulScalar(distance).add(origin);
    return true;
};

// On the desktop, a press or a turn of the wheel over the panel is the panel's. The camera's controls
// don't see it, so that dragging a slider doesn't orbit the camera too, and the wheel scrolls the
// notes rather than zooming.
const near = new Vec3();
const far = new Vec3();

/**
 * @param {PointerEvent | WheelEvent} event - The event.
 * @returns {boolean} Whether the pointer is over the panel.
 */
const overPanel = (event) => {
    if (app.xr.active || event.target !== canvas) return false;
    camera.camera.screenToWorld(event.offsetX, event.offsetY, camera.camera.nearClip, near);
    camera.camera.screenToWorld(event.offsetX, event.offsetY, camera.camera.farClip, far);
    return hitPanel(near, far.sub(near).normalize());
};

/**
 * @param {PointerEvent} event - The event.
 */
const onPointerDown = (event) => {
    if (overPanel(event)) event.stopPropagation();
};

/**
 * @param {WheelEvent} event - The event.
 */
const onWheel = (event) => {
    if (!overPanel(event)) return;
    event.stopPropagation();
    const scrollView = notesView.scrollview;
    const y = scrollView.scroll.y + event.deltaY / content.element.calculatedHeight;
    scrollView.scroll = new Vec2(0, math.clamp(y, 0, 1));
};

window.addEventListener('pointerdown', onPointerDown, true);
window.addEventListener('wheel', onWheel, { capture: true, passive: true });
app.on('destroy', () => {
    window.removeEventListener('pointerdown', onPointerDown, true);
    window.removeEventListener('wheel', onWheel, { capture: true });
});

// In XR, each controller and hand points a ray: bright, with a dot where it meets the panel, or
// faint, a short way ahead, when it misses. The rays are wide lines a few pixels across, so they're
// as easy to see far away as up close.
const rays = new WideLineRenderer(app);
rays.widthUnits = LINEWIDTH_SCREEN;
rays.capacity = 8;
app.on('destroy', () => rays.destroy());
const RAY_COLOR = new Color(0.95, 0.95, 0.92);
const FAINT_COLOR = new Color(0.5, 0.5, 0.52);

/**
 * @typedef {object} Pointer
 * @property {WideLine} line - The ray.
 * @property {WideLine} dot - The dot where it meets the panel.
 * @property {boolean} shown - Whether the ray is drawn.
 * @property {boolean} dotShown - Whether the dot is drawn.
 */

/** @type {Map<XrInputSource, Pointer>} */
const pointers = new Map();
const point = new Vec3();
const ends = [0, 0, 0, 0, 0, 0];

/**
 * @param {Pointer} pointer - The pointer.
 * @param {boolean} shown - Whether to draw its ray.
 * @param {boolean} dotShown - Whether to draw its dot.
 */
const showPointer = (pointer, shown, dotShown) => {
    if (shown !== pointer.shown) {
        if (shown) rays.add(pointer.line);
        else rays.remove(pointer.line);
        pointer.shown = shown;
    }
    if (dotShown !== pointer.dotShown) {
        if (dotShown) rays.add(pointer.dot);
        else rays.remove(pointer.dot);
        pointer.dotShown = dotShown;
    }
};

app.xr.input.on('add', (/** @type {XrInputSource} */ inputSource) => {
    if (inputSource.targetRayMode !== XRTARGETRAY_POINTER) return;
    const line = new WideLine();
    line.cap = LINECAP_ROUND;
    const dot = new WideLine();
    dot.cap = LINECAP_ROUND;
    pointers.set(inputSource, { line, dot, shown: false, dotShown: false });
});

app.xr.input.on('remove', (/** @type {XrInputSource} */ inputSource) => {
    const pointer = pointers.get(inputSource);
    if (pointer) {
        showPointer(pointer, false, false);
        pointers.delete(inputSource);
    }
});

app.on('update', () => {
    for (const [inputSource, pointer] of pointers) {
        // a hand that has lost tracking points nowhere
        if (inputSource.hand && !inputSource.hand.tracking) {
            showPointer(pointer, false, false);
            continue;
        }
        const origin = inputSource.getOrigin();
        const direction = inputSource.getDirection();
        const onPanel = hitPanel(origin, direction, point);
        if (!onPanel) point.copy(direction).mulScalar(0.4).add(origin);

        ends[0] = origin.x;
        ends[1] = origin.y;
        ends[2] = origin.z;
        ends[3] = point.x;
        ends[4] = point.y;
        ends[5] = point.z;
        pointer.line.set(ends, onPanel ? RAY_COLOR : FAINT_COLOR, onPanel ? 3 : 2);
        if (onPanel) {
            ends[0] = point.x;
            ends[1] = point.y;
            ends[2] = point.z;
            pointer.dot.set(ends, RAY_COLOR, 9);
        }
        showPointer(pointer, true, onPanel);
    }
});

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
        message(any ? '' : 'Immersive VR and AR are not available. Open this page in the browser of an XR headset.');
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
    // transparent, and the panel and the turntable float in it
    app.xr.on('start', () => {
        enterButtons.hidden = true;
        const ar = app.xr.type === XRTYPE_AR;
        studio.enabled = !ar;
        camera.camera.clearColor = ar ? transparent : backdrop;
    });
    app.xr.on('end', () => {
        enterButtons.hidden = false;
        studio.enabled = true;
        camera.camera.clearColor = backdrop;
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
