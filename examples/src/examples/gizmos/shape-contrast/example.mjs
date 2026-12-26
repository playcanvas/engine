// @config
//
// Shape gizmo lines and handles that contrast with the scene: black over light gaussian splats and
// white over dark ones. Turn Grab After Splats off to see the scene color map miss the splats.
//
// `LMB` Orbit · `RMB` Pan · `Wheel` / `Pinch` Zoom

import {
    AppBase,
    AppOptions,
    BoundingBox,
    BoxGizmo,
    CameraComponentSystem,
    CapsuleGizmo,
    Color,
    ConeGizmo,
    CylinderGizmo,
    Entity,
    FILLMODE_FILL_WINDOW,
    FloatPacking,
    GSplatComponentSystem,
    GSplatContainer,
    GSplatFormat,
    Gizmo,
    Keyboard,
    LAYERID_DEPTH,
    LAYERID_WORLD,
    Mouse,
    RESOLUTION_AUTO,
    RenderComponentSystem,
    ScriptComponentSystem,
    SphereGizmo,
    Vec2,
    Vec3,
    createGraphicsDevice
} from 'playcanvas';
import { CameraControls } from 'playcanvas/scripts/esm/camera-controls.mjs';

import { data, deviceType } from 'examples/context';

/**
 * @import { Layer, MeshInstance, ShapeGizmo } from 'playcanvas'
 */

// a shell of splats around the scene, and a ball of them through the gizmo
const SHELL_COUNT = 60000;
const SHELL_RADIUS = 10;
const SHELL_SIZE = 0.2;
const BALL_COUNT = 20000;
const BALL_RADIUS = 1;
const BALL_SIZE = 0.03;

const PALETTE = [
    [1, 1, 1],
    [0, 0, 0],
    [1, 0.1, 0.1],
    [0.1, 0.8, 0.1],
    [0.1, 0.2, 1],
    [1, 0.9, 0.1],
    [0.5, 0.5, 0.5],
    [0.1, 0.9, 0.9],
    [0.9, 0.2, 0.9],
    [0.25, 0.15, 0.05]
];

const canvas = /** @type {HTMLCanvasElement} */ (document.getElementById('application-canvas'));
window.focus();

const device = await createGraphicsDevice(canvas, {
    deviceTypes: [deviceType],

    // splats are expensive multisampled
    antialias: false
});
device.maxPixelRatio = Math.min(window.devicePixelRatio, 2);

const createOptions = new AppOptions();
createOptions.graphicsDevice = device;
createOptions.mouse = new Mouse(document.body);
createOptions.keyboard = new Keyboard(window);
createOptions.componentSystems = [
    RenderComponentSystem,
    CameraComponentSystem,
    ScriptComponentSystem,
    GSplatComponentSystem
];

const app = new AppBase(canvas);
app.init(createOptions);
app.setCanvasFillMode(FILLMODE_FILL_WINDOW);
app.setCanvasResolution(RESOLUTION_AUTO);
app.start();

const splatFormat = GSplatFormat.createSimpleFormat(device);

/**
 * Creates a splat entity of points on a sphere, recolorable by mode.
 *
 * @param {string} name - The entity name.
 * @param {number} count - The splat count.
 * @param {number} radius - The sphere radius.
 * @param {number} size - The splat size.
 * @returns {{ entity: Entity, recolor: (mode: string) => void }} The entity and its recolor function.
 */
const createSplatSphere = (name, count, radius, size) => {
    const container = new GSplatContainer(device, count, splatFormat);
    const centerTex = container.getTexture('dataCenter');
    const colorTex = container.getTexture('dataColor');
    const centers = centerTex.lock();
    const dirs = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
        // fibonacci spiral
        const y = 1 - (2 * (i + 0.5)) / count;
        const r = Math.sqrt(1 - y * y);
        const a = i * Math.PI * (3 - Math.sqrt(5));
        const x = Math.cos(a) * r;
        const z = Math.sin(a) * r;
        dirs.set([x, y, z], i * 3);
        centers.set([x * radius, y * radius, z * radius, size], i * 4);
        container.centers.set([x * radius, y * radius, z * radius], i * 3);
    }
    centerTex.unlock();
    const extent = radius + size;
    container.aabb = new BoundingBox(Vec3.ZERO, new Vec3(extent, extent, extent));
    container.update(count);

    const entity = new Entity(name);
    entity.addComponent('gsplat', { unified: true });
    entity.gsplat.resource = container;
    app.root.addChild(entity);

    const recolor = (/** @type {string} */ mode) => {
        const colors = colorTex.lock();
        for (let i = 0; i < count; i++) {
            const x = dirs[i * 3];
            const y = dirs[i * 3 + 1];
            const z = dirs[i * 3 + 2];
            let rgb;
            switch (mode) {
                case 'patches': {
                    const u = Math.floor((Math.atan2(z, x) / Math.PI + 1) * 6);
                    const v = Math.floor((Math.acos(y) / Math.PI) * 6);
                    rgb = PALETTE[(u + v * 3) % PALETTE.length];
                    break;
                }
                case 'gradient': {
                    const t = 0.5 + 0.5 * y;
                    rgb = [t, t, t];
                    break;
                }
                case 'noise': {
                    rgb = [Math.random(), Math.random(), Math.random()];
                    break;
                }
                case 'white': {
                    rgb = [1, 1, 1];
                    break;
                }
                case 'black': {
                    rgb = [0, 0, 0];
                    break;
                }
                default: {
                    rgb = [0.5, 0.5, 0.5];
                    break;
                }
            }
            for (let c = 0; c < 3; c++) {
                colors[i * 4 + c] = FloatPacking.float2Half(rgb[c]);
            }
            colors[i * 4 + 3] = FloatPacking.float2Half(1);
        }
        colorTex.unlock();

        // the unified renderer copies the splats once, so reassign them to pick up the colors
        entity.gsplat.resource = null;
        entity.gsplat.resource = container;
    };

    return { entity, recolor };
};

