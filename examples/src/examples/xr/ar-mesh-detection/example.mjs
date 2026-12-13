import {
    AppBase,
    AppOptions,
    Asset,
    AssetListLoader,
    BLEND_ADDITIVEALPHA,
    CameraComponentSystem,
    Color,
    ContainerHandler,
    ELEMENTTYPE_TEXT,
    ElementComponentSystem,
    ElementInput,
    Entity,
    FILLMODE_FILL_WINDOW,
    FontHandler,
    KEY_ESCAPE,
    Keyboard,
    LightComponentSystem,
    Mat4,
    Mesh,
    MeshInstance,
    Mouse,
    PRIMITIVE_LINES,
    PRIMITIVE_TRIANGLES,
    RESOLUTION_AUTO,
    RenderComponentSystem,
    ScreenComponentSystem,
    StandardMaterial,
    TextureHandler,
    TouchDevice,
    Vec2,
    Vec3,
    WireRenderer,
    XRSPACE_LOCALFLOOR,
    XRTYPE_AR,
    XrManager,
    calculateNormals,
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

const assets = {
    font: new Asset('font', 'font', { url: './assets/fonts/roboto-regular.json' })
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
createOptions.elementInput = new ElementInput(canvas);

createOptions.componentSystems = [
    RenderComponentSystem,
    CameraComponentSystem,
    LightComponentSystem,
    ScreenComponentSystem,
    ElementComponentSystem
];
createOptions.resourceHandlers = [TextureHandler, FontHandler, ContainerHandler];

const app = new AppBase(canvas);
app.init(createOptions);

// renderer for the debug lines
const wire = new WireRenderer(app);
wire.depthTest = false;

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
    type: 'omni',
    range: 20
});
camera.addChild(l);

