// @config
//
// `1` Translate · `2` Rotate · `3` Scale · `X` Toggle world/local · `P` Perspective · `O` Orthographic · Hold `Shift` Snap · Hold `Ctrl` Non-uniform scale

import {
    AppBase,
    AppOptions,
    Color,
    DEVICETYPE_NULL,
    Entity,
    FILLMODE_FILL_WINDOW,
    Layer,
    LightComponentSystem,
    NullGraphicsDevice,
    OutlineRenderer,
    PROJECTION_ORTHOGRAPHIC,
    PROJECTION_PERSPECTIVE,
    RESOLUTION_AUTO,
    RenderComponentSystem,
    ScaleGizmo,
    ScriptComponentSystem,
    ScriptHandler,
    StandardMaterial,
    Vec3,
    Vec4,
    ViewCube,
    createGraphicsDevice,
    featureGltfAssets,
    featureTextureAssets
} from 'playcanvas';
import { CameraControls } from 'playcanvas/scripts/esm/camera-controls.mjs';
import { Grid } from 'playcanvas/scripts/esm/grid.mjs';

import { data, deviceType } from 'examples/context';

import { GizmoHandler } from './gizmo-handler.mjs';
import { Selector } from './selector.mjs';

/**
 * @import { Material } from 'playcanvas'
 */

const canvas = /** @type {HTMLCanvasElement} */ (document.getElementById('application-canvas'));
window.focus();

const gfxOptions = {
    deviceTypes: [deviceType]
};

const device =
    deviceType === DEVICETYPE_NULL ? new NullGraphicsDevice(canvas) : await createGraphicsDevice(canvas, gfxOptions);
device.maxPixelRatio = Math.min(window.devicePixelRatio, 2);

const createOptions = new AppOptions();
createOptions.graphicsDevice = device;

createOptions.features = [featureTextureAssets, featureGltfAssets];

createOptions.componentSystems = [RenderComponentSystem, LightComponentSystem, ScriptComponentSystem];
createOptions.resourceHandlers = [ScriptHandler];

const app = new AppBase(canvas);
app.init(createOptions);

// Set the canvas to fill the window and automatically change resolution to be the same as the canvas size
app.setCanvasFillMode(FILLMODE_FILL_WINDOW);
app.setCanvasResolution(RESOLUTION_AUTO);

app.start();

/**
 * @param {Color} color - The color.
 * @returns {Material} - The standard material.
 */
const createColorMaterial = (color) => {
    const material = new StandardMaterial();
    material.diffuse = color;
    material.update();
    return material;
};

// Scene settings
app.scene.ambientLight = new Color(0.2, 0.2, 0.2);

// Create entities
const box = new Entity('box');
box.addComponent('render', {
    type: 'box',
    material: createColorMaterial(new Color(0.8, 1, 1))
});
box.setPosition(1, 0, 1);
app.root.addChild(box);

const sphere = new Entity('sphere');
sphere.addComponent('render', {
    type: 'sphere',
    material: createColorMaterial(new Color(1, 0.8, 1))
});
sphere.setPosition(-1, 0, 1);
app.root.addChild(sphere);

const cone = new Entity('cone');
cone.addComponent('render', {
    type: 'cone',
    material: createColorMaterial(new Color(1, 1, 0.8))
});
cone.setPosition(-1, 0, -1);
cone.setLocalScale(1.5, 2.25, 1.5);
app.root.addChild(cone);

const capsule = new Entity('capsule');
capsule.addComponent('render', {
    type: 'capsule',
    material: createColorMaterial(new Color(0.8, 0.8, 1))
});
capsule.setPosition(1, 0, -1);
app.root.addChild(capsule);

// Camera
data.set('camera', {
    proj: PROJECTION_PERSPECTIVE + 1,
    dist: 1,
    fov: 45,
    orthoHeight: 10
});
const camera = new Entity('camera');
camera.addComponent('script');
camera.addComponent('camera', {
    clearColor: new Color(0.1, 0.1, 0.1),
    farClip: 1000
});
const cameraOffset = 4 * camera.camera.aspectRatio;
camera.setPosition(cameraOffset, cameraOffset, cameraOffset);
app.root.addChild(camera);

// Camera controls
const cc = /** @type {CameraControls} */ (camera.script.create(CameraControls));
Object.assign(cc, {
    focusPoint: Vec3.ZERO,
    sceneSize: 5,
    rotateDamping: 0,
    moveDamping: 0
});
app.on('gizmo:pointer', (/** @type {boolean} */ hasPointer) => {
    cc.enabled = !hasPointer;
});

// Outline renderer
const outlineLayer = new Layer({ name: 'OutlineLayer' });
app.scene.layers.push(outlineLayer);
const immediateLayer = /** @type {Layer} */ (app.scene.layers.getLayerByName('Immediate'));
const outlineRenderer = new OutlineRenderer(app, outlineLayer);
app.on('update', () => {
    outlineRenderer.frameUpdate(camera, immediateLayer, false);
});

