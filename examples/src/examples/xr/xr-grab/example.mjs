import {
    ADDRESS_CLAMP_TO_EDGE,
    AppBase,
    AppOptions,
    Asset,
    AssetListLoader,
    BLEND_NORMAL,
    BODYTYPE_DYNAMIC,
    BODYTYPE_KINEMATIC,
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
    LINEWIDTH_SCREEN,
    Mesh,
    MeshInstance,
    Mouse,
    NullGraphicsDevice,
    PIXELFORMAT_SRGBA8,
    Quat,
    RESOLUTION_AUTO,
    SHADOW_PCF5_16F,
    StandardMaterial,
    TEXTURETYPE_RGBP,
    Texture,
    TouchDevice,
    Vec2,
    Vec3,
    WASMMODULE_MESHOPT,
    WasmModule,
    WideLine,
    WideLineRenderer,
    XRSPACE_LOCALFLOOR,
    XRTYPE_VR,
    createGraphicsDevice,
    featureBackground,
    featureGltfAssets,
    featureLights,
    featurePhysicsAmmo,
    featureRender,
    featureScripts,
    featureTextureAssets,
    featureXr
} from 'playcanvas';
import { CameraControls } from 'playcanvas/scripts/esm/camera-controls.mjs';
import { ShadowCatcher } from 'playcanvas/scripts/esm/shadow-catcher.mjs';
import { XrControllers } from 'playcanvas/scripts/esm/xr/xr-controllers.mjs';

import { deviceType } from 'examples/context';

import uiCss from './ui.css';
import uiHtml from './ui.html';

/** @import { ContactResult, RenderComponent, XrInputSource } from 'playcanvas' */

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

// The physics engine, ammo.js, loads first
WasmModule.setConfig('Ammo', {
    glueUrl: './assets/wasm/ammo/ammo.wasm.js',
    wasmUrl: './assets/wasm/ammo/ammo.wasm.wasm',
    fallbackUrl: './assets/wasm/ammo/ammo.js'
});
await new Promise((resolve) => {
    WasmModule.getInstance('Ammo', () => resolve());
});

// The meshes of the Studio and the props are meshopt compressed: the decoder loads with them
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
    featureLights,
    featureXr,
    featurePhysicsAmmo,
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
    props: new Asset('props', 'gltf', { url: './assets/models/xr-props.glb' }),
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

// The physics steps 120 times a second, so that a ball thrown hard can't pass through the top of
// the table between two steps. The engine smooths the motion between steps, whatever the rate of
// the headset.
app.systems.rigidbody.fixedTimeStep = 1 / 120;

app.start();

// The lighting of the Studio is baked into its textures, so it casts no shadows of its own. What
// you grab is lit by the daylight of the Studio too: an environment captured inside it.
const studio = assets.studio.resource.instantiateRenderEntity();
studio.findComponents('render').forEach((/** @type {RenderComponent} */ render) => {
    render.castShadows = false;
});
app.root.addChild(studio);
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

// The models of the controllers and hands come from the WebXR Input Profiles
const controllers = new Entity('Controllers');
controllers.addComponent('script');
controllers.script.create(XrControllers);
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
const ORANGE = new Color().fromString('#ff6600');

// The heights of the top of the table and of the rug under it
const TABLE_TOP = 1.05;
const RUG_TOP = 0.012;

// the underside of the table's top, which is 4 cm thick
const TABLE_UNDERSIDE = TABLE_TOP - 0.04;

/**
 * Adds a box that doesn't move, for the props to land on and bounce off.
 *
 * @param {string} name - Its name.
 * @param {number[]} center - Its center.
 * @param {number[]} half - Half its size.
 * @returns {Entity} The box.
 */
const addStaticBox = (name, center, half) => {
    const entity = new Entity(name);
    entity.setPosition(center[0], center[1], center[2]);
    entity.addComponent('collision', { type: 'box', halfExtents: new Vec3(half[0], half[1], half[2]) });
    entity.addComponent('rigidbody', { type: 'static', restitution: 0.8, friction: 0.6 });
    app.root.addChild(entity);
    return entity;
};

/**
 * Adds a box on the table, which reaches down to the underside of the table's top: a box that props
 * rest on must be thick, as a ball resting on a thin box sinks into it and rolls away.
 *
 * @param {string} name - Its name.
 * @param {number} x - The x of its center.
 * @param {number} z - The z of its center.
 * @param {number} top - The height of its top.
 * @param {number} halfX - Half its width.
 * @param {number} halfZ - Half its depth.
 * @returns {Entity} The box.
 */
const addTableBox = (name, x, z, top, halfX, halfZ) => {
    return addStaticBox(name, [x, (top + TABLE_UNDERSIDE) / 2, z], [halfX, (top - TABLE_UNDERSIDE) / 2, halfZ]);
};

// ----- The room -----

