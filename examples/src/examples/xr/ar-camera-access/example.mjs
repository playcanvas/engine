import {
    ADDRESS_CLAMP_TO_EDGE,
    AppBase,
    AppOptions,
    Asset,
    AssetListLoader,
    Color,
    DEVICETYPE_NULL,
    ELEMENTTYPE_TEXT,
    Entity,
    FILLMODE_FILL_WINDOW,
    FILTER_LINEAR,
    FILTER_LINEAR_MIPMAP_LINEAR,
    ImageSky,
    KEY_ESCAPE,
    Keyboard,
    LAYERID_SKYBOX,
    Mouse,
    NullGraphicsDevice,
    PIXELFORMAT_RGBA8,
    Quat,
    RENDERTARGET_ORIGIN_TOP,
    RESOLUTION_AUTO,
    RenderTarget,
    SEMANTIC_POSITION,
    ShaderUtils,
    StandardMaterial,
    TEXTURETYPE_RGBP,
    Texture,
    TouchDevice,
    Vec2,
    Vec3,
    Vec4,
    WASMMODULE_MESHOPT,
    WasmModule,
    XRSPACE_LOCALFLOOR,
    XRTYPE_AR,
    createGraphicsDevice,
    drawQuadWithShader,
    featureBackground,
    featureFontAssets,
    featureGltfAssets,
    featureRender,
    featureScripts,
    featureTextureAssets,
    featureUi,
    featureXr
} from 'playcanvas';
import { CameraControls } from 'playcanvas/scripts/esm/camera-controls.mjs';

import { deviceType } from 'examples/context';

import uiCss from './ui.css';
import uiHtml from './ui.html';

/** @import { ElementComponent, Mat4 } from 'playcanvas' */

const canvas = /** @type {HTMLCanvasElement} */ (document.getElementById('application-canvas'));
window.focus();

// The Enter AR button, and a line of status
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

// the hint is text, a user interface element (featureUi)
createOptions.features = [
    featureTextureAssets,
    featureFontAssets,
    featureGltfAssets,
    featureXr,
    featureUi,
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
    font: new Asset('font', 'font', { url: './assets/fonts/roboto-regular.json' })
};

await new Promise((resolve) => {
    new AssetListLoader(Object.values(assets), app.assets).load(resolve);
});

app.start();

// ----- The Studio -----

// On the desktop, the Studio stands in for your room. Its lighting is baked into its textures. It's
// turned around, so that the daylight from its window wall, behind you, falls on the prints. Its
// environment, turned with it, lights them, in AR too.
const studio = assets.studio.resource.instantiateRenderEntity();
studio.setEulerAngles(0, 180, 0);
app.root.addChild(studio);
const sky = new ImageSky({ envLighting: assets.envAtlas.resource });
app.scene.environment.sky = sky;
app.scene.environment.rotation.setFromEulerAngles(0, 180, 0);
app.scene.background.sky = sky;
app.scene.background.rotation.setFromEulerAngles(0, 180, 0);

// ----- You -----

// In AR, the camera follows your phone or your head, relative to its parent: the root here. With
// the local-floor reference space, the origin is the floor under where you were when the session
// started.
const camera = new Entity('Camera');
camera.addComponent('camera', {
    nearClip: 0.05,
    farClip: 30
});

// the walls hide the environment, and in AR your room takes its place, so no view draws it as a sky
camera.camera.layers = camera.camera.layers.filter((id) => id !== LAYERID_SKYBOX);
app.root.addChild(camera);

// the field of view spans the view's shorter side, so a phone held upright sees as much of the
// Studio across as a wide screen sees from top to bottom
const fitView = () => {
    camera.camera.horizontalFov = device.width < device.height;
};
fitView();
device.on('resizecanvas', fitView);
app.on('destroy', () => {
    device.off('resizecanvas', fitView);
});

// On the desktop, drag to orbit around the photos. The script leaves the camera alone in AR.
camera.setPosition(0.3, 1.62, 2.6);
camera.addComponent('script');
camera.script.create(CameraControls, {
    properties: {
        focusPoint: new Vec3(0.3, 1.47, 1.65),
        enableFly: false,
        enablePan: false,
        pitchRange: new Vec2(-45, 30),
        zoomRange: new Vec2(0.6, 3)
    }
});