// Grid
const gridEntity = new Entity('grid');
app.root.addChild(gridEntity);
gridEntity.addComponent('script');
const grid = /** @type {Grid} */ (gridEntity.script.create(Grid));
data.set('grid', {
    colorX: Object.values(grid.colorX),
    colorZ: Object.values(grid.colorZ)
});

// Create light entities
const light = new Entity('light');
light.addComponent('light', {
    intensity: 1
});
app.root.addChild(light);
light.setPosition(-1.5, 3.5, -3);
light.setEulerAngles(0, 0, -60);

const spotLight = new Entity('spot light');
spotLight.addComponent('light', {
    type: 'spot',
    color: new Color(1, 0.9, 0.7),
    intensity: 2,
    range: 6,
    innerConeAngle: 20,
    outerConeAngle: 35
});
spotLight.setPosition(-3, 3, 2);
spotLight.lookAt(Vec3.ZERO);
spotLight.rotateLocal(90, 0, 0);
app.root.addChild(spotLight);

const omniLight = new Entity('omni light');
omniLight.addComponent('light', {
    type: 'omni',
    color: new Color(0.7, 0.8, 1),
    range: 3
});
omniLight.setPosition(2.5, 2, -2.5);
app.root.addChild(omniLight);

// A second camera, shown by its frustum, which renders into the top left corner while it is selected
const shotCamera = new Entity('shot camera');
shotCamera.addComponent('camera', {
    enabled: false,
    clearColor: new Color(0.2, 0.2, 0.25),
    priority: 1,
    rect: new Vec4(0.02, 0.7, 0.28, 0.28),
    fov: 40,
    nearClip: 0.5,
    farClip: 5
});
shotCamera.setPosition(-3, 1.5, -3.5);
shotCamera.lookAt(Vec3.ZERO);
app.root.addChild(shotCamera);

// Frame and label the shot camera's view, matching its rect, which is measured from the bottom left
const { x, y, z, w } = shotCamera.camera.rect;
const frame = document.createElement('div');
frame.style.cssText = `
    position: absolute; left: ${x * 100}%; bottom: ${y * 100}%; width: ${z * 100}%; height: ${w * 100}%;
    box-sizing: border-box; border: 1px solid rgba(255, 255, 255, 0.6);
    pointer-events: none;`;
frame.hidden = true;
const label = document.createElement('div');
label.style.cssText = `
    position: absolute; bottom: 6px; left: 6px; padding: 2px 6px; border-radius: 3px;
    font-family: Arial, sans-serif; font-size: 12px; color: white; background: rgba(0, 0, 0, 0.5);`;
label.textContent = 'Shot camera';
frame.appendChild(label);
document.body.appendChild(frame);
const preview = (/** @type {boolean} */ show) => {
    shotCamera.camera.enabled = show;
    frame.hidden = !show;
};

// Gizmos
let skipObserverFire = false;
const gizmoHandler = new GizmoHandler(camera.camera);
const setGizmoControls = () => {
    skipObserverFire = true;
    data.set('gizmo', {
        type: gizmoHandler.type,
        size: gizmoHandler.gizmo.size,
        snapIncrement:
            gizmoHandler.type === 'rotate' ? gizmoHandler.gizmo.snapAngleIncrement : gizmoHandler.gizmo.snapIncrement,
        colorAlpha: gizmoHandler.gizmo.colorAlpha,
        coordSpace: gizmoHandler.gizmo.coordSpace
    });
    skipObserverFire = false;
};
gizmoHandler.switch('translate');
gizmoHandler.helpers([light, spotLight, omniLight, shotCamera]);
setGizmoControls();

// View cube
const viewCube = new ViewCube(new Vec4(0, 1, 1, 0));
viewCube.dom.style.margin = '20px';
data.set('viewCube', {
    colorX: Object.values(viewCube.colorX),
    colorY: Object.values(viewCube.colorY),
    colorZ: Object.values(viewCube.colorZ),
    radius: viewCube.radius,
    textSize: viewCube.textSize,
    lineThickness: viewCube.lineThickness,
    lineLength: viewCube.lineLength
});
const tmpV1 = new Vec3();
let aligned = false;
viewCube.on(ViewCube.EVENT_CAMERAALIGN, (/** @type {Vec3} */ dir) => {
    const cameraPos = camera.getPosition();
    const focusPoint = cc.focusPoint;
    const cameraDist = focusPoint.distance(cameraPos);
    const cameraStart = tmpV1.copy(dir).mulScalar(cameraDist).add(focusPoint);
    cc.reset(focusPoint, cameraStart);
    aligned = true;
});
app.on('prerender', () => {
    viewCube.update(camera.getWorldTransform());
});

// Selector
const layers = app.scene.layers;
const selector = new Selector(app, camera.camera, [layers.getLayerByName('World')]);
selector.on('select', (/** @type {Entity} */ node, /** @type {boolean} */ clear) => {
    gizmoHandler.add(node, clear);
    if (clear) {
        outlineRenderer.removeAllEntities();
    }
    outlineRenderer.addEntity(node, Color.WHITE);
    preview(node === shotCamera || (!clear && shotCamera.camera.enabled));
});
app.on('gizmo:select', (/** @type {Entity} */ node) => {
    selector.fire('select', node, true);
});
selector.on('deselect', () => {
    // Do not deselect when view cube has just aligned the camera
    if (aligned) {
        aligned = false;
        return;
    }
    gizmoHandler.clear();
    outlineRenderer.removeAllEntities();
    preview(false);
});