// The floor, the walls, the ceiling and the furniture of the Studio, each as a box, listed by its
// name, its center and half its size. The boxes of the floor, walls and ceiling are thick, so that
// nothing thrown hard passes through them. So is the rug, which reaches down into the floor, as a
// ball resting on a thin box sinks into it and rolls away.
/** @type {[string, number[], number[]][]} */
const ROOM = [
    ['Floor', [0, -0.25, 0], [5.5, 0.25, 5.5]],
    ['Rug', [0, RUG_TOP - 0.05, -0.8], [1.6, 0.05, 1.2]],
    ['Window wall', [0, 1.8, -5.2], [5.5, 2.5, 0.25]],
    ['Back wall', [0, 1.8, 5.25], [5.5, 2.5, 0.25]],
    ['Left wall', [-5.22, 1.8, 0], [0.25, 2.5, 5.5]],
    ['Right wall', [5.25, 1.8, 0], [0.25, 2.5, 5.5]],
    // the ceiling, around the well of the skylight, and the glass at the top of the well
    ['Ceiling', [0, 3.85, -3.95], [5.5, 0.25, 1.55]],
    ['Ceiling', [0, 3.85, 2.85], [5.5, 0.25, 2.65]],
    ['Ceiling', [-3.75, 3.85, -1.1], [1.75, 0.25, 1.3]],
    ['Ceiling', [3.75, 3.85, -1.1], [1.75, 0.25, 1.3]],
    ['Skylight', [0, 4.3, -1.1], [2, 0.25, 1.3]],
    // the table: its top, its legs and the rail between its back legs
    ['Table top', [0, (TABLE_TOP + TABLE_UNDERSIDE) / 2, -1.1], [0.9, (TABLE_TOP - TABLE_UNDERSIDE) / 2, 0.4]],
    ['Table leg', [-0.75, 0.485, -1.4], [0.02, 0.485, 0.02]],
    ['Table leg', [-0.75, 0.485, -0.8], [0.02, 0.485, 0.02]],
    ['Table leg', [0.75, 0.485, -1.4], [0.02, 0.485, 0.02]],
    ['Table leg', [0.75, 0.485, -0.8], [0.02, 0.485, 0.02]],
    ['Table rail', [0, 0.22, -1.4], [0.73, 0.02, 0.02]],
    // the bench by the slatted wall, and the sideboard and the shelves against the back wall
    ['Bench', [-4.67, 0.225, 0], [0.21, 0.225, 1.2]],
    ['Sideboard', [0, 0.4, 4.75], [1.2, 0.3, 0.23]],
    ['Sideboard plinth', [0, 0.05, 4.74], [1.15, 0.05, 0.2]],
    ['Shelves', [3.4, 1.05, 4.825], [0.915, 1.05, 0.175]]
];
for (const [name, center, half] of ROOM) {
    addStaticBox(name, center, half);
}

// ----- Shadows -----

// The skylight over the table lights the Studio from above, so each prop casts a soft shadow
// straight down: under a prop you hold, it shows how high above the table or the floor it is. A
// light that only casts shadows draws them onto shadow catchers: see-through surfaces laid over the
// table, the rug and the floor, which darken what is under them where a shadow falls.
const skylight = new Entity('Skylight');
skylight.addComponent('light', {
    type: 'directional',
    // the props are lit by the environment, so this light adds no light of its own
    intensity: 0,
    castShadows: true,
    shadowType: SHADOW_PCF5_16F,
    shadowResolution: 2048,
    shadowDistance: 5,
    shadowIntensity: 0.6
});
// a light shines along the negative z-axis of its entity, so it is turned to point down
skylight.setLocalEulerAngles(-90, 0, 0);
app.root.addChild(skylight);

// The surfaces that catch the shadows, each a rectangle from x0, z0 to x1, z1 at a height. The rug
// lies on the floor and the table stands on the rug, so each leaves a hole for the one above it: a
// shadow on the table must not show on the rug under it too.
const CATCHERS = [
    [-0.9, -1.5, 0.9, -0.7, TABLE_TOP],
    [-1.6, -2, 1.6, -1.5, RUG_TOP],
    [-1.6, -0.7, 1.6, 0.4, RUG_TOP],
    [-1.6, -1.5, -0.9, -0.7, RUG_TOP],
    [0.9, -1.5, 1.6, -0.7, RUG_TOP],
    [-5, -5, 5, -2, 0],
    [-5, 0.4, 5, 5, 0],
    [-5, -2, -1.6, 0.4, 0],
    [1.6, -2, 5, 0.4, 0]
];
/** @type {number[]} */
const positions = [];
/** @type {number[]} */
const normals = [];
/** @type {number[]} */
const indices = [];
for (const [x0, z0, x1, z1, height] of CATCHERS) {
    const first = positions.length / 3;
    // a little above the surface, so it draws over it
    const y = height + 0.0005;
    positions.push(x0, y, z0, x0, y, z1, x1, y, z1, x1, y, z0);
    normals.push(0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0);
    indices.push(first, first + 1, first + 2, first, first + 2, first + 3);
}
const catcherMesh = new Mesh(device);
catcherMesh.setPositions(positions);
catcherMesh.setNormals(normals);
catcherMesh.setIndices(indices);
catcherMesh.update();

const shadows = new Entity('Shadows');
shadows.addComponent('render', {
    meshInstances: [new MeshInstance(catcherMesh, new StandardMaterial())],
    castShadows: false
});
shadows.addComponent('script');
shadows.script.create(ShadowCatcher);
app.root.addChild(shadows);

// ----- Props -----

const templates = assets.props.resource.instantiateRenderEntity();
const ballTemplate = /** @type {Entity} */ (templates.findByName('Ball'));
const blockTemplate = /** @type {Entity} */ (templates.findByName('Block'));
const trayTemplate = /** @type {Entity} */ (templates.findByName('Tray'));

const BALL_RADIUS = 0.035;
const BLOCK_HALF = 0.035;

/**
 * Something to grab.
 *
 * @typedef {object} Prop
 * @property {Entity} entity - Its entity, with a rigid body.
 * @property {boolean} ball - Whether it's a ball, or else a block.
 * @property {number} radius - The radius of a ball, or half the size of a block.
 * @property {MeshInstance} meshInstance - Its mesh instance, which glows while it's aimed at.
 * @property {Vec3} startPosition - Where it starts, and goes back to.
 * @property {Quat} startRotation - How it's turned at the start.
 * @property {Hold|null} hold - The hold on it, while it's held.
 * @property {boolean} lit - Whether it glows.
 */

/** @type {Prop[]} */
const props = [];

/** @type {Map<Entity, Prop>} */
const propsByEntity = new Map();

/**
 * @param {Entity} template - The entity to copy.
 * @param {Vec3} position - Where it starts.
 * @param {Vec3} angles - How it's turned at the start, in degrees.
 * @param {object} collision - Its collision shape.
 * @param {object} body - The properties of its rigid body.
 */