const shell = createSplatSphere('shell', SHELL_COUNT, SHELL_RADIUS, SHELL_SIZE);
const ball = createSplatSphere('ball', BALL_COUNT, BALL_RADIUS, BALL_SIZE);

// Camera, with the scene color map the contrast samples
const camera = new Entity('camera');
camera.addComponent('script');
camera.addComponent('camera', {
    clearColor: new Color(0.1, 0.1, 0.1),
    farClip: 100
});
camera.camera.renderSceneColorMap = true;
camera.setPosition(4, 3, 4);
app.root.addChild(camera);

const cc = /** @type {CameraControls} */ (camera.script.create(CameraControls));
Object.assign(cc, {
    focusPoint: Vec3.ZERO,
    sceneSize: 5,
    rotateDamping: 0.95,
    moveDamping: 0.95,
    zoomDamping: 0.95,
    pitchRange: new Vec2(-89.999, 89.999),
    zoomRange: new Vec2(1, 8),
    enableFly: false
});

// the scene color is grabbed at the depth layer, before the transparent splats by default, so move
// it after them for the gizmos to contrast with the splats
const layers = app.scene.layers;
const worldLayer = /** @type {Layer} */ (layers.getLayerById(LAYERID_WORLD));
const depthLayer = /** @type {Layer} */ (layers.getLayerById(LAYERID_DEPTH));
const grabAfterSplats = (/** @type {boolean} */ after) => {
    layers.removeOpaque(depthLayer);
    const index = after ? layers.getTransparentIndex(worldLayer) + 1 : layers.getOpaqueIndex(worldLayer) + 1;
    layers.insertOpaque(depthLayer, index);
};

// Shape gizmos in a layer that keeps the scene depth
const layer = Gizmo.createLayer(app, 'Helpers', undefined, true);

/**
 * @type {Record<string, ShapeGizmo>}
 */
const gizmos = {
    box: new BoxGizmo(camera.camera, layer),
    sphere: new SphereGizmo(camera.camera, layer),
    cone: new ConeGizmo(camera.camera, layer),
    capsule: new CapsuleGizmo(camera.camera, layer),
    cylinder: new CylinderGizmo(camera.camera, layer)
};
for (const key in gizmos) {
    const gizmo = gizmos[key];

    // stop the camera orbiting while a handle is dragged
    gizmo.on('pointer:down', (_x, _y, /** @type {MeshInstance} */ meshInstance) => {
        cc.enabled = !meshInstance;
    });
    gizmo.on('pointer:up', () => {
        cc.enabled = true;
    });
}

// Controls hook
data.on('*:set', (/** @type {string} */ path, /** @type {any} */ value) => {
    const [category, key] = path.split('.');
    switch (category) {
        case 'shape': {
            for (const name in gizmos) {
                gizmos[name].enabled = name === value;
            }
            break;
        }
        case 'gizmo': {
            for (const name in gizmos) {
                if (key === 'occludedAlpha') {
                    gizmos[name].setTheme({ occluded: new Color(1, 1, 1, value) });
                } else {
                    gizmos[name][key] = value;
                }
            }
            break;
        }
        case 'splats': {
            switch (key) {
                case 'shell': {
                    shell.recolor(value);
                    break;
                }
                case 'ball': {
                    ball.recolor(value);
                    break;
                }
                case 'showBall': {
                    ball.entity.enabled = value;
                    break;
                }
                case 'grabAfterSplats': {
                    grabAfterSplats(value);
                    break;
                }
            }
            break;
        }
    }
});

data.set('shape', 'capsule');
data.set('gizmo', {
    contrast: 1,
    occludedAlpha: gizmos.box.theme.occluded.a,
    lineThickness: gizmos.box.lineThickness,
    handleSize: gizmos.box.handleSize
});
data.set('splats', {
    shell: 'patches',
    ball: 'noise',
    showBall: true,
    grabAfterSplats: true
});

// Ensure canvas is resized when window changes size
const resize = () => app.resizeCanvas();
window.addEventListener('resize', resize);
resize();

app.on('destroy', () => {
    window.removeEventListener('resize', resize);
});
