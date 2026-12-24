import {
    ADDRESS_CLAMP_TO_EDGE,
    AppBase,
    AppOptions,
    Asset,
    AssetListLoader,
    BLEND_NORMAL,
    BUFFER_DYNAMIC,
    Color,
    DEVICETYPE_NULL,
    Entity,
    FILLMODE_FILL_WINDOW,
    FILTER_LINEAR,
    FILTER_LINEAR_MIPMAP_LINEAR,
    ImageSky,
    KEY_ESCAPE,
    Keyboard,
    LAYERID_SKYBOX,
    LINECAP_ROUND,
    LINEJOIN_ROUND,
    LINEWIDTH_WORLD,
    Mesh,
    MeshInstance,
    Mouse,
    NullGraphicsDevice,
    PIXELFORMAT_SRGBA8,
    RESOLUTION_AUTO,
    SphereGeometry,
    StandardMaterial,
    TEXTURETYPE_RGBP,
    Texture,
    TouchDevice,
    Vec2,
    Vec3,
    VertexBuffer,
    VertexFormat,
    WASMMODULE_MESHOPT,
    WasmModule,
    WideLine,
    WideLineRenderer,
    XRSPACE_LOCALFLOOR,
    XRTYPE_VR,
    createGraphicsDevice,
    featureBackground,
    featureGltfAssets,
    featureRender,
    featureScripts,
    featureTextureAssets,
    featureXr
} from 'playcanvas';
import { CameraControls } from 'playcanvas/scripts/esm/camera-controls.mjs';
import { XrControllers } from 'playcanvas/scripts/esm/xr/xr-controllers.mjs';

import { deviceType } from 'examples/context';

import uiCss from './ui.css';
import uiHtml from './ui.html';

/** @import { XrInputSource } from 'playcanvas' */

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
    studio: new Asset('studio', 'gltf', { url: './assets/models/xr-studio.glb' }),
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

// The lighting of the Studio is baked into its textures. Your hands and the buttons are lit by the
// daylight of the Studio too: an environment captured inside it.
app.root.addChild(assets.studio.resource.instantiateRenderEntity());
const sky = new ImageSky({ envLighting: assets.envAtlas.resource });
app.scene.environment.sky = sky;
app.scene.background.sky = sky;

// In VR, the camera follows your head. With the local-floor reference space you stand on the
// floor of the Studio, facing the table and the window wall.
const camera = new Entity('Camera');
camera.addComponent('camera', {
    nearClip: 0.05,
    farClip: 30
});
// the walls hide the environment, so the camera has no need to draw it as a skybox
camera.camera.layers = camera.camera.layers.filter((id) => id !== LAYERID_SKYBOX);
app.root.addChild(camera);

// On the desktop, drag to orbit around the table. The script leaves the camera alone in VR.
camera.setPosition(0.4, 1.58, 0.15);
camera.addComponent('script');
camera.script.create(CameraControls, {
    properties: {
        focusPoint: new Vec3(0, 1.2, -1.05),
        enableFly: false,
        enablePan: false,
        pitchRange: new Vec2(-70, 5),
        zoomRange: new Vec2(0.8, 3.5)
    }
});

// The model of each hand comes from the WebXR Input Profiles: the script loads a skinned hand and
// poses its bones from the joints that hand tracking reports. It shows controllers too.
const controllers = new Entity('Controllers');
controllers.addComponent('script');
const xrControllers = controllers.script.create(XrControllers);
app.root.addChild(controllers);

/**
 * @param {Color} color - The color.
 * @param {number} roughness - How rough it is.
 * @param {number} [metalness] - How metallic it is.
 * @returns {StandardMaterial} A material lit by the environment.
 */
const createMaterial = (color, roughness, metalness = 0) => {
    const material = new StandardMaterial();
    material.diffuse = color;
    material.roughness = roughness;
    material.metalness = metalness;
    material.useMetalness = true;
    material.update();
    return material;
};

/**
 * Creates a texture for a canvas that is drawn with the canvas 2D API, and an unlit material that
 * shows it as it is, see-through where the canvas is.
 *
 * @param {HTMLCanvasElement} source - The canvas.
 * @returns {{ texture: Texture, material: StandardMaterial }} The texture and the material.
 */