const addProp = (template, position, angles, collision, body) => {
    const entity = template.clone();
    entity.setPosition(position);
    entity.setEulerAngles(angles);
    entity.addComponent('collision', collision);
    entity.addComponent('rigidbody', { type: BODYTYPE_DYNAMIC, ...body });
    app.root.addChild(entity);

    const ball = template === ballTemplate;

    /** @type {Prop} */
    const prop = {
        entity,
        ball,
        radius: ball ? BALL_RADIUS : BLOCK_HALF,
        meshInstance: entity.render.meshInstances[0],
        startPosition: position.clone(),
        startRotation: entity.getRotation().clone(),
        hold: null,
        lit: false
    };
    props.push(prop);
    propsByEntity.set(entity, prop);
};

// A tray at the front of the table, on the left, holds three rubber balls, which bounce well
const TRAY_X = -0.42;
const TRAY_Z = -0.84;
const tray = trayTemplate.clone();
tray.setPosition(TRAY_X, TABLE_TOP, TRAY_Z);
app.root.addChild(tray);

// its base and its four sides
addTableBox('Tray', TRAY_X, TRAY_Z, TABLE_TOP + 0.005, 0.15, 0.055);
addStaticBox('Tray', [TRAY_X, TABLE_TOP + 0.009, TRAY_Z - 0.052], [0.15, 0.009, 0.003]);
addStaticBox('Tray', [TRAY_X, TABLE_TOP + 0.009, TRAY_Z + 0.052], [0.15, 0.009, 0.003]);
addStaticBox('Tray', [TRAY_X - 0.147, TABLE_TOP + 0.009, TRAY_Z], [0.003, 0.009, 0.055]);
addStaticBox('Tray', [TRAY_X + 0.147, TABLE_TOP + 0.009, TRAY_Z], [0.003, 0.009, 0.055]);

for (let i = 0; i < 3; i++) {
    addProp(
        ballTemplate,
        new Vec3(TRAY_X + (i - 1) * 0.09, TABLE_TOP + 0.0055 + BALL_RADIUS, TRAY_Z),
        new Vec3(40 * i, 70 * i + 20, 15),
        { type: 'sphere', radius: BALL_RADIUS },
        { mass: 0.06, restitution: 0.85, friction: 0.5, linearDamping: 0.02, angularDamping: 0.3 }
    );
}

// Six blocks stand in a pyramid at the back of the table, on the right, to knock down. Lacquered
// wood barely bounces.
const PYRAMID_X = 0.42;
const PYRAMID_Z = -1.15;
for (let row = 0; row < 3; row++) {
    const count = 3 - row;
    for (let i = 0; i < count; i++) {
        addProp(
            blockTemplate,
            new Vec3(
                PYRAMID_X + (i - (count - 1) / 2) * (BLOCK_HALF * 2 + 0.002),
                TABLE_TOP + BLOCK_HALF + row * (BLOCK_HALF * 2 + 0.0005) + 0.0005,
                PYRAMID_Z
            ),
            new Vec3(0, (row + i) % 2 ? 2 : -2, 0),
            { type: 'box', halfExtents: new Vec3(BLOCK_HALF, BLOCK_HALF, BLOCK_HALF) },
            { mass: 0.1, restitution: 0.2, friction: 0.7, linearDamping: 0.02, angularDamping: 0.1 }
        );
    }
}

// a prop glows a little while you aim at it, or reach for it
const GLOW = new Float32Array([0.24, 0.08, 0.01]);

/**
 * @param {MeshInstance} meshInstance - The mesh instance.
 * @param {boolean} lit - Whether it glows.
 */
const setGlow = (meshInstance, lit) => {
    if (lit) {
        meshInstance.setParameter('material_emissive', GLOW);
    } else {
        meshInstance.deleteParameter('material_emissive');
    }
};

const local = new Vec3();
const inverse = new Quat();

/**
 * How far a point is from the surface of a prop: less than 0 inside it.
 *
 * @param {Prop} prop - The prop.
 * @param {Vec3} point - The point.
 * @returns {number} The distance.
 */
const surfaceDistance = (prop, point) => {
    const center = prop.entity.getPosition();
    if (prop.ball) {
        return point.distance(center) - BALL_RADIUS;
    }

    // the point in the frame of the block
    inverse.copy(prop.entity.getRotation()).invert();
    inverse.transformVector(local.sub2(point, center), local);
    const x = Math.abs(local.x) - BLOCK_HALF;
    const y = Math.abs(local.y) - BLOCK_HALF;
    const z = Math.abs(local.z) - BLOCK_HALF;
    const outside = Math.hypot(Math.max(x, 0), Math.max(y, 0), Math.max(z, 0));
    return outside + Math.min(Math.max(x, y, z), 0);
};

/**
 * Puts a prop back where it started.
 *
 * @param {Prop} prop - The prop.
 */
const putBack = (prop) => {
    const body = prop.entity.rigidbody;
    body.teleport(prop.startPosition, prop.startRotation);
    body.linearVelocity = Vec3.ZERO;
    body.angularVelocity = Vec3.ZERO;
};

// ----- Haptics -----

/**
 * Pulses the haptics of a controller. Hands have none.
 *
 * @param {XrInputSource} inputSource - The input source.
 * @param {number} intensity - How strong, from 0 to 1.
 * @param {number} duration - How long, in milliseconds.
 */
const pulse = (inputSource, intensity, duration) => {
    const actuator = inputSource.gamepad?.hapticActuators?.[0];
    if (typeof actuator?.pulse === 'function') {
        actuator.pulse(intensity, duration);
    }
};

// ----- The reset button -----

// A button on a plate at the front of the table puts everything back. Poke it with a fingertip, or
// aim at it and pinch, or pull a trigger.
const PLATE_Z = -0.8;
const PLATE_TOP = TABLE_TOP + 0.016;
const CAP_RADIUS = 0.028;
const CAP_HEIGHT = 0.014;
const CAP_REST = PLATE_TOP + 0.006 + CAP_HEIGHT / 2;
const CAP_TOP = CAP_REST + CAP_HEIGHT / 2;
const CAP_Z = PLATE_Z - 0.02;
const TRAVEL = 0.008;

