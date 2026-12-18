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
    XRSPACE_LOCALFLOOR,
    XRTARGETRAY_POINTER,
    XRTARGETRAY_SCREEN,
    XRTRACKABLE_MESH,
    XRTYPE_AR,
    createGraphicsDevice,
    featureDefaultMaterial,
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

createOptions.features = [
    featureTextureAssets,
    featureGltfAssets,
    featureLights,
    featureXr,
    featureRender,
    featureDefaultMaterial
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
});

app.start();

// Create camera
const camera = new Entity();
camera.addComponent('camera', {
    clearColor: new Color(0, 0, 0, 0),
    farClip: 10000
});
app.root.addChild(camera);

const l = new Entity();
l.addComponent('light', {
    type: 'spot',
    range: 30
});
l.translate(0, 10, 0);
// a light shines along the negative z-axis of its entity, so it is turned to point down
l.setLocalEulerAngles(-90, 0, 0);
app.root.addChild(l);

const cone = new Entity();
cone.addComponent('render', {
    type: 'cone'
});
cone.setLocalScale(0.1, 0.1, 0.1);

const materialStandard = new StandardMaterial();

const materialPersistent = new StandardMaterial();
materialPersistent.diffuse = new Color(0.5, 1, 0.5);

const createAnchor = (hitTestResult) => {
    app.xr.anchors.create(hitTestResult, (err, anchor) => {
        if (err) return message('Failed creating Anchor');
        if (!anchor) return message('Anchor has not been created');

        anchor.persist((err, _uuid) => {
            if (err) {
                message('Anchor failed to persist');
            }
        });
    });
};

if (app.xr.supported) {
    const activate = () => {
        if (app.xr.isAvailable(XRTYPE_AR)) {
            camera.camera.startXr(XRTYPE_AR, XRSPACE_LOCALFLOOR, {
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
                camera.camera.endXr();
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

    app.xr.anchors.on('available', () => {
        message('Anchors became available');

        // Restore all persistent anchors
        if (app.xr.anchors.persistence) {
            const uuids = app.xr.anchors.uuids;
            for (let i = 0; i < uuids.length; i++) {
                app.xr.anchors.restore(uuids[i]);
            }
        }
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
            } else if (!app.xr.anchors.persistence) {
                message('AR Anchors Persistence is not supported');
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
                entityTypes: [XRTRACKABLE_MESH],
                callback: (err, hitTestSource) => {
                    if (err) return;

                    let target = new Entity();
                    target.addComponent('render', {
                        type: 'cylinder'
                    });
                    target.setLocalScale(0.1, 0.01, 0.1);
                    app.root.addChild(target);

                    let lastHitTestResult = null;

                    // Persistent input sources
                    if (inputSource.targetRayMode === XRTARGETRAY_POINTER) {
                        inputSource.on('select', () => {
                            if (lastHitTestResult) createAnchor(lastHitTestResult);
                        });
                    }

                    hitTestSource.on('result', (position, rotation, inputSource, hitTestResult) => {
                        target.setPosition(position);
                        target.setRotation(rotation);
                        lastHitTestResult = hitTestResult;
                    });

                    hitTestSource.once('remove', () => {
                        target.destroy();
                        target = null;

                        // Mobile screen input source
                        if (inputSource.targetRayMode === XRTARGETRAY_SCREEN && lastHitTestResult) {
                            createAnchor(lastHitTestResult);
                        }

                        lastHitTestResult = null;
                    });
                }
            });
        });
    }

    if (app.xr.anchors.persistence) {
        app.on('update', () => {
            const inputSources = app.xr.input.inputSources;
            for (let i = 0; i < inputSources.length; i++) {
                const inputSource = inputSources[i];

                if (!inputSource.gamepad) continue;

                for (let b = 0; b < inputSource.gamepad.buttons.length; b++) {
                    if (!inputSource.gamepad.buttons[b].pressed) continue;

                    if (b === 0) continue;

                    // Clear all persistent anchors
                    const uuids = app.xr.anchors.uuids;
                    for (let a = 0; a < uuids.length; a++) {
                        app.xr.anchors.forget(uuids[a]);
                    }
                    return;
                }
            }
        });
    }

    // Create entity for anchors
    app.xr.anchors.on('add', (anchor) => {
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

        if (anchor.persistent) {
            entity.render.material = materialPersistent;
        }

        anchor.on('persist', () => {
            entity.render.material = materialPersistent;
        });

        anchor.on('forget', () => {
            entity.render.material = materialStandard;
        });

        anchor.once('destroy', () => {
            entity.destroy();
            entity = null;
        });
    });

    if (!app.xr.isAvailable(XRTYPE_AR)) {
        message('Immersive AR is not available');
    } else if (!app.xr.hitTest.supported) {
        message('AR Hit Test is not supported');
    } else if (!app.xr.anchors.supported) {
        message('AR Anchors are not supported');
    } else if (!app.xr.anchors.persistence) {
        message('AR Anchors Persistence is not supported');
    } else {
        message('Touch screen to start AR session and look at the floor or walls');
    }
} else {
    message('WebXR is not supported');
}