// ----- Photos -----

// A photo is square, as an instant camera's are. It keeps a copy of the middle square of an image,
// the camera's in AR, which changes every frame: the copy is drawn into a texture of the photo's
// own, at most 1024 pixels a side.
const MAX_PIXELS = 1024;

/**
 * Creates a render target to draw a photo into. It stores the photo the way an image is stored, top
 * row first, in an sRGB texture, as images are, with mipmaps, made as the photo is drawn, which keep
 * it from shimmering when it's small.
 *
 * @param {number} side - The length of the photo's side, in pixels.
 * @param {boolean} depth - Whether it has a depth buffer, to draw a scene into it.
 * @returns {RenderTarget} The render target.
 */
const createPhotoTarget = (side, depth) => {
    const size = Math.max(1, Math.min(MAX_PIXELS, Math.round(side)));
    const texture = new Texture(device, {
        name: 'Photo',
        width: size,
        height: size,
        format: PIXELFORMAT_RGBA8,
        srgb: true,
        mipmaps: true,
        minFilter: FILTER_LINEAR_MIPMAP_LINEAR,
        magFilter: FILTER_LINEAR,
        addressU: ADDRESS_CLAMP_TO_EDGE,
        addressV: ADDRESS_CLAMP_TO_EDGE
    });
    return new RenderTarget({ colorBuffer: texture, depth, origin: RENDERTARGET_ORIGIN_TOP });
};

// The copy reads the middle square of the image, the part of it that `crop` scales its coordinates
// to. The camera image holds sRGB values in a texture that isn't sRGB: the copy decodes them, and
// the photo's texture encodes them again as they are written, so the photo holds them as they were,
// and its mipmaps blend in linear light.
const copyShader = ShaderUtils.createShader(device, {
    uniqueName: 'PhotoCopy',
    attributes: { aPosition: SEMANTIC_POSITION },
    vertexChunk: 'quadVS',
    fragmentGLSL: /* glsl */ `
        uniform sampler2D source;
        uniform vec2 crop;
        varying vec2 uv0;
        void main(void) {
            vec3 color = texture2D(source, (uv0 - 0.5) * crop + 0.5).rgb;
            vec3 linear = mix(color / 12.92, pow((color + 0.055) / 1.055, vec3(2.4)), step(vec3(0.04045), color));
            gl_FragColor = vec4(linear, 1.0);
        }
    `,
    fragmentWGSL: /* wgsl */ `
        var source: texture_2d<f32>;
        var sourceSampler: sampler;
        uniform crop: vec2f;
        varying uv0: vec2f;
        @fragment fn fragmentMain(input: FragmentInput) -> FragmentOutput {
            var output: FragmentOutput;
            let color = textureSample(source, sourceSampler, (input.uv0 - 0.5) * uniform.crop + 0.5).rgb;
            let linear = select(color / 12.92, pow((color + 0.055) / 1.055, vec3f(2.4)), color > vec3f(0.04045));
            output.color = vec4f(linear, 1.0);
            return output;
        }
    `
});
const sourceId = device.scope.resolve('source');
const cropId = device.scope.resolve('crop');
const crop = new Float32Array(2);

/**
 * Copies the middle square of an image into the texture of a new photo.
 *
 * @param {Texture} image - The image, such as the camera's.
 * @returns {Texture} The photo's texture.
 */
const copyImage = (image) => {
    const side = Math.min(image.width, image.height);
    const target = createPhotoTarget(side, false);
    sourceId.setValue(image);
    crop[0] = side / image.width;
    crop[1] = side / image.height;
    cropId.setValue(crop);
    drawQuadWithShader(device, target, copyShader);
    const texture = /** @type {Texture} */ (target.colorBuffer);
    target.destroy();
    return texture;
};

// ----- Prints -----

// A print is a white card, with a photo on its front, which faces +Z. It's shaped like an instant
// camera's print, at twice the size: the photo is 16 cm square, and the card's border is thin at the
// sides, a little wider at the top, and widest at the bottom, where you'd hold it.
const PHOTO_SIZE = 0.16;
const SIDE = 0.009;
const TOP = 0.012;
const BOTTOM = 0.045;

