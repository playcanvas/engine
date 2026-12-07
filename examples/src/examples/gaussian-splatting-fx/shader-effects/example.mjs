// @config
//
// This example demonstrates shader effects for gaussian splats.

import {
    AppBase,
    AppOptions,
    Asset,
    AssetListLoader,
    Color,
    DEVICETYPE_NULL,
    Entity,
    FILLMODE_FILL_WINDOW,
    GSPLAT_RENDERER_AUTO,
    LightComponentSystem,
    Mouse,
    NullGraphicsDevice,
    Quat,
    RESOLUTION_AUTO,
    RenderComponentSystem,
    ScriptComponentSystem,
    ScriptHandler,
    TouchDevice,
    Vec2,
    Vec3,
    createGraphicsDevice,
    featureGltfAssets,
    featureGsplat,
    featureTextureAssets
} from 'playcanvas';
import { CameraControls } from 'playcanvas/scripts/esm/camera-controls.mjs';
import { GSplatBoxShaderEffect } from 'playcanvas/scripts/esm/gsplat/shader-effect-box.mjs';

import { data, deviceType } from 'examples/context';

const canvas = /** @type {HTMLCanvasElement} */ (document.getElementById('application-canvas'));
window.focus();

const gfxOptions = {
    deviceTypes: [deviceType],

    // Disable antialiasing as gaussian splats do not benefit from it and it's expensive
    antialias: false
};

const device =
    deviceType === DEVICETYPE_NULL ? new NullGraphicsDevice(canvas) : await createGraphicsDevice(canvas, gfxOptions);
device.maxPixelRatio = Math.min(window.devicePixelRatio, 2);

const createOptions = new AppOptions();
createOptions.graphicsDevice = device;
createOptions.mouse = new Mouse(document.body);
createOptions.touch = new TouchDevice(document.body);

createOptions.features = [featureTextureAssets, featureGltfAssets, featureGsplat];

createOptions.componentSystems = [RenderComponentSystem, LightComponentSystem, ScriptComponentSystem];
createOptions.resourceHandlers = [ScriptHandler];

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
    hotel: new Asset('gsplat', 'gsplat', { url: './assets/splats/hotel-culpture.compressed.ply' })
};

await new Promise((resolve) => {
    new AssetListLoader(Object.values(assets), app.assets).load(resolve);
});

app.start();