const createCanvasMaterial = (source) => {
    const texture = new Texture(device, {
        name: 'canvas',
        width: source.width,
        height: source.height,
        format: PIXELFORMAT_SRGBA8,
        mipmaps: true,
        minFilter: FILTER_LINEAR_MIPMAP_LINEAR,
        magFilter: FILTER_LINEAR,
        addressU: ADDRESS_CLAMP_TO_EDGE,
        addressV: ADDRESS_CLAMP_TO_EDGE
    });
    texture.write(source);

    const material = new StandardMaterial();
    material.useLighting = false;
    material.useEnvironment = false;
    material.diffuse = Color.BLACK;
    material.emissive = Color.WHITE;
    material.emissiveMap = texture;
    material.opacityMap = texture;
    material.opacityMapChannel = 'a';
    material.blendType = BLEND_NORMAL;
    material.depthWrite = false;
    material.update();
    return { texture, material };
};

/**
 * @param {number} width - The width in pixels.
 * @param {number} height - The height in pixels.
 * @returns {{ canvas: HTMLCanvasElement, ctx: CanvasRenderingContext2D }} A canvas to draw on.
 */
const createCanvas = (width, height) => {
    const c = document.createElement('canvas');
    c.width = width;
    c.height = height;
    return { canvas: c, ctx: /** @type {CanvasRenderingContext2D} */ (c.getContext('2d')) };
};

const FONT = "'Helvetica Neue', Roboto, Arial, sans-serif";
const WHITE = '#f5f4f1';
const DIM = 'rgba(245, 244, 241, 0.55)';
const ORANGE = new Color().fromString('#ff6600');

// The height of the top of the table
const TABLE_TOP = 1.05;

// ----- Drawing -----

// Pinching draws a line in the air, as long as the pinch lasts. The engine's wide line renderer
// draws every line in one draw call. Their width is in world units, so a line is 8 mm across
// however near or far it is.
const LINE_WIDTH = 0.008;
const LINE_COLOR = new Color(0.07, 0.08, 0.1);

// a line gains a point each time the pinch moves on this far, so it bends smoothly
const POINT_SPACING = 0.006;

// Each point a line gains rebuilds the whole drawing, which stays quick up to this many points: 12 m
// of line or more. Past that, the oldest lines make way for new ones.
const MAX_POINTS = 2048;

const lines = new WideLineRenderer(app);
lines.widthUnits = LINEWIDTH_WORLD;
// room for the whole drawing up front, as a line has fewer segments than points
lines.capacity = MAX_POINTS;
app.on('destroy', () => lines.destroy());

/**
 * A line of the drawing.
 *
 * @typedef {object} Stroke
 * @property {WideLine} line - The line.
 * @property {number[]} points - The x, y and z of each of its points.
 * @property {Vec3} end - Its last point.
 */

// the lines of the drawing, oldest first, and how many points they have in all
/** @type {Stroke[]} */
const drawing = [];
let pointCount = 0;

// the line each input source is drawing
/** @type {Map<XrInputSource, Stroke>} */
const strokes = new Map();
const pinch = new Vec3();

/**
 * Removes the oldest line of the drawing.
 *
 * @returns {number} How many points it had.
 */
const removeOldestLine = () => {
    const oldest = /** @type {Stroke} */ (drawing.shift());
    lines.remove(oldest.line);

    // an input source still drawing it starts a new line
    for (const [inputSource, stroke] of strokes) {
        if (stroke === oldest) strokes.delete(inputSource);
    }
    return oldest.points.length / 3;
};

const clearDrawing = () => {
    lines.clear();
    drawing.length = 0;
    pointCount = 0;
    strokes.clear();
};

/**
 * Finds where an input source draws: between the tips of the thumb and the index finger of a hand,
 * or at the front of a controller.
 *
 * @param {XrInputSource} inputSource - The input source.
 * @param {Vec3} out - Receives the point.
 * @returns {boolean} Whether it has one.
 */
const drawPoint = (inputSource, out) => {
    const hand = inputSource.hand;
    if (hand) {
        const thumb = hand.getJointById('thumb-tip');
        const index = hand.getJointById('index-finger-tip');
        if (!thumb || !index || !hand.tracking) return false;
        out.lerp(thumb.getPosition(), index.getPosition(), 0.5);
        return true;
    }
    out.copy(inputSource.getOrigin());
    return true;
};

/**
 * Draws with an input source while it selects: a pinch for a hand, the trigger for a controller.
 *
 * @param {XrInputSource} inputSource - The input source.
 */