// Ensure canvas is resized when window changes size + keep gizmo size consistent to canvas size
const resize = () => {
    app.resizeCanvas();
    const bounds = canvas.getBoundingClientRect();
    const dim = camera.camera.horizontalFov ? bounds.width : bounds.height;
    gizmoHandler.size = 1024 / dim;
    data.set('gizmo.size', gizmoHandler.size);
};
window.addEventListener('resize', resize);
resize();

// Key event handlers
const keydown = (/** @type {KeyboardEvent} */ e) => {
    gizmoHandler.gizmo.snap = !!e.shiftKey;
    if (gizmoHandler.gizmo instanceof ScaleGizmo) {
        gizmoHandler.gizmo.uniform = !e.ctrlKey;
    }

    switch (e.key) {
        case 'f': {
            const point = gizmoHandler.gizmo.root.getPosition();
            const start = tmpV1.copy(camera.forward).mulScalar(-cameraOffset).add(point);
            cc.reset(point, start);
            break;
        }
        case 'r': {
            cc.focus(Vec3.ZERO, true);
            break;
        }
    }
};
const keyup = (/** @type {KeyboardEvent} */ e) => {
    gizmoHandler.gizmo.snap = !!e.shiftKey;
    if (gizmoHandler.gizmo instanceof ScaleGizmo) {
        gizmoHandler.gizmo.uniform = !e.ctrlKey;
    }
};
const keypress = (/** @type {KeyboardEvent} */ e) => {
    switch (e.key) {
        case 'x': {
            data.set('gizmo.coordSpace', data.get('gizmo.coordSpace') === 'world' ? 'local' : 'world');
            break;
        }
        case '1': {
            data.set('gizmo.type', 'translate');
            break;
        }
        case '2': {
            data.set('gizmo.type', 'rotate');
            break;
        }
        case '3': {
            data.set('gizmo.type', 'scale');
            break;
        }
        case 'p': {
            data.set('camera.proj', PROJECTION_PERSPECTIVE + 1);
            break;
        }
        case 'o': {
            data.set('camera.proj', PROJECTION_ORTHOGRAPHIC + 1);
            break;
        }
    }
};
window.addEventListener('keydown', keydown);
window.addEventListener('keyup', keyup);
window.addEventListener('keypress', keypress);

// Gizmo and camera set handler
const tmpC1 = new Color();
data.on('*:set', (/** @type {string} */ path, /** @type {any} */ value) => {
    const [category, key] = path.split('.');
    switch (category) {
        case 'camera': {
            switch (key) {
                case 'proj': {
                    camera.camera.projection = value - 1;

                    // orthographic views have no depth cue, so keep what lies behind the camera visible
                    camera.camera.nearClip = value - 1 === PROJECTION_PERSPECTIVE ? 0.1 : -camera.camera.farClip;
                    break;
                }
                case 'fov': {
                    camera.camera.fov = value;
                    break;
                }
            }
            break;
        }
        case 'gizmo': {
            if (skipObserverFire) {
                return;
            }
            if (key === 'type') {
                gizmoHandler.switch(value);
                setGizmoControls();
                return;
            }

            // the rotate gizmo snaps angles, which its own increment sets
            gizmoHandler.gizmo[key === 'snapIncrement' && gizmoHandler.type === 'rotate' ? 'snapAngleIncrement' : key] =
                value;
            break;
        }
        case 'grid': {
            switch (key) {
                case 'colorX': {
                    grid.colorX = tmpC1.set(value[0], value[1], value[2]);
                    break;
                }
                case 'colorZ': {
                    grid.colorZ = tmpC1.set(value[0], value[1], value[2]);
                    break;
                }
            }
            break;
        }
        case 'viewCube': {
            switch (key) {
                case 'colorX': {
                    viewCube.colorX = tmpC1.set(value[0], value[1], value[2]);
                    break;
                }
                case 'colorY': {
                    viewCube.colorY = tmpC1.set(value[0], value[1], value[2]);
                    break;
                }
                case 'colorZ': {
                    viewCube.colorZ = tmpC1.set(value[0], value[1], value[2]);
                    break;
                }
                case 'radius': {
                    viewCube.radius = value;
                    break;
                }
                case 'textSize': {
                    viewCube.textSize = value;
                    break;
                }
                case 'lineThickness': {
                    viewCube.lineThickness = value;
                    break;
                }
                case 'lineLength': {
                    viewCube.lineLength = value;
                    break;
                }
            }
            break;
        }
    }
});

// Destroy handlers
app.on('destroy', () => {
    gizmoHandler.destroy();
    selector.destroy();
    viewCube.destroy();

    window.removeEventListener('resize', resize);
    window.removeEventListener('keydown', keydown);
    window.removeEventListener('keyup', keyup);
    window.removeEventListener('keypress', keypress);
    frame.remove();
});

// Initial selection
selector.fire('select', box, true);

// Focus canvas
window.focus();
