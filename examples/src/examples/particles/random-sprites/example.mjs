import {
    AppBase,
    AppOptions,
    Asset,
    AssetListLoader,
    Color,
    Curve,
    DEVICETYPE_NULL,
    EMITTERSHAPE_SPHERE,
    ElementComponentSystem,
    ElementInput,
    Entity,
    FILLMODE_FILL_WINDOW,
    LightComponentSystem,
    Mouse,
    NullGraphicsDevice,
    RESOLUTION_AUTO,
    RenderComponentSystem,
    ScreenComponentSystem,
    TextureHandler,
    TouchDevice,
    Vec2,
    Vec4,
    createGraphicsDevice,
    featureParticles
} from 'playcanvas';

import { deviceType } from 'examples/context';

const canvas = /** @type {HTMLCanvasElement} */ (document.getElementById('application-canvas'));
window.focus();

const assets = {
    particlesCoinsTexture: new Asset(
        'particlesCoinsTexture',
        'texture',
        {
            url: './assets/textures/particles-coins.png'
        },
        { srgb: true }
    ),
    particlesBonusTexture: new Asset(
        'particlesBonusTexture',
        'texture',
        {
            url: './assets/textures/particles-bonus.png'
        },
        { srgb: true }
    )
};

const gfxOptions = {
    deviceTypes: [deviceType]
};

const device = deviceType === DEVICETYPE_NULL ?
    new NullGraphicsDevice(canvas) :
    await createGraphicsDevice(canvas, gfxOptions);
device.maxPixelRatio = Math.min(window.devicePixelRatio, 2);

const createOptions = new AppOptions();
createOptions.graphicsDevice = device;
createOptions.mouse = new Mouse(document.body);
createOptions.touch = new TouchDevice(document.body);
createOptions.elementInput = new ElementInput(canvas);

createOptions.features = [featureParticles];

createOptions.componentSystems = [
    RenderComponentSystem,
    LightComponentSystem,
    ScreenComponentSystem,
    ElementComponentSystem
];
createOptions.resourceHandlers = [TextureHandler];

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

// Create an Entity with a camera component
const cameraEntity = new Entity();
cameraEntity.addComponent('camera', {
    clearColor: new Color(0.23, 0.5, 0.75)
});
cameraEntity.rotateLocal(0, 0, 0);
cameraEntity.translateLocal(0, 0, 20);

// Create a directional light
const lightDirEntity = new Entity();
lightDirEntity.addComponent('light', {
    type: 'directional',
    color: new Color(1, 1, 1),
    intensity: 1
});
lightDirEntity.setLocalEulerAngles(45, 0, 0);

// Create a screen to display the particle systems textures
const screenEntity = new Entity();
screenEntity.addComponent('screen', { resolution: new Vec2(640, 480), screenSpace: true });
screenEntity.screen.scaleMode = 'blend';
screenEntity.screen.referenceResolution = new Vec2(1280, 720);

// Create a panel to display the full particle textures
const panel = new Entity();
screenEntity.addChild(panel);
const panel2 = new Entity();
screenEntity.addChild(panel2);

// Add Entities into the scene hierarchy
app.root.addChild(cameraEntity);
app.root.addChild(lightDirEntity);
app.root.addChild(screenEntity);

// Create entity for first particle system
const particleEntity1 = new Entity();
app.root.addChild(particleEntity1);
particleEntity1.setLocalPosition(-3, 3, 0);

// Create entity for second particle system
const particleEntity2 = new Entity();
app.root.addChild(particleEntity2);
particleEntity2.setLocalPosition(3, 3, 0);

// Gradually make particles bigger
const scaleCurve = new Curve([0, 0.1, 1, 0.5]);

// Make particles fade in and out
const alphaCurve = new Curve([0, 0, 0.5, 1, 1, 0]);

/**
 * @param {Asset} asset - The asset.
 * @param {number} animTilesX - The anim tiles X coordinate.
 * @param {number} animTilesY - The anim tiles Y coordinate.
 * @returns {object} The particle system component options.
 */
const particleSystemConfiguration = (asset, animTilesX, animTilesY) => {
    return {
        numParticles: 32,
        lifetime: 2,
        rate: 0.2,
        colorMap: asset.resource,
        initialVelocity: 0.125,
        emitterShape: EMITTERSHAPE_SPHERE,
        emitterRadius: 2.0,
        animLoop: true,
        animTilesX: animTilesX,
        animTilesY: animTilesY,
        animSpeed: 4,
        autoPlay: true,
        alphaGraph: alphaCurve,
        scaleGraph: scaleCurve
    };
};

// Add particlesystem component to particle entity
particleEntity1.addComponent(
    'particlesystem',
    Object.assign(particleSystemConfiguration(assets.particlesCoinsTexture, 4, 6), {
        // Set the number of animations in the sprite sheet to 4
        animNumAnimations: 4,
        // Set the number of frames in each animation to 6
        animNumFrames: 6,
        // Set the particle system to randomly select a different animation for each particle
        randomizeAnimIndex: true
    })
);

// Display the full coin texture to the left of the panel
panel.addComponent('element', {
    anchor: new Vec4(0.5, 0.5, 0.5, 0.5),
    pivot: new Vec2(1.75, 1.0),
    width: 150,
    height: 225,
    type: 'image',
    textureAsset: assets.particlesCoinsTexture
});

// Add particlesystem component to particle entity
particleEntity2.addComponent(
    'particlesystem',
    Object.assign(particleSystemConfiguration(assets.particlesBonusTexture, 4, 2), {
        // Set the number of animations in the sprite sheet to 7
        animNumAnimations: 7,
        // Set the number of frames in each animation to 1
        animNumFrames: 1,
        // Set the particle system to randomly select a different animation for each particle
        randomizeAnimIndex: true
    })
);

// Display the full bonus item texture to the left of the panel
panel2.addComponent('element', {
    anchor: new Vec4(0.5, 0.5, 0.5, 0.5),
    pivot: new Vec2(-0.5, 1.0),
    width: 200,
    height: 100,
    type: 'image',
    textureAsset: assets.particlesBonusTexture
});

app.start();