const draw = (inputSource) => {
    if (!inputSource.selecting || !drawPoint(inputSource, pinch)) {
        strokes.delete(inputSource);
        return;
    }

    const stroke = strokes.get(inputSource);
    if (!stroke) {
        // a new line starts as a dot where the pinch is: a line from that point to itself, with
        // round ends
        const line = new WideLine();
        line.cap = LINECAP_ROUND;
        line.join = LINEJOIN_ROUND;
        line.set([pinch.x, pinch.y, pinch.z, pinch.x, pinch.y, pinch.z], LINE_COLOR, LINE_WIDTH);
        lines.add(line);

        const started = { line, points: [pinch.x, pinch.y, pinch.z], end: pinch.clone() };
        strokes.set(inputSource, started);
        drawing.push(started);
    } else if (stroke.end.distance(pinch) >= POINT_SPACING) {
        // and gains a point each time the pinch moves on far enough
        stroke.end.copy(pinch);
        stroke.points.push(pinch.x, pinch.y, pinch.z);
        stroke.line.set(stroke.points, LINE_COLOR, LINE_WIDTH);
    } else {
        return;
    }

    // the oldest lines make way once the drawing is full
    pointCount++;
    while (pointCount > MAX_POINTS) {
        pointCount -= removeOldestLine();
    }
};

// ----- Joints -----

// Each joint as a sphere of its radius, in place of the skinned hands. The spheres are drawn with
// hardware instancing: copies of one mesh in one draw call, each placed and sized by a matrix in a
// vertex buffer.
const MAX_JOINTS = 64;
const jointMatrices = new Float32Array(MAX_JOINTS * 16);
const jointBuffer = new VertexBuffer(device, VertexFormat.getDefaultInstancingFormat(device), MAX_JOINTS, {
    usage: BUFFER_DYNAMIC,
    data: jointMatrices
});

const sphereMesh = Mesh.fromGeometry(device, new SphereGeometry({ radius: 1, latitudeBands: 10, longitudeBands: 16 }));
const jointSpheres = new MeshInstance(sphereMesh, createMaterial(new Color(0.93, 0.92, 0.9), 0.5));
jointSpheres.setInstancing(jointBuffer);
jointSpheres.instancingCount = 0;

const jointsEntity = new Entity('Joints');
jointsEntity.addComponent('render', { meshInstances: [jointSpheres], castShadows: false });
app.root.addChild(jointsEntity);

/**
 * Writes the matrix of the sphere of a joint: no rotation, as it is round.
 *
 * @param {number} index - Which sphere.
 * @param {Vec3} position - Its center.
 * @param {number} radius - Its radius.
 */
const setSphere = (index, position, radius) => {
    const o = index * 16;
    jointMatrices.fill(0, o, o + 16);
    jointMatrices[o] = radius;
    jointMatrices[o + 5] = radius;
    jointMatrices[o + 10] = radius;
    jointMatrices[o + 12] = position.x;
    jointMatrices[o + 13] = position.y;
    jointMatrices[o + 14] = position.z;
    jointMatrices[o + 15] = 1;
};

let showJoints = false;

const updateJoints = () => {
    let count = 0;
    if (showJoints) {
        for (const inputSource of app.xr.input.inputSources) {
            const hand = inputSource.hand;
            if (!hand?.tracking) continue;
            for (const joint of hand.joints) {
                if (count === MAX_JOINTS) break;
                setSphere(count++, joint.getPosition(), joint.radius);
            }
        }
        if (count) jointBuffer.unlock(0, count * 64);
    }
    jointSpheres.instancingCount = count;
};

const toggleJoints = () => {
    showJoints = !showJoints;
    xrControllers.visible = !showJoints;
    drawLabels();
};

// ----- Buttons -----

// Two buttons on a plate at the front of the table, pressed by poking them with a fingertip
const PLATE_Z = -0.8;
const PLATE_TOP = TABLE_TOP + 0.016;
const CAP_RADIUS = 0.028;
const CAP_HEIGHT = 0.014;
const CAP_REST = PLATE_TOP + 0.006 + CAP_HEIGHT / 2;
const TRAVEL = 0.008;

const aluminium = createMaterial(new Color(0.8, 0.8, 0.8), 0.4, 0.85);
const charcoal = createMaterial(new Color(0.12, 0.12, 0.13), 0.6);
const orange = createMaterial(ORANGE, 0.45);

const plate = new Entity('Plate');
plate.addComponent('render', { type: 'box', material: aluminium });
plate.setLocalPosition(0, TABLE_TOP + 0.008, PLATE_Z);
plate.setLocalScale(0.32, 0.016, 0.13);
app.root.addChild(plate);

/**
 * A button: its cap, how far it is pushed in, and what it does.
 *
 * @typedef {object} PokeButton
 * @property {string} name - Its label.
 * @property {number} x - Where it is across the plate.
 * @property {Entity} cap - Its cap, which moves down as it is pushed.
 * @property {Set<XrInputSource>} above - The input sources whose fingertips are above its cap, ready
 * to come down onto it.
 * @property {XrInputSource|null} pusher - The input source pushing it, if any.
 * @property {boolean} down - Whether it is pushed past the point where it acts.
 * @property {() => void} action - What it does.
 */