const cardMaterial = new StandardMaterial();
cardMaterial.diffuse = new Color(0.92, 0.92, 0.9);
cardMaterial.update();

/**
 * @typedef {object} Print
 * @property {Entity} entity - The print, whose origin is the middle of its photo.
 * @property {StandardMaterial} material - The material of the photo.
 * @property {Texture} texture - The photo's texture.
 * @property {number} startScale - The scale it shrinks from, after it's taken.
 * @property {number} age - The time since it was taken, in seconds.
 */

/**
 * Creates a print of a photo.
 *
 * @param {Texture} texture - The photo's texture.
 * @returns {Print} The print.
 */
const createPrint = (texture) => {
    const entity = new Entity('Print');

    const card = new Entity('Card');
    card.addComponent('render', { type: 'box', material: cardMaterial });
    card.setLocalScale(PHOTO_SIZE + 2 * SIDE, PHOTO_SIZE + TOP + BOTTOM, 0.002);
    card.setLocalPosition(0, (TOP - BOTTOM) / 2, 0);
    entity.addChild(card);

    // the photo shows the image as it was, unaffected by light and tone mapping
    const material = new StandardMaterial();
    material.useLighting = false;
    material.useEnvironment = false;
    material.useTonemap = false;
    material.diffuse = Color.BLACK;
    material.emissive = Color.WHITE;
    material.emissiveMap = texture;
    material.update();

    // a plane faces +Y, so it's stood up to face +Z, just in front of the card
    const photo = new Entity('Photo');
    photo.addComponent('render', { type: 'plane', material });
    photo.setLocalEulerAngles(90, 0, 0);
    photo.setLocalScale(PHOTO_SIZE, 1, PHOTO_SIZE);
    photo.setLocalPosition(0, 0, 0.0015);
    entity.addChild(photo);

    app.root.addChild(entity);
    return { entity, material, texture, startScale: 1, age: Infinity };
};

/**
 * @param {Print} print - The print to destroy.
 */
const destroyPrint = (print) => {
    print.entity.destroy();
    print.material.destroy();
    print.texture.destroy();
};

// A photo hangs half a metre in front of where it was taken, facing back the way it was taken. As
// it's taken, it fills the middle of the view at that distance, lined up with what it shows, so that
// the moment seems to stop, and then it shrinks into a print. Taking more than 8 photos takes away
// the oldest.
const DISTANCE = 0.5;
const SHRINK_TIME = 0.6;
const FLASH_TIME = 0.3;
const MAX_PRINTS = 8;

/** @type {Print[]} */
const prints = [];

const middle = new Vec3();

/**
 * Hangs a photo where it was taken.
 *
 * @param {Texture} texture - The photo's texture.
 * @param {Vec3} position - Where the camera was.
 * @param {Quat} rotation - Which way the camera faced.
 * @param {Mat4} projection - The camera's projection, which tells how wide its view was.
 * @param {boolean} shrink - Whether it fills the view and shrinks, or is a print from the start.
 */
const hangPhoto = (texture, position, rotation, projection, shrink) => {
    const print = createPrint(texture);

    // the middle of the view at the distance, which is off the camera's axis when the view is off
    // center, as a phone's can be
    const m = projection.data;
    middle.set((DISTANCE * m[8]) / m[0], (DISTANCE * m[9]) / m[5], -DISTANCE);
    rotation.transformVector(middle, middle).add(position);
    print.entity.setPosition(middle);
    print.entity.setRotation(rotation);

    // the photo starts as wide as the view's shorter side, which its middle square spans
    if (shrink) {
        print.startScale = (2 * DISTANCE) / Math.max(m[0], m[5]) / PHOTO_SIZE;
        print.age = 0;
    }

    prints.push(print);
    if (prints.length > MAX_PRINTS) {
        destroyPrint(/** @type {Print} */ (prints.shift()));
    }
};

const clearPrints = () => {
    for (const print of prints) destroyPrint(print);
    prints.length = 0;
};

