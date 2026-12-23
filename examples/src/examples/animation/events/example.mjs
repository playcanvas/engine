import {
    AnimEvents,
    AppBase,
    AppOptions,
    Asset,
    AssetListLoader,
    CameraFrame,
    Color,
    DEVICETYPE_NULL,
    ElementInput,
    Entity,
    FILLMODE_FILL_WINDOW,
    ImageSky,
    Mouse,
    NullGraphicsDevice,
    RESOLUTION_AUTO,
    StandardMaterial,
    TEXTURETYPE_RGBP,
    TONEMAP_NEUTRAL,
    TouchDevice,
    Vec3,
    createGraphicsDevice,
    featureAnim,
    featureBackground,
    featureGltfAssets,
    featureLights,
    featureRender,
    featureTextureAssets
} from 'playcanvas';

import { deviceType } from 'examples/context';

const canvas = /** @type {HTMLCanvasElement} */ (document.getElementById('application-canvas'));
window.focus();

const assets = {
    model: new Asset('model', 'gltf', { url: './assets/models/bitmoji.glb' }),
    walkAnim: new Asset('walkAnim', 'gltf', { url: './assets/animations/bitmoji/walk.glb' }),
    helipad: new Asset(
        'helipad-env-atlas',
        'texture',
        { url: './assets/cubemaps/table-mountain-env-atlas.png' },
        { type: TEXTURETYPE_RGBP, mipmaps: false }
    )
};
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
createOptions.elementInput = new ElementInput(canvas);

createOptions.features = [
    featureTextureAssets,
    featureGltfAssets,
    featureAnim,
    featureLights,
    featureRender,
    featureBackground
];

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

await new Promise((resolve) => {
    new AssetListLoader(Object.values(assets), app.assets).load(resolve);
});

// Setup skydome
app.scene.exposure = 2;
const sky = new ImageSky({ envLighting: assets.helipad.resource });
app.scene.environment.sky = sky;
// make it darker
app.scene.environment.intensity = 0.4;
app.scene.background.sky = sky;
app.scene.background.intensity = 0.4;
app.scene.background.setBlurLevel(2);

// Create an Entity with a camera component
const cameraEntity = new Entity();
cameraEntity.addComponent('camera', {
    clearColor: new Color(0.1, 0.1, 0.1)
});
cameraEntity.translate(0, 1, 0);

// ------ Custom render passes set up ------

const cameraFrame = new CameraFrame(app, cameraEntity.camera);
cameraFrame.rendering.toneMapping = TONEMAP_NEUTRAL;
cameraFrame.rendering.samples = 4;
cameraFrame.bloom.intensity = 0.01;
cameraFrame.update();

// ------------------------------------------

app.root.addChild(cameraEntity);

const boxes = {};
/** @type {Entity[]} */
const highlightedBoxes = [];

// Create a floor made up of box models
for (let i = -5; i <= 5; i++) {
    for (let j = -5; j <= 5; j++) {
        const material = new StandardMaterial();
        material.diffuse = new Color(0.7, 0.7, 0.7);
        material.roughness = 0.7;
        material.metalness = 0.2;
        material.useMetalness = true;
        material.update();

        const box = new Entity();
        boxes[`${i}${j}`] = box;
        box.addComponent('render', {
            type: 'box',
            material: material
        });
        box.setPosition(i, -0.5, j);
        box.setLocalScale(0.95, 1, 0.95);
        app.root.addChild(box);
    }
}

/**
 * Light up a box at the given position with a random color using the emissive material property.
 *
 * @param {Vec3} pos - The position of the box to light up.
 */
const highlightBox = (pos) => {
    const i = Math.floor(pos.x + 0.5);
    const j = Math.floor(pos.z + 0.5);
    const colorVec = new Vec3(Math.random(), Math.random(), Math.random());
    colorVec.mulScalar(1 / colorVec.length());
    const material = boxes[`${i}${j}`].render.material;
    material.emissive = new Color(colorVec.x, colorVec.y, colorVec.z);
    material.emissiveIntensity = 50;
    highlightedBoxes.push(boxes[`${i}${j}`]);
};

// Create an entity from the loaded model using the render component
const modelEntity = assets.model.resource.instantiateRenderEntity({
    castShadows: true
});

// Add an anim component to the entity
modelEntity.addComponent('anim', {
    activate: true
});
modelEntity.setLocalPosition(-3, 0, 0);

const modelEntityParent = new Entity();
modelEntityParent.addChild(modelEntity);

app.root.addChild(modelEntityParent);

// Rotate the model in a circle around the center of the scene
app.on('update', (/** @type {number} */ dt) => {
    modelEntityParent.rotate(0, 13.8 * dt, 0);
});

const walkTrack = assets.walkAnim.resource.animations[0].resource;

// Add two anim events to the walk animation, one for each foot step. These events should occur just as each foot touches the ground
walkTrack.events = new AnimEvents([
    {
        time: walkTrack.duration * 0.1,
        name: 'foot_step',
        bone: 'R_foot0002_bind_JNT'
    },
    {
        time: walkTrack.duration * 0.6,
        name: 'foot_step',
        bone: 'L_foot0002_bind_JNT'
    }
]);

// Add the animation track to the anim component, with a defined speed
modelEntity.anim.assignAnimation('Walk', walkTrack, undefined, 0.62);

modelEntity.anim.on('foot_step', (event) => {
    // Highlight the box that is under the foot's bone position
    highlightBox(modelEntity.findByName(event.bone).getPosition());
});

app.on('update', () => {
    // On update, iterate over any currently highlighted boxes and reduce their emissive property
    highlightedBoxes.forEach((box) => {
        const material = /** @type {StandardMaterial} */ (box.render.material);
        material.emissiveIntensity *= 0.95;
        material.update();
    });
    // Remove old highlighted boxes from the update loop
    while (highlightedBoxes.length > 5) {
        highlightedBoxes.shift();
    }

    // Set the camera to follow the model
    const modelPosition = modelEntity.getPosition().clone();
    modelPosition.y = 0.5;
    cameraEntity.lookAt(modelPosition);
});
app.start();