// Effect configurations
const effectConfigs = {
    reveal: {
        aabbMin: new Vec3(-1, -1.6, -1),
        aabbMax: new Vec3(1, 2, 1),
        direction: new Vec3(0, 1, 0), // bottom to top
        duration: 1.0,
        visibleStart: false,
        visibleEnd: true,
        interval: 0.1,
        baseTint: new Color(1, 1, 1), // white (no base tint)
        edgeTint: new Color(5, 0, 0), // red
        tint: new Color(1, 1, 1) // white
    },
    hide: {
        aabbMin: new Vec3(-1, -1.6, -1),
        aabbMax: new Vec3(1, 2, 1),
        direction: new Vec3(0, -1, 0), // top to bottom
        duration: 1.0,
        visibleStart: true,
        visibleEnd: false,
        interval: 0.1,
        baseTint: new Color(1, 1, 1), // white (no base tint)
        edgeTint: new Color(5, 0, 0), // red
        tint: new Color(1, 1, 1) // white
    },
    tint: {
        aabbMin: new Vec3(-1, -1.6, -1),
        aabbMax: new Vec3(1, 2, 1),
        direction: new Vec3(1, 0, 0), // left to right
        duration: 2.0,
        visibleStart: true,
        visibleEnd: true,
        interval: 0.05,
        baseTint: new Color(1, 1, 1), // white (no base tint)
        edgeTint: new Color(5, 0, 0), // red
        tint: new Color(1, 1, 0) // yellow
    },
    untint: {
        aabbMin: new Vec3(-1, -1.6, -1),
        aabbMax: new Vec3(1, 2, 1),
        direction: new Vec3(-1, 0, 0), // right to left (reverse of tint)
        duration: 2.0,
        visibleStart: true,
        visibleEnd: true,
        interval: 0.05,
        invertTint: true, // apply tint ahead instead of behind
        baseTint: new Color(1, 1, 1), // white (target/original state)
        edgeTint: new Color(5, 0, 0), // red
        tint: new Color(1, 1, 0) // yellow (applied ahead to preserve)
    },
    roomReveal: {
        aabbMin: new Vec3(-50, -5, -50),
        aabbMax: new Vec3(50, 5, 50),
        direction: new Vec3(0, 1, 0), // bottom to top
        duration: 1.0,
        visibleStart: false,
        visibleEnd: true,
        interval: 0.1,
        baseTint: new Color(1, 1, 1), // white (no base tint)
        edgeTint: new Color(5, 5, 0), // bright yellow
        tint: new Color(1, 1, 1) // white
    },
    roomHide: {
        aabbMin: new Vec3(-50, -5, -50),
        aabbMax: new Vec3(50, 5, 50),
        direction: new Vec3(0, -1, 0), // top to bottom
        duration: 1.0,
        visibleStart: true,
        visibleEnd: false,
        interval: 0.1,
        baseTint: new Color(1, 1, 1), // white (no base tint)
        edgeTint: new Color(5, 5, 0), // bright yellow
        tint: new Color(1, 1, 1) // white
    },
    roomTint: {
        aabbMin: new Vec3(-50, -5, -50),
        aabbMax: new Vec3(50, 5, 50),
        direction: new Vec3(1, 0, 0), // left to right
        duration: 2.0,
        visibleStart: true,
        visibleEnd: true,
        interval: 0.05,
        baseTint: new Color(1, 1, 1), // white (no base tint)
        edgeTint: new Color(5, 5, 0), // bright yellow
        tint: new Color(0, 1, 1) // cyan
    },
    roomUntint: {
        aabbMin: new Vec3(-50, -5, -50),
        aabbMax: new Vec3(50, 5, 50),
        direction: new Vec3(-1, 0, 0), // right to left (reverse of tint)
        duration: 2.0,
        visibleStart: true,
        visibleEnd: true,
        interval: 0.05,
        invertTint: true, // apply tint ahead instead of behind
        baseTint: new Color(1, 1, 1), // white (target/original state)
        edgeTint: new Color(5, 5, 0), // bright yellow
        tint: new Color(0, 1, 1) // cyan (applied ahead to preserve)
    }
};

data.on('renderer:set', () => {
    app.scene.gsplat.renderer = data.get('renderer');
    const current = app.scene.gsplat.currentRenderer;
    if (current !== data.get('renderer')) {
        setTimeout(() => data.set('renderer', current), 0);
    }
});

// Order in which the Prev / Next buttons and auto cycling step through the effects
const effects = ['hide', 'reveal', 'tint', 'untint', 'roomHide', 'roomReveal', 'roomTint', 'roomUntint'];

// Seconds to hold the result of an effect before auto cycling moves on to the next one
const autoCycleHold = 1;

// Default to enabled
data.set('renderer', GSPLAT_RENDERER_AUTO);
data.set('enabled', true);
data.set('autoCycle', true);
data.set('effect', 'hide');

// Create hotel gsplat
const hotel = new Entity('hotel');
hotel.addComponent('gsplat', {
    asset: assets.hotel
});
hotel.setLocalEulerAngles(180, 0, 0);
app.root.addChild(hotel);

// Add script component to the hotel entity
hotel.addComponent('script');

// Helper function to create box script with configured attributes
const createBoxScript = () => {
    const script = hotel.script?.create(GSplatBoxShaderEffect);
    return script;
};

// Helper function to apply effect configuration to script
/**
 * @param {any} script - The box effect script instance
 * @param {any} config - The effect configuration object
 */
const applyEffectConfig = (script, config) => {
    if (!script) return;

    script.aabbMin.copy(config.aabbMin);
    script.aabbMax.copy(config.aabbMax);
    script.direction.copy(config.direction);
    script.duration = config.duration;
    script.visibleStart = config.visibleStart;
    script.visibleEnd = config.visibleEnd;
    script.interval = config.interval;
    script.invertTint = config.invertTint || false;
    script.baseTint.copy(config.baseTint);
    script.edgeTint.copy(config.edgeTint);
    script.tint.copy(config.tint);
};