/**
 * @param {string} name - Its label.
 * @param {number} x - Where it is across the plate.
 * @param {() => void} action - What it does.
 * @returns {PokeButton} The button.
 */
const createButton = (name, x, action) => {
    const ring = new Entity(`${name} ring`);
    ring.addComponent('render', { type: 'cylinder', material: charcoal });
    ring.setLocalPosition(x, PLATE_TOP + 0.003, PLATE_Z - 0.02);
    ring.setLocalScale(CAP_RADIUS * 2 + 0.012, 0.006, CAP_RADIUS * 2 + 0.012);
    app.root.addChild(ring);

    const cap = new Entity(`${name} cap`);
    cap.addComponent('render', { type: 'cylinder', material: orange });
    cap.setLocalPosition(x, CAP_REST, PLATE_Z - 0.02);
    cap.setLocalScale(CAP_RADIUS * 2, CAP_HEIGHT, CAP_RADIUS * 2);
    app.root.addChild(cap);

    return { name, x, cap, above: new Set(), pusher: null, down: false, action };
};

const pokeButtons = [createButton('Joints', -0.075, toggleJoints), createButton('Clear', 0.075, clearDrawing)];

// The labels are printed on the plate, in front of the buttons
const labels = createCanvas(1024, 112);
const labelsMaterial = createCanvasMaterial(labels.canvas);
const labelsEntity = new Entity('Labels');
labelsEntity.addComponent('render', { type: 'plane', material: labelsMaterial.material, castShadows: false });
labelsEntity.setLocalPosition(0, PLATE_TOP + 0.0005, PLATE_Z + 0.04);
labelsEntity.setLocalScale(0.3, 1, 0.0328);
app.root.addChild(labelsEntity);

function drawLabels() {
    const { ctx } = labels;
    ctx.clearRect(0, 0, 1024, 112);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#26272b';
    ctx.font = `600 64px ${FONT}`;
    ctx.fillText(showJoints ? 'Show hands' : 'Show joints', 256, 58);
    ctx.fillText('Clear', 768, 58);
    labelsMaterial.texture.write(labels.canvas);
}
drawLabels();

const tip = new Vec3();

/**
 * Finds the fingertip that pokes with an input source: the tip of the index finger of a hand, or
 * the front of a controller.
 *
 * @param {XrInputSource} inputSource - The input source.
 * @param {Vec3} out - Receives the center of the tip.
 * @returns {number} The radius of the tip, or 0 if it has none.
 */
const pokeTip = (inputSource, out) => {
    const hand = inputSource.hand;
    if (hand) {
        const joint = hand.getJointById('index-finger-tip');
        if (!joint || !hand.tracking) return 0;
        out.copy(joint.getPosition());
        return joint.radius;
    }
    out.copy(inputSource.getOrigin());
    return 0.01;
};

const CAP_TOP = CAP_REST + CAP_HEIGHT / 2;

// how far around a cap a fingertip above it is ready to come down onto it
const HOVER_RADIUS = CAP_RADIUS + 0.02;

const updateButtons = () => {
    for (const b of pokeButtons) {
        // A fingertip pushes a cap only once it has come down onto it from above, so a hand that
        // reaches in from the side or from below, or rests under the plate, presses nothing
        let depth = 0;
        for (const inputSource of app.xr.input.inputSources) {
            const radius = pokeTip(inputSource, tip);
            const dx = tip.x - b.x;
            const dz = tip.z - (PLATE_Z - 0.02);
            const distanceSq = dx * dx + dz * dz;
            const bottom = tip.y - radius;

            if (radius === 0 || distanceSq > HOVER_RADIUS * HOVER_RADIUS) {
                // away from the button
                b.above.delete(inputSource);
                if (b.pusher === inputSource) b.pusher = null;
            } else if (bottom >= CAP_TOP) {
                // above it
                b.above.add(inputSource);
                if (b.pusher === inputSource) b.pusher = null;
            } else {
                // down past the top of the cap: onto it, if it came from above
                const onCap = distanceSq < CAP_RADIUS * CAP_RADIUS;
                if (onCap && !b.pusher && b.above.has(inputSource)) b.pusher = inputSource;
                if (!onCap && b.pusher === inputSource) b.pusher = null;
                b.above.delete(inputSource);

                // the cap goes down with the fingertip, as far as it travels
                if (b.pusher === inputSource) depth = Math.min(TRAVEL, CAP_TOP - bottom);
            }
        }
        b.cap.setLocalPosition(b.x, CAP_REST - depth, PLATE_Z - 0.02);

        // it acts once as it goes down, and again only after it comes back up
        if (!b.down && depth > TRAVEL * 0.7) {
            b.down = true;
            b.action();
        } else if (b.down && depth < TRAVEL * 0.3) {
            b.down = false;
        }
    }
};