const plate = new Entity('Plate');
plate.addComponent('render', { type: 'box', material: createMaterial(new Color(0.8, 0.8, 0.8), 0.4, 0.85) });
plate.setLocalPosition(0, TABLE_TOP + 0.008, PLATE_Z);
plate.setLocalScale(0.14, 0.016, 0.13);
app.root.addChild(plate);
addTableBox('Plate', 0, PLATE_Z, PLATE_TOP, 0.07, 0.065);

const ring = new Entity('Ring');
ring.addComponent('render', { type: 'cylinder', material: createMaterial(new Color(0.12, 0.12, 0.13), 0.6) });
ring.setLocalPosition(0, PLATE_TOP + 0.003, CAP_Z);
ring.setLocalScale(CAP_RADIUS * 2 + 0.012, 0.006, CAP_RADIUS * 2 + 0.012);
app.root.addChild(ring);

const cap = new Entity('Cap');
cap.addComponent('render', { type: 'cylinder', material: createMaterial(ORANGE, 0.45) });
cap.setLocalPosition(0, CAP_REST, CAP_Z);
cap.setLocalScale(CAP_RADIUS * 2, CAP_HEIGHT, CAP_RADIUS * 2);
app.root.addChild(cap);
const capMeshInstance = cap.render.meshInstances[0];
let capLit = false;

// what a ray hits when it aims at the button
const capBox = addTableBox('Cap', 0, CAP_Z, CAP_TOP, CAP_RADIUS, CAP_RADIUS);

// The label is printed on the plate, in front of the button
const label = createCanvas(512, 112);
const labelMaterial = createCanvasMaterial(label.canvas);
const labelEntity = new Entity('Label');
labelEntity.addComponent('render', { type: 'plane', material: labelMaterial.material, castShadows: false });
labelEntity.setLocalPosition(0, PLATE_TOP + 0.0005, PLATE_Z + 0.04);
labelEntity.setLocalScale(0.12, 1, 0.02625);
app.root.addChild(labelEntity);

label.ctx.textAlign = 'center';
label.ctx.textBaseline = 'middle';
label.ctx.fillStyle = '#26272b';
label.ctx.font = `600 64px ${FONT}`;
label.ctx.fillText('Reset', 256, 58);
labelMaterial.texture.write(label.canvas);

// ----- Grabbing -----

// How close to a prop a hand or a controller grabs it. A pinch must be at the prop, give or take a
// little, a hand closes into a fist around a prop it touches, and a controller is bigger.
const PINCH_REACH = 0.025;
const FIST_REACH = 0.01;
const CONTROLLER_REACH = 0.04;

// how far away a ray can pick something up
const RAY_REACH = 12;

// A ray that passes this close to a prop picks it up too, as an angle. Hands and controllers shake a
// little, and a ray a few meters long shakes a lot at its end. What a ray aims at keeps a little more,
// so that the shake doesn't flick it between props, or on and off one far away.
const RAY_SLACK = (4 * Math.PI) / 180;
const RAY_HOLD = (1.5 * Math.PI) / 180;

// how long a thrown prop's last movement in the hand counts towards its throw, in seconds
const THROW_WINDOW = 0.08;

// the fastest a prop can be thrown, in meters a second, so that a jump in tracking can't fling it
const MAX_SPEED = 15;

// each held prop keeps its last few positions, to work out how it's moving when it's let go
const SAMPLES = 16;

/**
 * The hold an input source has on a prop. A prop picked up out of reach flies to the hand first.
 *
 * @typedef {object} Hold
 * @property {Prop} prop - The prop.
 * @property {XrInputSource} inputSource - What holds it.
 * @property {boolean} squeeze - Whether it was grabbed with a squeeze, a fist for a hand, or else
 * with a select, a pinch or a trigger. It's held until that ends.
 * @property {boolean} ray - Whether it's held at the end of the ray, as the input source has no grip.
 * @property {number} reach - How far along the ray it's held, if it is.
 * @property {Vec3} offset - Where it is in the frame of the hand.
 * @property {Quat} rotation - How it's turned in the frame of the hand.
 * @property {Vec3} from - Where its flight to the hand started.
 * @property {Quat} fromRotation - How it was turned when its flight started.
 * @property {number} flight - How long it has been flying to the hand, in seconds.
 * @property {number} flightTime - How long it takes to fly to the hand, 0 if it was in reach.
 * @property {Float64Array} samples - Where the hand held it over the last few frames, each as the
 * time, then x, y and z, then the x, y, z and w of the rotation.
 * @property {number} count - How many samples it has.
 * @property {number} bumped - When it last knocked into another prop, in seconds.
 */

/** @type {Map<XrInputSource, Hold>} */
const holds = new Map();

/**
 * What an input source aims at, and the ray drawn to it.
 *
 * @typedef {object} Aim
 * @property {Prop|null} prop - The prop it would grab.
 * @property {boolean} near - Whether that prop is in reach, or else at the end of the ray.
 * @property {boolean} reset - Whether its ray is on the reset button.
 * @property {Vec3} point - Where the ray ends: on what it aims at, or else on whatever it meets.
 * @property {WideLine} line - The ray.
 * @property {WideLine} dot - The dot where a ray that aims at nothing lands.
 * @property {boolean} shown - Whether the ray is drawn.
 * @property {boolean} dotShown - Whether the dot is drawn.
 * @property {number[]} ends - The ends of the ray.
 */

/** @type {Map<XrInputSource, Aim>} */
const aims = new Map();

// The rays are wide lines a few pixels across, so they're as easy to see far away as up close. A ray
// to something it would grab is bright. A ray that finds nothing is thin and dark, with a dot where
// it lands, so that you can see where you're pointing.
const rays = new WideLineRenderer(app);
rays.widthUnits = LINEWIDTH_SCREEN;
rays.capacity = 8;
app.on('destroy', () => rays.destroy());
const RAY_WIDTH = 3;
const RAY_COLOR = new Color(0.95, 0.95, 0.92);
const FAINT_WIDTH = 2;
const FAINT_COLOR = new Color(0.22, 0.22, 0.24);
const DOT_WIDTH = 7;

