// @config
//
// Shapes lit only by a sky: an image, a constant color, a gradient between two colors, spherical
// harmonics, or a sphere map. The front row is partly metal, which shows the reflections and some of
// the ambient light, and the back one is matte, which shows the ambient light only. The sky lighting
// the scene and the one drawn behind it have their own settings. The materials can also have an
// environment of their own, whose image is a different one. An image and a sphere map replace the
// reflections of the scene, and the other skies are reflected when the scene has none. The reflections
// of a sphere map turn with the camera, and it has no ambient light: a material takes it from the sky
// of the scene, or from the constant ambient light of the scene when that sky has none either.
//
// @flag HIDDEN
//
// @credit
// title: St. Peter's Square Night
// author: Poly Haven
// source: https://polyhaven.com/a/st_peters_square_night
// license: CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/)
//
// @credit
// title: Wide Street 02
// author: Poly Haven
// source: https://polyhaven.com/a/wide_street_02
// license: CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/)
//
// @credit
// title: Shanghai Riverside
// author: Poly Haven
// source: https://polyhaven.com/a/shanghai_riverside
// license: CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/)

import {
    AppBase,
    AppOptions,
    Asset,
    AssetListLoader,
    CapsuleGeometry,
    Color,
    ConeGeometry,
    ConstantSky,
    CylinderGeometry,
    DEVICETYPE_NULL,
    Entity,
    EnvLightingGenerator,
    Environment,
    FILLMODE_FILL_WINDOW,
    HemisphereSky,
    ImageSky,
    Mat4,
    Mesh,
    MeshInstance,
    Mouse,
    NullGraphicsDevice,
    OrientedBox,
    RESOLUTION_AUTO,
    RoundedBoxGeometry,
    SKYTYPE_DOME,
    SKYTYPE_INFINITE,
    ShSky,
    SphereGeometry,
    SphereMapSky,
    StandardMaterial,
    TONEMAP_NEUTRAL,
    TouchDevice,
    Vec2,
    Vec3,
    createGraphicsDevice,
    featureBackground,
    featureRender,
    featureScripts,
    featureTextureAssets
} from 'playcanvas';
import { CameraControls } from 'playcanvas/scripts/esm/camera-controls.mjs';

import { data, deviceType } from 'examples/context';

/**
 * @import { Background, Sky, Texture } from 'playcanvas'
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
createOptions.mouse = new Mouse(document.body);
createOptions.touch = new TouchDevice(document.body);

// The background is only needed to draw the sky, not to light the scene with it
createOptions.features = [featureTextureAssets, featureScripts, featureRender, featureBackground];

const app = new AppBase(canvas);
app.init(createOptions);

// Set the canvas to fill the window and automatically change resolution to be the same as the canvas size
app.setCanvasFillMode(FILLMODE_FILL_WINDOW);
app.setCanvasResolution(RESOLUTION_AUTO);

// Ensure canvas is resized when window changes size
const resize = () => app.resizeCanvas();
window.addEventListener('resize', resize);
app.on('destroy', () => {
    window.removeEventListener('resize', resize);
});

const assets = {
    square: new Asset('square', 'texture', { url: './assets/hdri/st-peters-square.hdr' }),
    street: new Asset('street', 'texture', { url: './assets/hdri/wide-street.hdr' }),
    sphereMap: new Asset(
        'sphere-map',
        'texture',
        { url: './assets/cubemaps/shanghai-riverside-spheremap.webp' },
        { srgb: true, anisotropy: 16 }
    )
};

await new Promise((resolve) => {
    new AssetListLoader(Object.values(assets), app.assets).load(resolve);
});

app.start();

// The ambient light of the image, as r, g, b of each of the 9 coefficients
const coefficients = [
    0.969, 0.944, 0.944, -0.388, -0.342, -0.32, 0.468, 0.457, 0.514, 0.593, 0.53, 0.512, -0.745, -0.715, -0.768, 0.546,
    0.493, 0.491, -0.352, -0.317, -0.314, 0.096, 0.098, 0.1, 0.136, 0.144, 0.156
];

// An image sky has a cubemap to draw and to reflect sharply, and the lighting generated from the image
const createImageSky = (/** @type {Texture} */ image) =>
    new ImageSky({
        envLighting: EnvLightingGenerator.createLighting(device, { source: image }),
        skyCubemap: EnvLightingGenerator.createSkyCubemap(image)
    });

// A sky of each type
const skies = {
    image: createImageSky(assets.square.resource),
    constant: new ConstantSky(),
    hemisphere: new HemisphereSky(),
    sh: new ShSky(coefficients),
    sphereMap: new SphereMapSky(assets.sphereMap.resource)
};

// The materials use another image, to be told apart from the one of the scene
const materialSkies = { ...skies, image: createImageSky(assets.street.resource) };

// The box a sky is projected onto, unless it is infinitely far away: its size, the middle of its floor,
// and the point the image was captured from, from -1 to 1 along each axis of the box
const box = {
    boxSize: [40, 24, 40],
    boxPosition: [0, 0, 0],
    center: [0, -0.8, 0]
};

data.set('data', {
    preset: 'image',
    color: [0.78, 0.82, 0.86],
    up: [0.68, 0.83, 1],
    down: [0.85, 0.72, 0.55],
    environment: {
        sky: 'image',
        intensity: 1,
        rotation: 256,
        projection: SKYTYPE_INFINITE,
        ...box
    },
    material: {
        // Without a sky of their own, the materials are lit by the scene
        sky: 'none',
        intensity: 1,
        rotation: 256,
        projection: SKYTYPE_INFINITE,
        ...box
    },
    background: {
        sky: 'image',
        intensity: 1,
        rotation: 256,
        blur: 0,
        fisheye: 0,

        // The image is projected onto a dome, for the shapes to stand on its ground
        projection: SKYTYPE_DOME,
        ...box
    }
});