// Create the box effect script
const boxScript = createBoxScript();

// Apply initial configuration
const initialEffect = data.get('effect');
applyEffectConfig(boxScript, effectConfigs[/** @type {keyof typeof effectConfigs} */ (initialEffect)]);

// Handle effect changes
data.on('effect:set', () => {
    const effect = data.get('effect');
    const config = effectConfigs[/** @type {keyof typeof effectConfigs} */ (effect)];

    if (boxScript && config) {
        // Apply new configuration
        applyEffectConfig(boxScript, config);

        // Reset effectTime by disabling and re-enabling
        boxScript.enabled = false;
        boxScript.enabled = true;
    }
});

// Restart button - reset current effect
data.on('restart', () => {
    if (boxScript) {
        boxScript.enabled = false;
        boxScript.enabled = true;
    }
});

// Prev button - cycle to previous effect
data.on('prev', () => {
    const currentEffect = data.get('effect');
    const currentIndex = effects.indexOf(currentEffect);
    const prevIndex = (currentIndex - 1 + effects.length) % effects.length;
    data.set('effect', effects[prevIndex]);
});

// Next button - cycle to next effect
data.on('next', () => {
    const currentEffect = data.get('effect');
    const currentIndex = effects.indexOf(currentEffect);
    const nextIndex = (currentIndex + 1) % effects.length;
    data.set('effect', effects[nextIndex]);
});

// Handle enable/disable toggle
data.on('enabled:set', () => {
    const enabled = data.get('enabled');
    if (boxScript) {
        boxScript.enabled = enabled;
    }
});

// Auto cycle - move to the next effect once the current one has finished and been held
app.on('update', () => {
    if (!data.get('autoCycle') || !boxScript?.enabled) return;

    const config = effectConfigs[/** @type {keyof typeof effectConfigs} */ (data.get('effect'))];
    if (boxScript.effectTime >= config.duration + 2 * config.interval + autoCycleHold) {
        data.emit('next');
    }
});

// Create an Entity with a camera component
const camera = new Entity();
camera.addComponent('camera', {
    clearColor: Color.BLACK,
    fov: 80
});
camera.setLocalPosition(3, 1, 0.5);

// Add camera controls
camera.addComponent('script');
const cameraControls = /** @type {CameraControls} */ (
    camera.script?.create(CameraControls, {
        properties: {
            enableFly: false,
            focusPoint: new Vec3(0, -0.009, 0.034),
            pitchRange: new Vec2(-90, 90),
            zoomRange: new Vec2(0.01, 2)
        }
    })
);
app.root.addChild(camera);

// Auto-rotate camera when idle
let autoRotateEnabled = true;
let lastInteractionTime = 0;
const autoRotateDelay = 2; // seconds of inactivity before auto-rotate resumes
const autoRotateSpeed = 10; // degrees per second
const autoRotation = new Quat();
const autoRotateFocus = new Vec3();
const autoRotateOffset = new Vec3();

// Detect user interaction (click/touch only, not mouse movement)
const onUserInteraction = () => {
    autoRotateEnabled = false;
    lastInteractionTime = Date.now();
};

// Listen for click and touch events only
if (app.mouse) {
    app.mouse.on('mousedown', onUserInteraction);
    app.mouse.on('mousewheel', onUserInteraction);
}
if (app.touch) {
    app.touch.on('touchstart', onUserInteraction);
}

// Auto-rotate update
app.on('update', (dt) => {
    // Re-enable auto-rotate after delay
    if (!autoRotateEnabled && (Date.now() - lastInteractionTime) / 1000 > autoRotateDelay) {
        autoRotateEnabled = true;
    }

    // Apply auto-rotation
    if (autoRotateEnabled) {
        autoRotateFocus.copy(cameraControls.focusPoint);
        autoRotateOffset.sub2(camera.getPosition(), autoRotateFocus);
        autoRotation.setFromEulerAngles(0, autoRotateSpeed * dt, 0).transformVector(autoRotateOffset, autoRotateOffset);
        camera.setPosition(autoRotateOffset.add(autoRotateFocus));
        cameraControls.focusPoint = autoRotateFocus;
    }
});