/**
 * @param {XrInputSource} inputSource - The input source.
 * @returns {Aim} What it aims at.
 */
const aimOf = (inputSource) => {
    let aim = aims.get(inputSource);
    if (!aim) {
        const line = new WideLine();
        line.cap = LINECAP_ROUND;
        const dot = new WideLine();
        dot.cap = LINECAP_ROUND;
        aim = {
            prop: null,
            near: false,
            reset: false,
            point: new Vec3(),
            line,
            dot,
            shown: false,
            dotShown: false,
            ends: [0, 0, 0, 0, 0, 0]
        };
        aims.set(inputSource, aim);
    }
    return aim;
};

// a dot is a line from where the ray lands to itself
const dotEnds = [0, 0, 0, 0, 0, 0];

/**
 * @param {Aim} aim - The aim.
 * @param {boolean} shown - Whether to draw the dot.
 */
const showDot = (aim, shown) => {
    if (shown) {
        dotEnds[0] = dotEnds[3] = aim.point.x;
        dotEnds[1] = dotEnds[4] = aim.point.y;
        dotEnds[2] = dotEnds[5] = aim.point.z;
        aim.dot.set(dotEnds, FAINT_COLOR, DOT_WIDTH);
    }
    if (shown !== aim.dotShown) {
        if (shown) {
            rays.add(aim.dot);
        } else {
            rays.remove(aim.dot);
        }
        aim.dotShown = shown;
    }
};

/**
 * @param {Aim} aim - The aim.
 * @param {Vec3} from - Where the ray starts.
 * @param {boolean} found - Whether it aims at something, or else at nothing.
 */
const showRay = (aim, from, found) => {
    const ends = aim.ends;
    ends[0] = from.x;
    ends[1] = from.y;
    ends[2] = from.z;
    ends[3] = aim.point.x;
    ends[4] = aim.point.y;
    ends[5] = aim.point.z;
    aim.line.set(ends, found ? RAY_COLOR : FAINT_COLOR, found ? RAY_WIDTH : FAINT_WIDTH);
    if (!aim.shown) {
        rays.add(aim.line);
        aim.shown = true;
    }
    showDot(aim, !found);
};

/**
 * @param {Aim} aim - The aim.
 */
const hideRay = (aim) => {
    if (aim.shown) {
        rays.remove(aim.line);
        aim.shown = false;
    }
    showDot(aim, false);
};

const handPosition = new Vec3();
const handRotation = new Quat();

/**
 * Finds the frame an input source holds things in: a held prop moves and turns with it. A hand holds
 * between the tips of its thumb and index finger as it pinches, or in its palm as it makes a fist,
 * and turns with its wrist. A controller holds at its grip, and so does a pinch on a headset where
 * you look at something and pinch to select it.
 *
 * @param {XrInputSource} inputSource - The input source.
 * @param {boolean} fist - Whether a hand holds in its palm.
 * @param {Vec3} position - Receives where it holds.
 * @param {Quat} rotation - Receives how it's turned.
 * @returns {boolean} Whether it has a frame to hold in: a hand that isn't tracked has none.
 */
const holdFrame = (inputSource, fist, position, rotation) => {
    const hand = inputSource.hand;
    if (hand) {
        const wrist = hand.wrist;
        const thumb = hand.getJointById('thumb-tip');
        const index = hand.getJointById('index-finger-tip');
        const base = hand.getJointById('middle-finger-metacarpal');
        const knuckle = hand.getJointById('middle-finger-phalanx-proximal');
        if (!hand.tracking || !wrist || !thumb || !index || !base || !knuckle) return false;
        if (fist) {
            position.lerp(base.getPosition(), knuckle.getPosition(), 0.5);
        } else {
            position.lerp(thumb.getPosition(), index.getPosition(), 0.5);
        }
        rotation.copy(wrist.getRotation());
        return true;
    }

    const grip = inputSource.grip ? inputSource.getPosition() : null;
    // a grip at the head is the browser reporting the ray as the grip, as older versions of
    // visionOS do, which is no help
    if (!grip || grip.distance(camera.getPosition()) < 0.15) return false;
    position.copy(grip);
    rotation.copy(/** @type {Quat} */ (inputSource.getRotation()));
    return true;
};

/**
 * How far an input source is from grabbing a prop in its reach: 0 or less when it can.
 *
 * @param {XrInputSource} inputSource - The input source.
 * @param {boolean} fist - Whether a hand grabs with a fist, or else with a pinch.
 * @param {Prop} prop - The prop.
 * @param {Vec3} position - Where the input source holds things.
 * @returns {number} The distance.
 */
const reachDistance = (inputSource, fist, prop, position) => {
    const hand = inputSource.hand;
    if (hand) {
        if (!fist) return surfaceDistance(prop, position) - PINCH_REACH;

        // a fist closes around a prop that any part of the hand touches
        let distance = Infinity;
        for (const joint of hand.joints) {
            distance = Math.min(distance, surfaceDistance(prop, joint.getPosition()) - joint.radius);
        }
        return distance - FIST_REACH;
    }

    // a controller grabs with its handle, or its front
    let distance = surfaceDistance(prop, position);
    if (inputSource.targetRayMode === 'tracked-pointer') {
        distance = Math.min(distance, surfaceDistance(prop, inputSource.getOrigin()));
    }
    return distance - CONTROLLER_REACH;
};

const rayEnd = new Vec3();
const toProp = new Vec3();

/**
 * Finds what an input source would grab now: a prop in its reach first, or else what its ray
 * aims at, which may be the reset button.
 *
 * @param {XrInputSource} inputSource - The input source.
 * @param {boolean} fist - Whether a hand would grab with a fist, or else with a pinch.
 * @param {Aim} aim - Receives what it aims at.
 */