// A new print flashes as it shrinks
app.on('update', (/** @type {number} */ dt) => {
    for (const print of prints) {
        if (print.age >= SHRINK_TIME) continue;
        print.age += dt;
        const t = Math.min(1, print.age / SHRINK_TIME);
        const ease = 1 - (1 - t) ** 3;
        const scale = print.startScale + (1 - print.startScale) * ease;
        print.entity.setLocalScale(scale, scale, scale);
        print.material.emissiveIntensity = 1 + 2 * Math.max(0, 1 - print.age / FLASH_TIME);
        print.material.update();
    }
});

// ----- On the desktop -----

// Here, a second camera takes the photos: for a frame, it draws the Studio into the texture of a new
// photo, from where the photo is taken.
const shutter = new Entity('Shutter');
shutter.addComponent('camera', {
    nearClip: 0.05,
    farClip: 30,
    layers: camera.camera.layers
});
shutter.enabled = false;
app.root.addChild(shutter);

/**
 * @typedef {object} Shot
 * @property {Vec3} position - Where the photo is taken from.
 * @property {Quat} rotation - Which way it's taken.
 * @property {boolean} shrink - Whether it fills the view and shrinks once taken.
 */

/** @type {Shot[]} */
const shots = [];
/** @type {RenderTarget|null} */
let shooting = null;

app.on('update', () => {
    if (shooting || !shots.length) return;
    const shot = /** @type {Shot} */ (shots.shift());
    shutter.setPosition(shot.position);
    shutter.setRotation(shot.rotation);

    // it takes the middle square of your view, which spans its shorter side, as the field of view does
    shutter.camera.fov = camera.camera.fov;
    shooting = createPhotoTarget(Math.min(device.width, device.height), true);
    shutter.camera.renderTarget = shooting;
    shutter.enabled = true;

    // once the frame is drawn, the photo is taken
    app.once('postrender', () => {
        shutter.enabled = false;
        const target = /** @type {RenderTarget} */ (shooting);
        const texture = /** @type {Texture} */ (target.colorBuffer);
        target.destroy();
        shooting = null;
        hangPhoto(texture, shot.position, shot.rotation, shutter.camera.projectionMatrix, shot.shrink);
    });
});

// Three photos hang in the Studio from the start, taken from one spot as you turn from the bookshelf
// on the left to the slatted wall on the right
const startShots = () => {
    for (const yaw of [30, 0, -30]) {
        shots.push({
            position: new Vec3(0.3, 1.52, 2.1),
            rotation: new Quat().setFromEulerAngles(-4, yaw, 0),
            shrink: false
        });
    }
};
startShots();

// Click, or tap, to take a photo of your view. A drag looks around instead.
const DRAG_PIXELS = 8;
let downX = 0;
let downY = 0;
/**
 * @param {PointerEvent} event - The event.
 */
const onPointerDown = (event) => {
    downX = event.clientX;
    downY = event.clientY;
};
/**
 * @param {PointerEvent} event - The event.
 */
const onPointerUp = (event) => {
    if (app.xr.active || Math.hypot(event.clientX - downX, event.clientY - downY) > DRAG_PIXELS) return;
    shots.push({ position: camera.getPosition().clone(), rotation: camera.getRotation().clone(), shrink: true });
};
canvas.addEventListener('pointerdown', onPointerDown);
canvas.addEventListener('pointerup', onPointerUp);
app.on('destroy', () => {
    canvas.removeEventListener('pointerdown', onPointerDown);
    canvas.removeEventListener('pointerup', onPointerUp);
});

// ----- The hint -----

// In AR, a hint floats in front of you until you take a photo: a screen in world space whose units
// are millimetres, holding a text element, which faces +Z
const hint = new Entity('Hint');
hint.addComponent('screen', {
    referenceResolution: new Vec2(1000, 1000),
    screenSpace: false,
    scaleBlend: 1
});
hint.setLocalScale(0.001, 0.001, 0.001);
const hintText = new Entity('Text');
hintText.addComponent('element', {
    type: ELEMENTTYPE_TEXT,
    anchor: new Vec4(0.5, 0.5, 0.5, 0.5),
    pivot: new Vec2(0.5, 0.5),
    fontAsset: assets.font,
    fontSize: 26,
    alignment: new Vec2(0.5, 0.5),
    color: new Color(1, 1, 1),
    outlineColor: new Color(0.1, 0.1, 0.1),
    outlineThickness: 0.5,
    text: ''
});
hint.addChild(hintText);
app.root.addChild(hint);
hint.enabled = false;
const hintElement = /** @type {ElementComponent} */ (hintText.element);