if (app.xr.supported) {
    const activate = () => {
        if (app.xr.isAvailable(XRTYPE_AR)) {
            camera.camera.startXr(XRTYPE_AR, XRSPACE_LOCALFLOOR, {
                meshDetection: true,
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

    // Quest only shares room meshes once the space has been set up. If none arrive soon after the
    // session starts, start the space setup; otherwise squeezing a grip starts it, to set the room
    // up again. A session can start it only once.
    const roomCapture = () => {
        app.xr.initiateRoomCapture((err) => {
            if (err) console.log(err);
        });
    };
    let roomCaptureTimeout = null;

    app.xr.on('start', () => {
        message('Immersive AR session has started');

        // Delayed, as room capture fails on Quest 3 when it is started immediately
        roomCaptureTimeout = setTimeout(() => {
            roomCaptureTimeout = null;
            if (app.xr.active && app.xr.meshDetection.meshes.length === 0) {
                roomCapture();
            }
        }, 2000);
    });
    app.xr.on('end', () => {
        clearTimeout(roomCaptureTimeout);
        roomCaptureTimeout = null;
        message('Immersive AR session has ended');
    });
    app.xr.input.on('squeeze', () => {
        if (app.xr.active) roomCapture();
    });
    app.xr.on(`available:${XRTYPE_AR}`, (available) => {
        if (available) {
            if (app.xr.meshDetection.supported) {
                message(
                    'Touch screen to start AR session and look at the floor or walls. Squeeze a grip to set up the room again.'
                );
            } else {
                message('AR Mesh Detection is not supported');
            }
        } else {
            message('Immersive AR is unavailable');
        }
    });

    const entities = new Map();

    // Every mesh is drawn translucent, so the room stays visible. The mesh covering the whole room
    // can't be told apart by its label: Quest leaves it unlabelled rather than 'global mesh'.
    const material = new StandardMaterial();
    material.blendType = BLEND_ADDITIVEALPHA;
    material.opacity = 0.2;

    const materialWireframe = new StandardMaterial();
    materialWireframe.emissive = new Color(1, 1, 1);

    // Lines are costly on mobile GPUs: drawn as a wireframe, the room mesh on Quest 3 (about 140k
    // lines) drops the frame rate from 90 to below 60. Only small meshes, such as furniture, get one.
    const maxWireframeTriangles = 5000;

    // Fills a solid mesh, and a wireframe mesh if there is one, with the geometry of an XrMesh
    const updateMesh = (xrMesh, mesh, meshWireframe) => {
        const src = xrMesh.indices;
        const normals = calculateNormals(xrMesh.vertices, src);

        mesh.clear(true, false);
        mesh.setPositions(xrMesh.vertices);
        mesh.setNormals(normals);
        mesh.setIndices(src);
        mesh.update(PRIMITIVE_TRIANGLES);

        if (!meshWireframe) return;

        // Three lines per triangle. 32-bit, as room meshes can have more than 65535 vertices; the
        // mesh still uses 16-bit indices when the vertex count allows.
        const indices = new Uint32Array(src.length * 2);
        for (let i = 0, j = 0; i < src.length; i += 3, j += 6) {
            const a = src[i];
            const b = src[i + 1];
            const c = src[i + 2];
            indices[j + 0] = a;
            indices[j + 1] = b;
            indices[j + 2] = b;
            indices[j + 3] = c;
            indices[j + 4] = c;
            indices[j + 5] = a;
        }

        meshWireframe.clear(true, false);
        meshWireframe.setPositions(xrMesh.vertices);
        meshWireframe.setNormals(normals); // the lit material needs normals
        meshWireframe.setIndices(indices);
        meshWireframe.update(PRIMITIVE_LINES);
    };

    // Create entities for each XrMesh as they are added
    app.xr.meshDetection.on('add', (xrMesh) => {
        const mesh = new Mesh(app.graphicsDevice);
        const meshWireframe = xrMesh.indices.length / 3 <= maxWireframeTriangles ? new Mesh(app.graphicsDevice) : null;
        updateMesh(xrMesh, mesh, meshWireframe);

        const meshInstances = [new MeshInstance(mesh, material)];
        if (meshWireframe) {
            meshInstances.push(new MeshInstance(meshWireframe, materialWireframe));
        }

        // The runtime can refine a mesh while the session runs
        xrMesh.on('change', () => {
            updateMesh(xrMesh, mesh, meshWireframe);
        });

        // Entity
        const entity = /** @type {Entity & { label?: Entity }} */ (new Entity());
        entity.addComponent('render', {
            meshInstances
        });
        app.root.addChild(entity);
        entities.set(xrMesh, entity);

        // Label
        const label = new Entity();
        label.setLocalPosition(0, 0, 0);
        label.addComponent('element', {
            pivot: new Vec2(0.5, 0.5),
            fontAsset: assets.font.id,
            fontSize: 0.05,
            text: xrMesh.label,
            width: 1,
            height: 0.1,
            color: new Color(1, 0, 0),
            type: ELEMENTTYPE_TEXT
        });
        entity.addChild(label);
        label.setLocalPosition(0, 0, 0.05);
        entity.label = label;

        // Transform
        entity.setPosition(xrMesh.getPosition());
        entity.setRotation(xrMesh.getRotation());
    });

    // When XrMesh is removed, destroy related entity
    app.xr.meshDetection.on('remove', (xrMesh) => {
        const entity = entities.get(xrMesh);
        if (entity) {
            entity.destroy();
            entities.delete(xrMesh);
        }
    });

    const vec3A = new Vec3();
    const vec3B = new Vec3();
    const vec3C = new Vec3();
    const transform = new Mat4();

    app.on('update', () => {
        if (app.xr.active && app.xr.meshDetection.supported) {
            // Iterate through each XrMesh
            for (let i = 0; i < app.xr.meshDetection.meshes.length; i++) {
                const mesh = app.xr.meshDetection.meshes[i];

                const entity = entities.get(mesh);
                if (entity) {
                    // Update entity transforms based on XrMesh
                    entity.setPosition(mesh.getPosition());
                    entity.setRotation(mesh.getRotation());

                    // Make sure label is looking at the camera
                    entity.label.lookAt(camera.getPosition());
                    entity.label.rotateLocal(0, 180, 0);
                }

                // Render XrMesh gizmo axes
                transform.setTRS(mesh.getPosition(), mesh.getRotation(), Vec3.ONE);
                vec3A.set(0.2, 0, 0);
                vec3B.set(0, 0.2, 0);
                vec3C.set(0, 0, 0.2);
                transform.transformPoint(vec3A, vec3A);
                transform.transformPoint(vec3B, vec3B);
                transform.transformPoint(vec3C, vec3C);
                wire.color = Color.RED;
                wire.line(mesh.getPosition(), vec3A);
                wire.color = Color.GREEN;
                wire.line(mesh.getPosition(), vec3B);
                wire.color = Color.BLUE;
                wire.line(mesh.getPosition(), vec3C);
            }
        }
    });

    if (!app.xr.isAvailable(XRTYPE_AR)) {
        message('Immersive AR is not available');
    } else if (!app.xr.meshDetection.supported) {
        message('AR Mesh Detection is not available');
    } else {
        message(
            'Touch screen to start AR session and look at the floor or walls. Squeeze a grip to set up the room again.'
        );
    }
} else {
    message('WebXR is not supported');
}