// Not fully metal, which would show no ambient light
const createMetal = (/** @type {Color} */ color) => {
    const material = new StandardMaterial();
    material.diffuse = color;
    material.useMetalness = true;
    material.metalness = 0.6;
    material.roughness = 0.1;
    material.update();
    return material;
};

// Without specular, a material is lit by the ambient light only
const createMatte = (/** @type {Color} */ color) => {
    const material = new StandardMaterial();
    material.diffuse = color;
    material.update();
    return material;
};

// The shapes, each in both materials
const shapes = [
    { geometry: new RoundedBoxGeometry({ radius: 0.15 }), color: new Color(1, 0.77, 0.34) },
    {
        geometry: new ConeGeometry({ baseRadius: 0.5, height: 1.2, capSegments: 64 }),
        color: new Color(0.25, 0.45, 0.9)
    },
    { geometry: new SphereGeometry({ latitudeBands: 64, longitudeBands: 64 }), color: new Color(0.95, 0.94, 0.91) },
    { geometry: new CylinderGeometry({ capSegments: 64 }), color: new Color(0.85, 0.2, 0.25) },
    { geometry: new CapsuleGeometry({ radius: 0.4, height: 1.5, sides: 64 }), color: new Color(0.25, 0.7, 0.45) }
];

// Stand the shapes on the ground of the dome in two rows, the metal ones in front. The matte ones are
// further apart and moved to the side, to be seen between them.
const rows = [
    { createMaterial: createMetal, spacing: 1.7, offset: -0.25, z: 0 },
    { createMaterial: createMatte, spacing: 2.1, offset: 0.25, z: -2.2 }
];

// The environment all the materials share, used for what its sky provides, instead of the scene
const materialEnvironment = new Environment();

/** @type {StandardMaterial[]} */
const materials = [];
shapes.forEach(({ geometry, color }, index) => {
    const mesh = Mesh.fromGeometry(device, geometry);
    rows.forEach(({ createMaterial, spacing, offset, z }) => {
        const material = createMaterial(color);
        material.environment = materialEnvironment;
        materials.push(material);
        const entity = new Entity();
        entity.addComponent('render', { meshInstances: [new MeshInstance(mesh, material)] });
        entity.setLocalPosition((index - (shapes.length - 1) / 2 + offset) * spacing, -mesh.aabb.getMin().y, z);
        app.root.addChild(entity);
    });
});

// Create an entity with a camera component. It clears to a dark color, visible when no sky is drawn.
const camera = new Entity('camera');
camera.addComponent('camera', {
    clearColor: new Color(0.1, 0.1, 0.1),
    fov: 45,
    toneMapping: TONEMAP_NEUTRAL
});
camera.addComponent('script');
camera.setLocalPosition(0, 2.6, 9);
app.root.addChild(camera);

camera.script.create(CameraControls, {
    properties: {
        focusPoint: new Vec3(0, 1.4, 0),
        enableFly: false,
        pitchRange: new Vec2(-89, -5),
        zoomRange: new Vec2(2, 10)
    }
});

/**
 * Applies the settings the environment and the background have in common.
 *
 * @param {Environment | Background} target - The environment or the background.
 * @param {any} settings - Its settings in the controls.
 * @param {Record<string, Sky>} options - The skies to choose from.
 */
const applyCommon = (target, settings, options) => {
    target.sky = options[settings.sky] ?? null;
    target.intensity = settings.intensity;
    target.rotation.setFromEulerAngles(0, settings.rotation, 0);

    const halfExtents = new Vec3(settings.boxSize).mulScalar(0.5);
    const [x, y, z] = settings.boxPosition;
    target.projection = settings.projection;
    target.projectionBox = new OrientedBox(new Mat4().setTranslate(x, y + halfExtents.y, z), halfExtents);
    target.center = new Vec3(settings.center);
};

const applySettings = () => {
    const settings = data.get('data');

    // The colors of a sky are read each frame, so they are changed in place
    skies.constant.color.fromArray(settings.color);
    skies.hemisphere.up.fromArray(settings.up);
    skies.hemisphere.down.fromArray(settings.down);

    // The environment lights the scene, and the background is drawn behind it
    const { environment, background } = app.scene;
    applyCommon(environment, settings.environment, skies);
    applyCommon(background, settings.background, skies);
    background.blur = settings.background.blur;
    background.fisheye = settings.background.fisheye;

    // The environment of the materials is changed in place too, and is picked up when they update
    applyCommon(materialEnvironment, settings.material, materialSkies);

    // A sphere map provides no ambient light, so without a sky of their own, the materials take it from
    // the spherical harmonics, and still reflect the scene
    if (settings.environment.sky === 'sphereMap' && settings.material.sky === 'none') {
        materialEnvironment.sky = skies.sh;
    }
    materials.forEach((material) => material.update());
};
applySettings();

const settingsEvent = data.on('*:set', (/** @type {string} */ path, /** @type {any} */ value) => {
    // A preset lights the scene by a sky, and draws the same one
    if (path === 'data.preset') {
        data.set('data.environment.sky', value);
        data.set('data.background.sky', value);
    }
    applySettings();
});
app.on('destroy', () => {
    settingsEvent.unbind();
});
