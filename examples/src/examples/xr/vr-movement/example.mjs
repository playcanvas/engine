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
    TouchDevice,
    Vec2,
    Vec3,
    WireRenderer,
    XRHAND_LEFT,
    XRHAND_RIGHT,
    XRSPACE_LOCAL,
    XRTYPE_VR,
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

// renderer for the debug lines
const wire = new WireRenderer(app);

app.setCanvasFillMode(FILLMODE_FILL_WINDOW);
app.setCanvasResolution(RESOLUTION_AUTO);

// Ensure canvas is resized when window changes size
const resize = () => app.resizeCanvas();
window.addEventListener('resize', resize);
app.on('destroy', () => {
    window.removeEventListener('resize', resize);
});

app.start();

// Create camera parent
const cameraParent = new Entity();
app.root.addChild(cameraParent);

// Create camera
const c = new Entity();
c.addComponent('camera', {
    clearColor: new Color(44 / 255, 62 / 255, 80 / 255),
    farClip: 10000
});
cameraParent.addChild(c);

const l = new Entity();
l.addComponent('light', {
    type: 'spot',
    range: 30
});
l.translate(0, 10, 0);
// a light shines along the negative z-axis of its entity, so it is turned to point down
l.setLocalEulerAngles(-90, 0, 0);
app.root.addChild(l);

/**
 * @param {number} x - The x coordinate.
 * @param {number} y - The y coordinate.
 * @param {number} z - The z coordinate.
 */
const createCube = (x, y, z) => {
    const cube = new Entity();
    cube.addComponent('render', {
        type: 'box',
        material: new StandardMaterial()
    });
    cube.setLocalScale(1, 1, 1);
    cube.translate(x, y, z);
    app.root.addChild(cube);
};

const controllers = [];
// Create controller box
const createController = (inputSource) => {
    const entity = new Entity();
    entity.addComponent('render', {
        type: 'box'
    });
    entity.setLocalScale(0.05, 0.05, 0.05);
    cameraParent.addChild(entity);
    // @ts-ignore engine-tsd
    entity.inputSource = inputSource;
    controllers.push(entity);

    // Destroy input source related entity
    // When input source is removed
    inputSource.on('remove', () => {
        controllers.splice(controllers.indexOf(entity), 1);
        entity.destroy();
    });
};

// Create a grid of cubes
const SIZE = 4;
for (let x = 0; x <= SIZE; x++) {
    for (let y = 0; y <= SIZE; y++) {
        createCube(2 * x - SIZE, -1.5, 2 * y - SIZE);
    }
}

if (app.xr.supported) {
    const activate = () => {
        if (app.xr.isAvailable(XRTYPE_VR)) {
            c.camera.startXr(XRTYPE_VR, XRSPACE_LOCAL, {
                callback: (err) => {
                    if (err) message(`Immersive VR failed to start: ${err.message}`);
                }
            });
        } else {
            message('Immersive VR is not available');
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

    // When new input source added
    app.xr.input.on('add', (inputSource) => {
        createController(inputSource);
    });

    message('Tap on screen to enter VR, use left thumbstick to move and right thumbstick to rotate');

    const movementSpeed = 1.5; // 1.5 m/s
    const rotateSpeed = 45;
    const rotateThreshold = 0.5;
    const rotateResetThreshold = 0.25;
    let lastRotateValue = 0;

    const tmpVec2A = new Vec2();
    const tmpVec2B = new Vec2();
    const tmpVec3A = new Vec3();
    const tmpVec3B = new Vec3();
    const lineColor = new Color(1, 1, 1);

    // Update position and rotation for each controller
    app.on('update', (dt) => {
        let i, inputSource;

        // First we update movement
        for (i = 0; i < controllers.length; i++) {
            inputSource = controllers[i].inputSource;

            // Should have gamepad
            if (!inputSource.gamepad) continue;

            // Left controller - for movement
            if (inputSource.handedness === XRHAND_LEFT) {
                // Set vector based on gamepad thumbstick axes values
                tmpVec2A.set(inputSource.gamepad.axes[2], inputSource.gamepad.axes[3]);

                // If there is input
                if (tmpVec2A.length()) {
                    tmpVec2A.normalize();

                    // We need to take in account camera facing
                    // So we figure out Yaw of camera
                    tmpVec2B.x = c.forward.x;
                    tmpVec2B.y = c.forward.z;
                    tmpVec2B.normalize();

                    const rad = Math.atan2(tmpVec2B.x, tmpVec2B.y) - Math.PI / 2;
                    // And rotate our movement vector based on camera yaw
                    const t = tmpVec2A.x * Math.sin(rad) - tmpVec2A.y * Math.cos(rad);
                    tmpVec2A.y = tmpVec2A.y * Math.sin(rad) + tmpVec2A.x * Math.cos(rad);
                    tmpVec2A.x = t;

                    // Set movement speed
                    tmpVec2A.mulScalar(movementSpeed * dt);
                    // Move camera parent based on calculated movement vector
                    cameraParent.translate(tmpVec2A.x, 0, tmpVec2A.y);
                }

                // Right controller - for rotation
            } else if (inputSource.handedness === XRHAND_RIGHT) {
                // Get rotation from thumbstick
                const rotate = -inputSource.gamepad.axes[2];

                // Each rotate should be done by moving thumbstick to the side enough
                // then thumbstick should be moved back close to neutral position
                // before it can be used again to rotate
                if (lastRotateValue > 0 && rotate < rotateResetThreshold) {
                    lastRotateValue = 0;
                } else if (lastRotateValue < 0 && rotate > -rotateResetThreshold) {
                    lastRotateValue = 0;
                }

                // If thumbstick is reset and moved enough to the side
                if (lastRotateValue === 0 && Math.abs(rotate) > rotateThreshold) {
                    lastRotateValue = Math.sign(rotate);

                    // We want to rotate relative to camera position
                    tmpVec3A.copy(c.getLocalPosition());
                    cameraParent.translateLocal(tmpVec3A);
                    cameraParent.rotateLocal(0, Math.sign(rotate) * rotateSpeed, 0);
                    cameraParent.translateLocal(tmpVec3A.mulScalar(-1));
                }
            }
        }

        // After movement and rotation is done
        // We update/render controllers
        for (i = 0; i < controllers.length; i++) {
            inputSource = controllers[i].inputSource;

            // Render controller ray
            tmpVec3A.copy(inputSource.getOrigin());
            tmpVec3B.copy(inputSource.getDirection());
            tmpVec3B.mulScalar(100).add(tmpVec3A);
            wire.color = lineColor;
            wire.line(tmpVec3A, tmpVec3B);

            // Render controller
            if (inputSource.grip) {
                // Some controllers can be gripped
                controllers[i].render.enabled = true;
                controllers[i].setLocalPosition(inputSource.getLocalPosition());
                controllers[i].setLocalRotation(inputSource.getLocalRotation());
            } else {
                // Some controllers cannot be gripped
                controllers[i].render.enabled = false;
            }
        }
    });
} else {
    message('WebXR is not supported');
}