const findAim = (inputSource, fist, aim) => {
    const previous = aim.prop;
    aim.prop = null;
    aim.near = false;
    aim.reset = false;

    // in reach
    if (holdFrame(inputSource, fist, handPosition, handRotation)) {
        let nearest = 0;
        for (const prop of props) {
            const distance = reachDistance(inputSource, fist, prop, handPosition);
            if (distance < nearest) {
                nearest = distance;
                aim.prop = prop;
                aim.near = true;
            }
        }
        if (aim.prop) return;
    }

    // a fist only grabs what it closes around
    if (fist && inputSource.hand) return;

    // straight along the ray
    const origin = inputSource.getOrigin();
    const direction = inputSource.getDirection();
    rayEnd.copy(direction).mulScalar(RAY_REACH).add(origin);
    const hit = app.systems.rigidbody.raycastFirst(origin, rayEnd);
    aim.point.copy(hit ? hit.point : rayEnd);
    if (hit) {
        const prop = propsByEntity.get(hit.entity);
        if (prop || hit.entity === capBox) {
            aim.prop = prop ?? null;
            aim.reset = !prop;
            return;
        }
    }

    // or close to it, if nothing stands in between
    let best = null;
    let bestAngle = RAY_SLACK;
    for (const prop of props) {
        toProp.sub2(prop.entity.getPosition(), origin);
        const distance = toProp.length();
        if (distance > 0 && distance < RAY_REACH) {
            let angle = Math.acos(Math.min(toProp.dot(direction) / distance, 1));
            if (prop === previous) angle -= RAY_HOLD;
            if (angle < bestAngle) {
                bestAngle = angle;
                best = prop;
            }
        }
    }
    if (best) {
        const sight = app.systems.rigidbody.raycastFirst(origin, best.entity.getPosition());
        if (sight?.entity === best.entity) {
            aim.prop = best;
            aim.point.copy(sight.point);
        }
    }
};

// The time, in seconds, as the frames of the headset count it
let clock = 0;

const target = new Vec3();
const targetRotation = new Quat();

/**
 * Moves a held prop with what holds it, and records where it's held.
 *
 * @param {Hold} hold - The hold.
 * @param {number} dt - The time since the last frame, in seconds.
 */
const moveHeld = (hold, dt) => {
    const inputSource = hold.inputSource;
    if (hold.ray) {
        // at the end of the ray, turned with it
        handPosition.copy(inputSource.getDirection()).mulScalar(hold.reach).add(inputSource.getOrigin());
        handRotation.setFromDirections(Vec3.FORWARD, inputSource.getDirection());
    } else if (!holdFrame(inputSource, hold.squeeze, handPosition, handRotation)) {
        // a hand out of sight leaves the prop where it is, until it's seen again
        return;
    }

    // where it goes in the hand
    handRotation.transformVector(hold.offset, target).add(handPosition);
    targetRotation.mul2(handRotation, hold.rotation);

    // the last few places it was held, the oldest making way
    const s = hold.samples;
    if (hold.count === SAMPLES) {
        s.copyWithin(0, 8);
        hold.count--;
    }
    const o = hold.count++ * 8;
    s[o] = clock;
    s[o + 1] = target.x;
    s[o + 2] = target.y;
    s[o + 3] = target.z;
    s[o + 4] = targetRotation.x;
    s[o + 5] = targetRotation.y;
    s[o + 6] = targetRotation.z;
    s[o + 7] = targetRotation.w;

    // a prop picked up out of reach flies to the hand, quickly at first and then slowing down
    if (hold.flight < hold.flightTime) {
        hold.flight = Math.min(hold.flight + dt, hold.flightTime);
        const t = 1 - (1 - hold.flight / hold.flightTime) ** 3;
        target.lerp(hold.from, target, t);
        targetRotation.slerp(hold.fromRotation, targetRotation, t);
    }

    hold.prop.entity.setPosition(target);
    hold.prop.entity.setRotation(targetRotation);
};

const velocity = new Vec3();
const spin = new Vec3();
const turn = new Quat();
const first = new Quat();

/**
 * Works out how a held prop is moving as it's let go: how fast, and how fast it's turning, over its
 * last moments in the hand.
 *
 * @param {Hold} hold - The hold.
 */
const throwOf = (hold) => {
    velocity.set(0, 0, 0);
    spin.set(0, 0, 0);

    // a hand lost from sight for a moment before it let go throws nothing
    const s = hold.samples;
    const last = (hold.count - 1) * 8;
    if (last <= 0 || clock - s[last] > 0.1) return;

    // the oldest sample in the window
    let start = last;
    while (start > 0 && s[last] - s[start - 8] <= THROW_WINDOW) {
        start -= 8;
    }
    const dt = s[last] - s[start];
    if (start === last || dt <= 0) return;

    velocity.set(s[last + 1] - s[start + 1], s[last + 2] - s[start + 2], s[last + 3] - s[start + 3]).mulScalar(1 / dt);
    if (velocity.length() > MAX_SPEED) {
        velocity.normalize().mulScalar(MAX_SPEED);
    }

    // the turn from the first rotation to the last, the short way round, as an axis and an angle
    first.set(s[start + 4], s[start + 5], s[start + 6], s[start + 7]).invert();
    turn.set(s[last + 4], s[last + 5], s[last + 6], s[last + 7]).mul(first);
    if (turn.w < 0) turn.mulScalar(-1);
    const sin = Math.hypot(turn.x, turn.y, turn.z);
    if (sin > 1e-6) {
        const angle = 2 * Math.atan2(sin, turn.w);
        spin.set(turn.x, turn.y, turn.z).mulScalar(Math.min(angle / dt, 30) / sin);
    }
};

/**
 * Lets go of a prop: it falls, or flies on as it was moving in the hand.
 *
 * @param {Hold} hold - The hold.
 * @param {boolean} thrown - Whether it carries on as it was moving, or else drops.
 */
const release = (hold, thrown) => {
    holds.delete(hold.inputSource);
    hold.prop.hold = null;

    if (thrown) {
        throwOf(hold);
    } else {
        velocity.set(0, 0, 0);
        spin.set(0, 0, 0);
    }

    const body = hold.prop.entity.rigidbody;
    body.type = BODYTYPE_DYNAMIC;
    body.linearVelocity = velocity;
    body.angularVelocity = spin;
};