// ----- Instructions -----

// A panel above the table says what to do, and why your hands might not show
const panel = createCanvas(1024, 512);
const panelMaterial = createCanvasMaterial(panel.canvas);
const panelEntity = new Entity('Instructions');
panelEntity.addComponent('render', { type: 'plane', material: panelMaterial.material, castShadows: false });
panelEntity.setLocalPosition(0, 1.4, -1.42);
panelEntity.setLocalEulerAngles(80, 0, 0);
panelEntity.setLocalScale(0.64, 1, 0.32);
app.root.addChild(panelEntity);

/**
 * Draws text, broken into lines that fit a width.
 *
 * @param {CanvasRenderingContext2D} ctx - The context to draw with.
 * @param {string} text - The text.
 * @param {number} x - The left of the lines.
 * @param {number} y - The baseline of the first line.
 * @param {number} width - The width of the lines.
 * @param {number} lineHeight - The distance between lines.
 * @returns {number} The baseline after the last line.
 */
const wrapText = (ctx, text, x, y, width, lineHeight) => {
    let line = '';
    for (const word of text.split(' ')) {
        const next = line ? `${line} ${word}` : word;
        if (line && ctx.measureText(next).width > width) {
            ctx.fillText(line, x, y);
            y += lineHeight;
            line = word;
        } else {
            line = next;
        }
    }
    ctx.fillText(line, x, y);
    return y + lineHeight;
};

let status = '';

const drawPanel = () => {
    const { ctx } = panel;
    ctx.clearRect(0, 0, 1024, 512);
    ctx.fillStyle = 'rgba(24, 26, 31, 0.92)';
    ctx.beginPath();
    ctx.roundRect(0, 0, 1024, 512, 32);
    ctx.fill();

    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = WHITE;
    ctx.font = `600 44px ${FONT}`;
    ctx.fillText('Hands', 56, 104);

    ctx.font = `32px ${FONT}`;
    let y = wrapText(
        ctx,
        'Pinch your thumb and index finger together, and move them, to draw in the air.',
        56,
        172,
        912,
        44
    );
    y = wrapText(
        ctx,
        'Poke an orange button with a fingertip to show the joints of your hands, or to clear your drawing.',
        56,
        y + 16,
        912,
        44
    );

    ctx.fillStyle = DIM;
    ctx.font = `28px ${FONT}`;
    wrapText(ctx, status, 56, y + 24, 912, 40);

    panelMaterial.texture.write(panel.canvas);
};

/**
 * @returns {string} Why your hands might not show, if they don't.
 */
const findStatus = () => {
    if (!app.xr.active) return '';

    // the engine asks for hand tracking with every session, and the headset may turn it down
    const features = app.xr.session?.enabledFeatures;
    if (features && !features.includes('hand-tracking')) {
        return 'Hand tracking is off. Turn it on in the settings of your headset, then enter VR again.';
    }

    const inputSources = app.xr.input.inputSources;
    if (inputSources.some((s) => s.hand)) return '';
    return inputSources.length ? 'Put your controllers down to use your hands. You can draw with a trigger, too.' : '';
};

drawPanel();

// ----- Each frame -----

app.on('update', () => {
    if (app.xr.active) {
        for (const inputSource of app.xr.input.inputSources) {
            draw(inputSource);
        }
        updateButtons();
    }
    updateJoints();

    const next = findStatus();
    if (next !== status) {
        status = next;
        drawPanel();
    }
});

app.xr.input.on('remove', (/** @type {XrInputSource} */ inputSource) => {
    strokes.delete(inputSource);
    for (const b of pokeButtons) {
        b.above.delete(inputSource);
        if (b.pusher === inputSource) b.pusher = null;
    }
});

// ----- The session -----

if (app.xr.supported) {
    const available = () => app.xr.isAvailable(XRTYPE_VR);
    const update = () => {
        button.disabled = !available();
        message(available() ? '' : 'Immersive VR is not available. Open this page in the browser of a VR headset.');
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
        strokes.clear();

        // the buttons come back up, ready for the next session
        for (const b of pokeButtons) {
            b.above.clear();
            b.pusher = null;
            b.down = false;
            b.cap.setLocalPosition(b.x, CAP_REST, PLATE_Z - 0.02);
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
