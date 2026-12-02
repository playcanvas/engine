import {
    AppBase,
    AppOptions,
    CameraComponentSystem,
    Color,
    ContainerHandler,
    Entity,
    FILLMODE_FILL_WINDOW,
    KEY_ESCAPE,
    Keyboard,
    LightComponentSystem,
    Mouse,
    Quat,
    RESOLUTION_AUTO,
    RenderComponentSystem,
    TextureHandler,
    TouchDevice,
    Vec3,
    XRSPACE_LOCALFLOOR,
    XRTARGETRAY_POINTER,
    XRTARGETRAY_SCREEN,
    XRTRACKABLE_MESH,
    XRTRACKABLE_PLANE,
    XRTRACKABLE_POINT,
    XRTYPE_AR,
    XrManager,
    createGraphicsDevice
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

const device = await createGraphicsDevice(canvas, gfxOptions);
device.maxPixelRatio = window.devicePixelRatio;

const createOptions = new AppOptions();
createOptions.graphicsDevice = device;
createOptions.mouse = new Mouse(canvas);
createOptions.touch = new TouchDevice(canvas);
createOptions.keyboard = new Keyboard(window);
createOptions.xr = XrManager;

createOptions.componentSystems = [RenderComponentSystem, CameraComponentSystem, LightComponentSystem];
createOptions.resourceHandlers = [TextureHandler, ContainerHandler];

const app = new AppBase(canvas);
app.init(createOptions);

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
app.root.addChild(l);

const target = new Entity();
target.addComponent('render', {
    type: 'cylinder'
});
target.setLocalScale(0.1, 0.01, 0.1);
app.root.addChild(target);

const cone = new Entity();
cone.addComponent('render', {
    type: 'cone'
});
cone.setLocalScale(0.1, 0.1, 0.1);

/**
 * Places a cone on a new anchor.
 *
 * @param {Error|null} err - The error if the anchor failed to be created.
 * @param {import('playcanvas').XrAnchor|null} anchor - The new anchor.
 */
const onAnchorCreated = (err, anchor) => {
    if (err || !anchor) {
        message('Failed creating Anchor');
        return;
    }

    let entity = cone.clone();
    app.root.addChild(entity);
    entity.setPosition(anchor.getPosition());
    entity.setRotation(anchor.getRotation());
    entity.translateLocal(0, 0.05, 0);

    anchor.on('change', () => {
        entity.setPosition(anchor.getPosition());
        entity.setRotation(anchor.getRotation());
        entity.translateLocal(0, 0.05, 0);
    });

    anchor.once('destroy', () => {
        entity.destroy();
        entity = null;
    });
};

if (app.xr.supported) {
    const activate = () => {
        if (app.xr.isAvailable(XRTYPE_AR)) {
            c.camera.startXr(XRTYPE_AR, XRSPACE_LOCALFLOOR, {
                anchors: true,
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

    app.xr.hitTest.on('available', () => {
        if (!app.xr.hitTest.supported || !app.xr.anchors.supported) return;

        // Provide gaze-like way to create anchors
        // Best for mobile phones
        let anchorNext = false;

        app.xr.hitTest.start({
            entityTypes: [XRTRACKABLE_POINT, XRTRACKABLE_PLANE, XRTRACKABLE_MESH],
            callback: (err, hitTestSource) => {
                if (err) {
                    message('Failed to start AR hit test');
                    return;
                }

                hitTestSource.on('result', (position, rotation, inputSource, hitTestResult) => {
                    target.setPosition(position);
                    target.setRotation(rotation);

                    // A hit test result can only be anchored in the frame that produced it
                    if (anchorNext) {
                        anchorNext = false;
                        app.xr.anchors.create(hitTestResult, onAnchorCreated);
                    }
                });
            }
        });

        app.xr.input.on('select', (inputSource) => {
            if (inputSource.targetRayMode !== XRTARGETRAY_SCREEN) return;

            // Anchor the next hit test result
            anchorNext = true;
        });
    });

    app.xr.on('start', () => {
        message('Immersive AR session has started');
    });
    app.xr.on('end', () => {
        message('Immersive AR session has ended');
    });
    app.xr.on(`available:${XRTYPE_AR}`, (available) => {
        if (available) {
            if (!app.xr.hitTest.supported) {
                message('AR Hit Test is not supported');
            } else if (!app.xr.anchors.supported) {
                message('AR Anchors are not supported');
            } else {
                message('Touch screen to start AR session and look at the floor or walls');
            }
        } else {
            message('Immersive AR is unavailable');
        }
    });

    // Create hit test sources for all input sources
    if (app.xr.hitTest.supported && app.xr.anchors.supported) {
        app.xr.input.on('add', (inputSource) => {
            inputSource.hitTestStart({
                entityTypes: [XRTRACKABLE_POINT, XRTRACKABLE_PLANE],
                callback: (err, hitTestSource) => {
                    if (err) return;

                    let target = new Entity();
                    target.addComponent('render', {
                        type: 'cylinder'
                    });
                    target.setLocalScale(0.1, 0.01, 0.1);
                    app.root.addChild(target);

                    let anchorNext = false;
                    let hasResult = false;
                    const lastPosition = new Vec3();
                    const lastRotation = new Quat();

                    // Persistent input sources
                    if (inputSource.targetRayMode === XRTARGETRAY_POINTER) {
                        inputSource.on('select', () => {
                            // Anchor the next hit test result
                            anchorNext = true;
                        });
                    }

                    hitTestSource.on('result', (position, rotation, inputSource, hitTestResult) => {
                        target.setPosition(position);
                        target.setRotation(rotation);

                        // The position and rotation are reused, so copy them
                        lastPosition.copy(position);
                        lastRotation.copy(rotation);
                        hasResult = true;

                        // A hit test result can only be anchored in the frame that produced it
                        if (anchorNext) {
                            anchorNext = false;
                            app.xr.anchors.create(hitTestResult, onAnchorCreated);
                        }
                    });

                    hitTestSource.once('remove', () => {
                        target.destroy();
                        target = null;

                        // Mobile screen input source, which has no more hit test results, so
                        // anchor the last one's position and rotation
                        if (inputSource.targetRayMode === XRTARGETRAY_SCREEN && hasResult) {
                            app.xr.anchors.create(lastPosition, lastRotation, onAnchorCreated);
                        }
                    });
                }
            });
        });
    }

    if (!app.xr.isAvailable(XRTYPE_AR)) {
        message('Immersive AR is not available');
    } else if (!app.xr.hitTest.supported) {
        message('AR Hit Test is not supported');
    } else if (!app.xr.anchors.supported) {
        message('AR Anchors are not supported');
    } else {
        message('Touch screen to start AR session and look at the floor or walls');
    }
} else {
    message('WebXR is not supported');
}