/**
 * Picks up a prop: it no longer falls, and moves with what holds it.
 *
 * @param {XrInputSource} inputSource - What picks it up.
 * @param {Prop} prop - The prop.
 * @param {boolean} squeeze - Whether it's grabbed with a squeeze, or else with a select.
 * @param {boolean} near - Whether it's in reach, or else picked up with the ray.
 */
const grab = (inputSource, prop, squeeze, near) => {
    // out of another hand, if one holds it
    if (prop.hold) release(prop.hold, false);

    const position = prop.entity.getPosition();
    const rotation = prop.entity.getRotation();

    /** @type {Hold} */
    const hold = {
        prop,
        inputSource,
        squeeze,
        ray: false,
        reach: 0,
        offset: new Vec3(),
        rotation: new Quat(),
        from: position.clone(),
        fromRotation: rotation.clone(),
        flight: 0,
        flightTime: 0,
        samples: new Float64Array(SAMPLES * 8),
        count: 0,
        bumped: -Infinity
    };

    if (holdFrame(inputSource, squeeze, handPosition, handRotation)) {
        inverse.copy(handRotation).invert();
        hold.rotation.mul2(inverse, rotation);
        if (near) {
            // in reach, it stays where it is in the hand
            local.sub2(position, handPosition);
        } else {
            // Out of reach, it flies to the hand: in front of the fingertips of a hand, which point
            // away from its wrist, and in front of a controller, along its ray
            const hand = inputSource.hand;
            if (hand) {
                local.sub2(handPosition, /** @type {Vec3} */ (hand.wrist?.getPosition())).normalize();
                local.mulScalar(prop.radius).add(handPosition);
            } else if (inputSource.targetRayMode === 'tracked-pointer') {
                local
                    .copy(inputSource.getDirection())
                    .mulScalar(prop.radius + 0.01)
                    .add(inputSource.getOrigin());
            } else {
                local.copy(inputSource.getDirection()).mulScalar(prop.radius).add(handPosition);
            }
            local.sub(handPosition);
            hold.flightTime = Math.min(0.15 + 0.05 * position.distance(handPosition), 0.35);
        }
        inverse.transformVector(local, hold.offset);
    } else {
        // with no grip, it stays at the end of the ray, as far away as it is
        hold.ray = true;
        hold.reach = position.distance(inputSource.getOrigin());
        handRotation.setFromDirections(Vec3.FORWARD, inputSource.getDirection());
        hold.rotation.mul2(inverse.copy(handRotation).invert(), rotation);
    }

    // a held prop goes where it's put, pushing other props out of the way
    prop.entity.rigidbody.type = BODYTYPE_KINEMATIC;
    prop.hold = hold;
    holds.set(inputSource, hold);
    pulse(inputSource, 0.5, 40);
};

/**
 * Buzzes the controller that holds a prop as the prop knocks into another, but no more often than
 * ten times a second as it plows through them.
 *
 * @param {Prop} prop - The prop.
 * @param {ContactResult} result - What it knocked into.
 */
const bump = (prop, result) => {
    const hold = prop.hold;
    if (hold && hold.flight >= hold.flightTime && propsByEntity.has(result.other) && clock - hold.bumped > 0.1) {
        hold.bumped = clock;
        pulse(hold.inputSource, 0.35, 20);
    }
};
props.forEach((prop) => {
    prop.entity.rigidbody.on('collisionstart', (/** @type {ContactResult} */ result) => bump(prop, result));
});

// ----- Pressing the button -----

/**
 * Puts every prop back where it started, out of any hand that holds it.
 */
const resetProps = () => {
    for (const hold of [...holds.values()]) {
        release(hold, false);
    }
    props.forEach(putBack);
};

// A fingertip pushes the cap only once it has come down onto it from above, so a hand that reaches
// in from the side or from below presses nothing
const HOVER_RADIUS = CAP_RADIUS + 0.02;

/** @type {Set<XrInputSource>} */
const above = new Set();

/** @type {XrInputSource|null} */
let pusher = null;
let down = false;

// when a ray last pressed the button, which then springs back up
let rayPress = -Infinity;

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
    if (inputSource.targetRayMode !== 'tracked-pointer') return 0;
    out.copy(inputSource.getOrigin());
    return 0.01;
};

const updateButton = () => {
    let depth = 0;
    for (const inputSource of app.xr.input.inputSources) {
        const radius = pokeTip(inputSource, tip);
        const dx = tip.x;
        const dz = tip.z - CAP_Z;
        const distanceSq = dx * dx + dz * dz;
        const bottom = tip.y - radius;

        if (radius === 0 || distanceSq > HOVER_RADIUS * HOVER_RADIUS) {
            // away from the button
            above.delete(inputSource);
            if (pusher === inputSource) pusher = null;
        } else if (bottom >= CAP_TOP) {
            // above it
            above.add(inputSource);
            if (pusher === inputSource) pusher = null;
        } else {
            // down past the top of the cap: onto it, if it came from above
            const onCap = distanceSq < CAP_RADIUS * CAP_RADIUS;
            if (onCap && !pusher && above.has(inputSource)) pusher = inputSource;
            if (!onCap && pusher === inputSource) pusher = null;
            above.delete(inputSource);

            // the cap goes down with the fingertip, as far as it travels
            if (pusher === inputSource) depth = Math.min(TRAVEL, CAP_TOP - bottom);
        }
    }

    // it acts once as it goes down, and again only after it comes back up
    if (!down && depth > TRAVEL * 0.7) {
        down = true;
        resetProps();
    } else if (down && depth < TRAVEL * 0.3) {
        down = false;
    }

    // a press with a ray pushes it all the way down, and it springs back up over a quarter second
    depth = Math.max(depth, TRAVEL * Math.max(0, 1 - (clock - rayPress) / 0.25));
    cap.setLocalPosition(0, CAP_REST - depth, CAP_Z);
};

// ----- Input -----

