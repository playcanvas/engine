import {
    AppBase,
    AppOptions,
    Color,
    DEVICETYPE_NULL,
    Entity,
    FILLMODE_FILL_WINDOW,
    KEY_ESCAPE,
    Keyboard,
    Mouse,
    NullGraphicsDevice,
    RESOLUTION_AUTO,
    StandardMaterial,
    TextureRenderer,
    TouchDevice,
    XRSPACE_LOCALFLOOR,
    XRTYPE_AR,
    createGraphicsDevice,
    featureGltfAssets,
    featureLights,
    featureRender,
    featureTextureAssets,
    featureXr
} from 'playcanvas';

import { deviceType } from 'examples/context';

const canvas = /** @type {HTMLCanvasElement} */ (document.getElementById('application-canvas'));
window.focus();

/**
 * @param {string} msg - The message.
 */
const message = (msg) => {
    /** @type {HTMLDivElement} */
    let el = document.querySelector('.message');
    if (!el) {
        el = document.createElement('div');
        el.classList.add('message');
        el.style.position = 'absolute';
        el.style.bottom = '96px';
        el.style.right = '0';
        el.style.padding = '8px 16px';
        el.style.fontFamily = 'Helvetica, Arial, sans-serif';
        el.style.color = '#fff';
        el.style.backgroundColor = 'rgba(0, 0, 0, 0.5)';
        document.body.append(el);
    }
    el.textContent = msg;
};

const gfxOptions = {
    deviceTypes: [deviceType],
    alpha: true
};

const device =
    deviceType === DEVICETYPE_NULL ? new NullGraphicsDevice(canvas) : await createGraphicsDevice(canvas, gfxOptions);
device.maxPixelRatio = window.devicePixelRatio;

const createOptions = new AppOptions();
createOptions.graphicsDevice = device;
createOptions.mouse = new Mouse(canvas);
createOptions.touch = new TouchDevice(canvas);
createOptions.keyboard = new Keyboard(window);

createOptions.features = [featureTextureAssets, featureGltfAssets, featureLights, featureXr, featureRender];

const app = new AppBase(canvas);
app.init(createOptions);

const textures = new TextureRenderer(app);

app.setCanvasFillMode(FILLMODE_FILL_WINDOW);
app.setCanvasResolution(RESOLUTION_AUTO);

// Ensure canvas is resized when window changes size
const resize = () => app.resizeCanvas();
window.addEventListener('resize', resize);
app.on('destroy', () => {
    window.removeEventListener('resize', resize);
});

app.start();

// Create camera
const c = new Entity();
c.addComponent('camera', {
    clearColor: new Color(0, 0, 0, 0),
    farClip: 10000
});
app.root.addChild(c);

const l = new Entity();
l.addComponent('light', {
    type: 'spot',
    range: 30
});
l.translate(0, 10, 0);
// a light shines along the negative z-axis of its entity, so it is turned to point down
l.setLocalEulerAngles(-90, 0, 0);
app.root.addChild(l);

const material = new StandardMaterial();

/**
 * @param {number} x - The x coordinate.
 * @param {number} y - The y coordinate.
 * @param {number} z - The z coordinate.
 */
const createCube = (x, y, z) => {
    const cube = new Entity();
    cube.addComponent('render', {
        type: 'box'
    });
    cube.render.material = material;
    cube.setLocalScale(0.5, 0.5, 0.5);
    cube.translate(x * 0.5, y, z * 0.5);
    app.root.addChild(cube);
};

// Create a grid of cubes
const SIZE = 4;
for (let x = 0; x < SIZE; x++) {
    for (let y = 0; y < SIZE; y++) {
        createCube(2 * x - SIZE, 0.25, 2 * y - SIZE);
    }
}

if (app.xr.supported) {
    const activate = () => {
        if (app.xr.isAvailable(XRTYPE_AR)) {
            c.camera.startXr(XRTYPE_AR, XRSPACE_LOCALFLOOR, {
                cameraColor: true, // request access to camera color
                callback: (err) => {
                    if (err) message(`WebXR Immersive AR failed to start: ${err.message}`);
                }
            });
        } else {
            message('Immersive AR is not available');
        }
    };

    app.mouse.on('mousedown', () => {
        if (!app.xr.active) activate();
    });

    if (app.touch) {
        app.touch.on('touchend', (evt) => {
            if (!app.xr.active) {
                // If not in VR, activate
                activate();
            } else {
                // Otherwise reset camera
                c.camera.endXr();
            }

            evt.event.preventDefault();
            evt.event.stopPropagation();
        });
    }

    // End session by keyboard ESC
    app.keyboard.on('keydown', (evt) => {
        if (evt.key === KEY_ESCAPE && app.xr.active) {
            app.xr.end();
        }
    });

    // A device can support the camera API without granting camera access to a session (Quest
    // does this). The page isn't visible during an immersive session, so the outcome is shown
    // again when it ends.
    let colorGranted = false;

    app.xr.on('start', () => {
        colorGranted = app.xr.views.availableColor;
        message(colorGranted ? 'Immersive AR session has started' : 'Camera access was not granted for this session');
    });
    app.xr.on('end', () => {
        message(
            colorGranted
                ? 'Immersive AR session has ended'
                : 'Immersive AR session has ended. Camera access was not granted, so there was no camera image.'
        );
    });
    app.xr.on(`available:${XRTYPE_AR}`, (available) => {
        if (available) {
            if (!app.xr.views.supportedColor) {
                message('AR Camera Color is not supported');
            } else {
                message('Touch screen to start AR session');
            }
        } else {
            message('Immersive AR is not available');
        }
    });

    app.on('update', () => {
        // If camera color is available
        if (app.xr.views.availableColor) {
            for (let i = 0; i < app.xr.views.list.length; i++) {
                const view = app.xr.views.list[i];
                // Check if color texture is available
                if (!view.textureColor) {
                    continue;
                }

                // Apply camera color texture to material diffuse channel
                if (!material.diffuseMap) {
                    material.diffuseMap = view.textureColor;
                    material.update();
                }

                // Debug draw camera color texture on the screen
                textures.draw(view.textureColor, 0.5, 0.5, 0.5, 0.5);
            }
        }
    });

    app.xr.on('end', () => {
        if (!material.diffuseMap) return;

        // Clear camera color texture when XR session ends
        material.diffuseMap = null;
        material.update();
    });

    if (!app.xr.isAvailable(XRTYPE_AR)) {
        message('Immersive AR is not available');
    } else if (!app.xr.views.supportedColor) {
        message('AR Camera Color is not supported');
    } else {
        message('Touch screen to start AR session');
    }
} else {
    message('WebXR is not supported');
}