const HINTS = {
    phone: 'Tap to take a photo.\nEach one stays where you took it.',
    headset: 'Pull the trigger or pinch to take a photo.\nEach one stays where you took it.',
    unavailable: "The browser doesn't give this page the\ncamera image, so it can't take photos"
};

let hinting = false;
let hintPlaced = false;
const ahead = new Vec3();
const away = new Vec3();
app.on('update', () => {
    // without the camera image, the hint says so, and stays
    const available = app.xr.views.availableColor;
    if (!app.xr.active || (!hinting && available)) {
        hint.enabled = false;
        return;
    }

    // it appears 1.2 m ahead of you, a little below your eyes, once the phone or the headset knows
    // where you are, upright and facing you
    if (!hintPlaced) {
        if (!app.xr.views.list.length) return;
        hintPlaced = true;
        const head = camera.getPosition();
        ahead.copy(camera.forward);
        ahead.y = 0;
        ahead.normalize().mulScalar(1.2).add(head);
        ahead.y -= 0.15;
        hint.setPosition(ahead);
        hint.lookAt(away.sub2(ahead, head).add(ahead), Vec3.UP);
    }
    hint.enabled = true;

    let text = HINTS.headset;
    if (!available) text = HINTS.unavailable;
    else if (app.xr.session?.interactionMode === 'screen-space') text = HINTS.phone;
    if (hintElement.text !== text) hintElement.text = text;
});

// ----- In AR -----

// Tap on a phone, or pull the trigger or pinch on a headset, to take a photo of what the camera
// sees. The page gets the camera image only where the browser gives it: it asks for it as AR starts.
// The photo is taken in the next update, where the image, the pose of the camera and its projection
// are all of the same frame.
let taking = false;
app.xr.input.on('select', () => {
    taking = true;
});
app.on('update', () => {
    if (!taking) return;
    taking = false;
    const view = app.xr.views.list[0];
    const image = view?.textureColor;
    if (!app.xr.views.availableColor || !image) return;
    hangPhoto(copyImage(image), camera.getPosition(), camera.getRotation(), view.projMat, true);
    hinting = false;
});

// ----- The session -----

const backdrop = camera.camera.clearColor.clone();
const transparent = new Color(0, 0, 0, 0);

if (app.xr.supported) {
    const available = () => app.xr.isAvailable(XRTYPE_AR);
    const update = () => {
        button.disabled = !available();
        message(
            available()
                ? 'In AR, tap, pull the trigger or pinch to take a photo of your room: it hangs in the air where you took it. Here, click to take one of the Studio.'
                : 'Immersive AR is not available. Open this page in the browser of an AR phone or headset. Here, click to take a photo of the Studio.'
        );
    };

    // a browser can find out that AR is available after the page loads, or later stop offering it
    app.xr.on(`available:${XRTYPE_AR}`, update);
    update();

    button.addEventListener('click', () => {
        if (!available()) return;
        camera.camera.startXr(XRTYPE_AR, XRSPACE_LOCALFLOOR, {
            // ask for the camera image
            cameraColor: true,
            callback: (err) => {
                if (err) message(`Immersive AR failed to start: ${err.message}`);
            }
        });
    });

    // In AR, your room takes the place of the Studio: it shows through wherever the clear color is
    // transparent. The photos of the Studio go, and the photos of your room belong to your room, so
    // they go with it.
    app.xr.on('start', () => {
        button.hidden = true;
        studio.enabled = false;
        camera.camera.clearColor = transparent;
        clearPrints();
        shots.length = 0;
        hinting = true;
        hintPlaced = false;
    });
    app.xr.on('end', () => {
        button.hidden = false;
        studio.enabled = true;
        camera.camera.clearColor = backdrop;
        clearPrints();
        startShots();
    });

    // Escape ends the session, where the browser lets the page see the key
    app.keyboard.on('keydown', (evt) => {
        if (evt.key === KEY_ESCAPE && app.xr.active) {
            app.xr.end();
        }
    });
} else {
    message('This browser does not support WebXR. Here, click to take a photo of the Studio.');
}