/**
 * Grabs what an input source aims at, as it selects or squeezes, or presses the reset button.
 *
 * @param {XrInputSource} inputSource - The input source.
 * @param {boolean} squeeze - Whether it squeezes, or else selects.
 */
const grabWith = (inputSource, squeeze) => {
    if (holds.has(inputSource)) return;

    // looked for afresh: a look and a pinch only has an input source while the pinch lasts
    const aim = aimOf(inputSource);
    findAim(inputSource, squeeze, aim);
    if (aim.prop) {
        grab(inputSource, aim.prop, squeeze, aim.near);
    } else if (aim.reset && !squeeze) {
        rayPress = clock;
        resetProps();
        pulse(inputSource, 0.5, 30);
    }
};

/**
 * Throws what an input source holds, as the select or squeeze it grabbed with ends.
 *
 * @param {XrInputSource} inputSource - The input source.
 * @param {boolean} squeeze - Whether its squeeze ends, or else its select.
 */
const letGo = (inputSource, squeeze) => {
    const hold = holds.get(inputSource);
    if (hold && hold.squeeze === squeeze) {
        release(hold, true);
    }
};

app.xr.input.on('selectstart', (/** @type {XrInputSource} */ inputSource) => grabWith(inputSource, false));
app.xr.input.on('squeezestart', (/** @type {XrInputSource} */ inputSource) => grabWith(inputSource, true));
app.xr.input.on('selectend', (/** @type {XrInputSource} */ inputSource) => letGo(inputSource, false));
app.xr.input.on('squeezeend', (/** @type {XrInputSource} */ inputSource) => letGo(inputSource, true));

app.xr.input.on('remove', (/** @type {XrInputSource} */ inputSource) => {
    const hold = holds.get(inputSource);
    if (hold) release(hold, false);

    const aim = aims.get(inputSource);
    if (aim) {
        hideRay(aim);
        aims.delete(inputSource);
    }
    above.delete(inputSource);
    if (pusher === inputSource) pusher = null;
});

/**
 * Lights up what's aimed at.
 */
const updateGlow = () => {
    let reset = false;
    for (const aim of aims.values()) {
        if (aim.reset) reset = true;
    }
    if (reset !== capLit) {
        capLit = reset;
        setGlow(capMeshInstance, reset);
    }

    for (const prop of props) {
        let lit = false;
        for (const aim of aims.values()) {
            if (aim.prop === prop) lit = true;
        }
        if (lit !== prop.lit) {
            prop.lit = lit;
            setGlow(prop.meshInstance, lit);
        }
    }
};

/**
 * Finds what each input source aims at, draws its ray, and lights up what's aimed at. Only hands and
 * controllers with nothing in them aim, with a gamepad for their buttons: a hand that only reports
 * its pose shows nothing, and nor does a look and a pinch, which has no input source until it
 * pinches. A hand out of sight doesn't aim either, and nor does one with a prop in its reach.
 */
const updateAims = () => {
    for (const inputSource of app.xr.input.inputSources) {
        const aim = aimOf(inputSource);
        const before = aim.prop;
        const aiming =
            !holds.has(inputSource) && !!inputSource.gamepad && (!inputSource.hand || inputSource.hand.tracking);
        if (aiming) {
            findAim(inputSource, false, aim);
        } else {
            aim.prop = null;
            aim.near = false;
            aim.reset = false;
        }

        // a controller ticks as it finds something new
        if (aim.prop && aim.prop !== before) pulse(inputSource, 0.15, 10);

        if (aiming && !aim.near) {
            showRay(aim, inputSource.getOrigin(), !!aim.prop || aim.reset);
        } else {
            hideRay(aim);
        }
    }
    updateGlow();
};

/**
 * Puts back any prop that has left the room: one thrown so hard that it passed through a wall.
 */
const keepInRoom = () => {
    for (const prop of props) {
        const p = prop.entity.getPosition();
        if (!prop.hold && (Math.abs(p.x) > 5.3 || Math.abs(p.z) > 5.3 || p.y < -0.3 || p.y > 4.6)) {
            putBack(prop);
        }
    }
};

// ----- Instructions -----

// A panel above the table says what to do
const panel = createCanvas(1024, 512);
const panelMaterial = createCanvasMaterial(panel.canvas);
const panelEntity = new Entity('Instructions');
panelEntity.addComponent('render', { type: 'plane', material: panelMaterial.material, castShadows: false });
panelEntity.setLocalPosition(0, 1.42, -1.45);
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

{
    const { ctx } = panel;
    ctx.fillStyle = 'rgba(24, 26, 31, 0.92)';
    ctx.beginPath();
    ctx.roundRect(0, 0, 1024, 512, 32);
    ctx.fill();

    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = WHITE;
    ctx.font = `600 44px ${FONT}`;
    ctx.fillText('Grab and throw', 56, 104);

    ctx.font = `32px ${FONT}`;
    let y = 172;
    for (const text of [
        'Pinch anything orange to pick it up, or close your hand around it. With a controller, squeeze the grip or pull the trigger.',
        'Aim at something out of reach, or look at it, and do the same to bring it to your hand.',
        'Let go as you swing your arm to throw it. Poke the orange button to put everything back.'
    ]) {
        y = wrapText(ctx, text, 56, y, 912, 44) + 16;
    }
    panelMaterial.texture.write(panel.canvas);
}

// ----- Each frame -----

app.on('update', (/** @type {number} */ dt) => {
    clock += dt;
    if (app.xr.active) {
        for (const hold of holds.values()) {
            moveHeld(hold, dt);
        }
        updateAims();
        updateButton();
    }
    keepInRoom();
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

        // whatever is held drops, and the button comes back up, ready for the next session
        for (const hold of [...holds.values()]) {
            release(hold, false);
        }
        for (const aim of aims.values()) {
            hideRay(aim);
        }
        aims.clear();
        updateGlow();
        above.clear();
        pusher = null;
        down = false;
        rayPress = -Infinity;
        cap.setLocalPosition(0, CAP_REST, CAP_Z);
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
