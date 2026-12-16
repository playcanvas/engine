import { Debug } from '../../core/debug.js';
import { EventHandler } from '../../core/event-handler.js';
import { platform } from '../../core/platform.js';
import { warnInsecureContext } from '../../core/secure-context-warning.js';
import { Mat4 } from '../../core/math/mat4.js';
import { Quat } from '../../core/math/quat.js';
import { Vec2 } from '../../core/math/vec2.js';
import { Vec3 } from '../../core/math/vec3.js';
import { XRTYPE_INLINE, XRTYPE_VR, XRTYPE_AR, XRDEPTHSENSINGUSAGE_CPU, XRDEPTHSENSINGUSAGE_GPU, XRDEPTHSENSINGFORMAT_L8A8, XRDEPTHSENSINGFORMAT_R16U, XRDEPTHSENSINGFORMAT_F32 } from './constants.js';
import { XrDomOverlay } from './xr-dom-overlay.js';
import { XrHitTest } from './xr-hit-test.js';
import { XrImageTracking } from './xr-image-tracking.js';
import { XrInput } from './xr-input.js';
import { XrLightEstimation } from './xr-light-estimation.js';
import { XrPlaneDetection } from './xr-plane-detection.js';
import { XrAnchors } from './xr-anchors.js';
import { XrMeshDetection } from './xr-mesh-detection.js';
import { XrViews } from './xr-views.js';
import { XrBridge } from '../../platform/graphics/xr-bridge.js';
import { DEVICETYPE_WEBGPU } from '../../platform/graphics/constants.js';

/**
 * @import { AppBase } from '../app-base.js'
 * @import { CameraComponent } from '../components/camera/component.js'
 * @import { Entity } from '../entity.js'
 */

// camera properties derived from the projection of the XR views, reused to avoid allocations
const xrProperties = {
    aspectRatio: 1,
    farClip: 1000,
    fov: 90,
    horizontalFov: false,
    nearClip: 0.1
};

/**
 * @callback XrErrorCallback
 * Callback used by {@link XrManager#start} and {@link XrManager#end}.
 * @param {Error|null} err - The Error object or null if operation was successful.
 * @returns {void}
 */

/**
 * @callback XrRoomCaptureCallback
 * Callback used by {@link XrManager#initiateRoomCapture}.
 * @param {Error|null} err - The Error object or null if manual room capture was successful.
 * @returns {void}
 */

/**
 * XrManager provides a comprehensive interface for WebXR integration in PlayCanvas applications.
 * It manages the full lifecycle of XR sessions (VR/AR), handles device capabilities, and provides
 * access to various XR features through specialized subsystems.
 *
 * In order for XR to be available, ensure that your application is served over HTTPS or localhost.
 *
 * The {@link AppBase} class automatically creates an instance of this class and makes it available
 * as {@link AppBase#xr}.
 *
 * Ready-made XR building blocks ship under `playcanvas/scripts/esm/xr/`: `xr-session.mjs` for
 * session lifecycle and camera rig transforms, `xr-controllers.mjs` for WebXR controller and hand
 * models, `xr-navigation.mjs` for teleportation, smooth locomotion and turning,
 * `xr-manipulation.mjs` for two-handed drag, rotate and scale of the world, and `xr-menu.mjs` for
 * hand-tracked and controller-driven 3D menus.
 *
 * @category XR
 */
class XrManager extends EventHandler {
    /**
     * Fired when availability of the XR type is changed. This event is available in two
     * forms. They are as follows:
     *
     * 1. `available` - Fired when availability of any XR type is changed. The handler is passed
     * the session type that has changed availability and a boolean representing the availability.
     * 2. `available:[type]` - Fired when availability of specific XR type is changed. The handler
     * is passed a boolean representing the availability.
     *
     * @event
     * @example
     * app.xr.on('available', (type, available) => {
     *     console.log(`XR type ${type} is now ${available ? 'available' : 'unavailable'}`);
     * });
     * @example
     * app.xr.on(`available:${XRTYPE_VR}`, (available) => {
     *     console.log(`XR type VR is now ${available ? 'available' : 'unavailable'}`);
     * });
     */
    static EVENT_AVAILABLE = 'available';

    /**
     * Fired when XR session is started.
     *
     * @event
     * @example
     * app.xr.on('start', () => {
     *     // XR session has started
     * });
     */
    static EVENT_START = 'start';

    /**
     * Fired when XR session is ended. While the handlers run, {@link XrManager#camera},
     * {@link XrManager#type} and {@link XrManager#spaceType} still describe the session that has
     * ended, and they are reset once all handlers have run.
     *
     * @event
     * @example
     * app.xr.on('end', () => {
     *     // XR session has ended
     * });
     */
    static EVENT_END = 'end';

    /**
     * Fired when XR session is updated, providing relevant XRFrame object. The handler is passed
     * [XRFrame](https://developer.mozilla.org/en-US/docs/Web/API/XRFrame) object that can be used
     * for interfacing directly with WebXR APIs.
     *
     * @event
     * @example
     * app.xr.on('update', (frame) => {
     *     console.log('XR frame updated');
     * });
     */
    static EVENT_UPDATE = 'update';

    /**
     * Fired when XR session is failed to start or failed to check for session type support. The handler
     * is passed the [Error](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Error)
     * object related to failure of session start or check of session type support.
     *
     * @event
     * @example
     * app.xr.on('error', (error) => {
     *     console.error(error.message);
     * });
     */
    static EVENT_ERROR = 'error';

    /**
     * @type {AppBase}
     * @ignore
     */
    app;

    /**
     * @type {boolean}
     * @private
     */
    _supported = platform.browser && !!navigator.xr;

    /**
     * @type {Object<string, boolean>}
     * @private
     */
    _available = {};

    /**
     * Listener for the `devicechange` event of `navigator.xr`, which is removed on destroy.
     *
     * @type {Function|null}
     * @private
     */
    _onDeviceChange = null;

    /**
     * @type {string|null}
     * @private
     */
    _type = null;

    /**
     * @type {string|null}
     * @private
     */
    _spaceType = null;

    /**
     * @type {XRSession|null}
     * @private
     */
    _session = null;

    /**
     * True while a session requested by {@link XrManager#start} is pending.
     *
     * @type {boolean}
     * @private
     */
    _starting = false;

    /**
     * True from when the session starts to end, by {@link XrManager#end} or otherwise, until it has
     * ended, as it can present nothing new by then.
     *
     * @type {boolean}
     * @private
     */
    _ending = false;

    /**
     * Graphics-backend XR glue for the active session.
     *
     * @type {XrBridge|null}
     * @ignore
     */
    xrBridge = null;

    /**
     * Backend-specific XR binding for GPU camera/depth paths when available (for example WebGL
     * `XRWebGLBinding` or WebGPU `XRGPUBinding` when exposed by the user agent).
     *
     * @type {Object|null}
     */
    get graphicsBinding() {
        return this.xrBridge?.graphicsBinding ?? null;
    }

    /**
     * @type {XRReferenceSpace|null}
     * @ignore
     */
    _referenceSpace = null;

    /**
     * Provides access to DOM overlay capabilities.
     *
     * @type {XrDomOverlay}
     */
    domOverlay;

    /**
     * Provides the ability to perform hit tests on the representation of real world geometry
     * of the underlying AR system.
     *
     * @type {XrHitTest}
     */
    hitTest;

    /**
     * Provides access to image tracking capabilities.
     *
     * @type {XrImageTracking}
     */
    imageTracking;

    /**
     * Provides access to plane detection capabilities.
     *
     * @type {XrPlaneDetection}
     */
    planeDetection;

    /**
     * Provides access to mesh detection capabilities.
     *
     * @type {XrMeshDetection}
     */
    meshDetection;

    /**
     * Provides access to Input Sources.
     *
     * @type {XrInput}
     */
    input;

    /**
     * Provides access to light estimation capabilities.
     *
     * @type {XrLightEstimation}
     */
    lightEstimation;

    /**
     * Provides access to views and their capabilities.
     *
     * @type {XrViews}
     */
    views;

    /**
     * Provides access to Anchors.
     *
     * @type {XrAnchors}
     */
    anchors;

    /**
     * @type {CameraComponent|null}
     * @private
     */
    _camera = null;

    /** @private */
    _localPosition = new Vec3();

    /** @private */
    _localRotation = new Quat();

    /** @private */
    _depthNear = 0.1;

    /** @private */
    _depthFar = 1000;

    /**
     * @type {number[]|null}
     * @private
     */
    _supportedFrameRates = null;

    /** @private */
    _width = 0;

    /** @private */
    _height = 0;

    /**
     * Scratch for {@link XrBridge#getFramebufferSize}; avoids per-frame allocation.
     *
     * @type {Vec2}
     * @private
     */
    _framebufferSize = new Vec2();

    /** @private */
    _framebufferScaleFactor = 1.0;

    /**
     * Projection matrix of the first view, which the camera properties were last derived from.
     *
     * @type {Mat4}
     * @private
     */
    _xrPropertiesProjMat = new Mat4();

    /**
     * Create a new XrManager instance.
     *
     * @param {AppBase} app - The main application.
     * @ignore
     */
    constructor(app) {
        super();

        this.app = app;

        // Add all the supported session types
        this._available[XRTYPE_INLINE] = false;
        this._available[XRTYPE_VR] = false;
        this._available[XRTYPE_AR] = false;

        this.domOverlay = new XrDomOverlay(this);
        this.hitTest = new XrHitTest(this);
        this.imageTracking = new XrImageTracking(this);
        this.planeDetection = new XrPlaneDetection(this);
        this.meshDetection = new XrMeshDetection(this);
        this.input = new XrInput(this);
        this.lightEstimation = new XrLightEstimation(this);
        this.anchors = new XrAnchors(this);
        this.views = new XrViews(this);

        // TODO
        // 1. HMD class with its params
        // 2. Space class
        // 3. Controllers class

        if (this._supported && XrManager._allowsSpatialTracking()) {
            this._onDeviceChange = () => {
                this._deviceAvailabilityCheck();
            };
            navigator.xr.addEventListener('devicechange', this._onDeviceChange);
            this._deviceAvailabilityCheck();
        }
    }

    /**
     * The startup availability probe calls {@link navigator.xr.isSessionSupported}, which the
     * browser blocks - logging a `xr-spatial-tracking is not allowed in this document` permissions
     * policy violation - when the `xr-spatial-tracking` feature is disallowed for the document (for
     * example when the app runs in an iframe without `allow="xr-spatial-tracking"`). Only skip the
     * probe when the policy explicitly disallows the feature; when the Feature Policy API is
     * unavailable (e.g. Safari / visionOS) we cannot tell, so proceed as before.
     *
     * @returns {boolean} - True if the probe should run.
     * @private
     */
    static _allowsSpatialTracking() {
        const featurePolicy = platform.browser && document.featurePolicy;
        if (featurePolicy?.allowsFeature) {
            const allowed = featurePolicy.allowsFeature('xr-spatial-tracking');
            if (!allowed) {
                Debug.warn('WebXR availability detection skipped: the "xr-spatial-tracking" feature is disallowed for this document. If XR is needed, add allow="xr-spatial-tracking" to the embedding iframe or send a matching Permissions-Policy header.');
            }
            return allowed;
        }
        return true;
    }

    /**
     * Tests whether an immersive WebXR session of the given type can run on the specified graphics
     * backend. Unlike {@link XrManager#isAvailable}, this is a static method that can be called
     * before a graphics device (or the {@link AppBase}) is created, which makes it useful for
     * deciding which device type to create for XR - for example WebGPU vs WebGL2.
     *
     * This is a best-effort preflight check. The only authoritative test remains a successful
     * {@link XrManager#start}, so a fallback path should always be kept.
     *
     * @param {string} deviceType - The graphics device type the session would run on. Can be
     * {@link DEVICETYPE_WEBGPU} or {@link DEVICETYPE_WEBGL2}.
     * @param {string} type - The session type. Can be:
     *
     * - {@link XRTYPE_VR}: Immersive VR session.
     * - {@link XRTYPE_AR}: Immersive AR session.
     *
     * @returns {Promise<boolean>} Promise that resolves to true if a session of the given type is
     * reported supported on the given backend, false otherwise.
     * @example
     * const supported = await XrManager.isDeviceSupported(DEVICETYPE_WEBGPU, XRTYPE_VR);
     * if (supported) {
     *     // a WebGPU device can be created and used to offer VR
     * }
     */
    static async isDeviceSupported(deviceType, type) {
        if (!platform.browser || !navigator.xr || !XrManager._backendSupportsXr(deviceType)) {
            return false;
        }

        try {
            return await navigator.xr.isSessionSupported(type);
        } catch {
            return false;
        }
    }

    /**
     * Returns whether the given graphics backend meets the WebXR binding requirement. A WebGPU
     * backend can only host an XR session when the browser exposes `XRGPUBinding`; a WebGL backend
     * uses the classic `XRWebGLLayer` and needs no additional binding.
     *
     * @param {string} [deviceType] - The graphics device type, see DEVICETYPE_*.
     * @returns {boolean} True if the backend can host a WebXR session.
     * @private
     */
    static _backendSupportsXr(deviceType) {
        return deviceType !== DEVICETYPE_WEBGPU || typeof globalThis.XRGPUBinding !== 'undefined';
    }

    /**
     * Destroys the XrManager instance.
     *
     * @ignore
     */
    destroy() {
        // navigator.xr outlives the application, which its listener would otherwise keep alive
        if (this._onDeviceChange) {
            navigator.xr.removeEventListener('devicechange', this._onDeviceChange);
            this._onDeviceChange = null;
        }

        if (this.xrBridge) {
            this.xrBridge.destroy();
            this.xrBridge = null;
        }
    }

    /**
     * Attempts to start XR session for provided {@link CameraComponent} and optionally fires
     * callback when session is created or failed to create. Integrated XR APIs need to be enabled
     * by providing relevant options.
     *
     * Note that the start method needs to be called in response to user action, such as a button
     * click. It will not work if called in response to a timer or other event.
     *
     * @param {CameraComponent} camera - It will be used to render XR session and manipulated based
     * on pose tracking.
     * @param {string} type - Session type. Can be one of the following:
     *
     * - {@link XRTYPE_INLINE}: Inline - always available type of session. It has limited features
     * availability and is rendered into HTML element.
     * - {@link XRTYPE_VR}: Immersive VR - session that provides exclusive access to VR device with
     * best available tracking features.
     * - {@link XRTYPE_AR}: Immersive AR - session that provides exclusive access to VR/AR device
     * that is intended to be blended with real-world environment.
     *
     * @param {string} spaceType - Reference space type. Can be one of the following:
     *
     * - {@link XRSPACE_VIEWER}: Viewer - always supported space with some basic tracking
     * capabilities.
     * - {@link XRSPACE_LOCAL}: Local - represents a tracking space with a native origin near the
     * viewer at the time of creation. It is meant for seated or basic local XR sessions.
     * - {@link XRSPACE_LOCALFLOOR}: Local Floor - represents a tracking space with a native origin
     * at the floor in a safe position for the user to stand. The y axis equals 0 at floor level.
     * Floor level value might be estimated by the underlying platform. It is meant for seated or
     * basic local XR sessions.
     * - {@link XRSPACE_BOUNDEDFLOOR}: Bounded Floor - represents a tracking space with its native
     * origin at the floor, where the user is expected to move within a pre-established boundary.
     * - {@link XRSPACE_UNBOUNDED}: Unbounded - represents a tracking space where the user is
     * expected to move freely around their environment, potentially long distances from their
     * starting point.
     *
     * @param {object} [options] - Object with additional options for XR session initialization.
     * @param {number} [options.framebufferScaleFactor] - Framebuffer scale factor should
     * be higher than 0.0, by default 1.0 (no scaling). A value of 0.5 will reduce the resolution
     * of an XR session in half, and a value of 2.0 will double the resolution. It can be changed
     * during the session with {@link XrManager#framebufferScaleFactor}.
     * @param {string[]} [options.optionalFeatures] - Optional features for XRSession start. It is
     * used for getting access to additional WebXR spec extensions.
     * @param {boolean} [options.anchors] - Set to true to attempt to enable
     * {@link XrAnchors}.
     * @param {boolean} [options.imageTracking] - Set to true to attempt to enable
     * {@link XrImageTracking}.
     * @param {boolean} [options.planeDetection] - Set to true to attempt to enable
     * {@link XrPlaneDetection}.
     * @param {boolean} [options.meshDetection] - Set to true to attempt to enable
     * {@link XrMeshDetection}.
     * @param {boolean} [options.cameraColor] - Set to true to attempt to enable camera color
     * access, see {@link XrViews#availableColor}.
     * @param {XrErrorCallback} [options.callback] - Optional callback function called once session
     * is started. The callback has one argument Error - it is null if successfully started XR
     * session.
     * @param {object} [options.depthSensing] - Optional object with parameters to attempt to enable
     * depth sensing.
     * @param {string} [options.depthSensing.usagePreference] - Optional usage preference for depth
     * sensing, can be 'cpu-optimized' or 'gpu-optimized' (XRDEPTHSENSINGUSAGE_*), defaults to
     * 'cpu-optimized'. Most preferred and supported will be chosen by the underlying depth sensing
     * system.
     * @param {string} [options.depthSensing.dataFormatPreference] - Optional data format
     * preference for depth sensing, can be 'luminance-alpha' or 'float32'
     * (XRDEPTHSENSINGFORMAT_*), defaults to 'luminance-alpha'. Most preferred and supported will
     * be chosen by the underlying depth sensing system.
     * @example
     * button.on('click', () => {
     *     app.xr.start(camera, XRTYPE_VR, XRSPACE_LOCALFLOOR);
     * });
     * @example
     * button.on('click', () => {
     *     app.xr.start(camera, XRTYPE_AR, XRSPACE_LOCALFLOOR, {
     *         anchors: true,
     *         imageTracking: true,
     *         depthSensing: { }
     *     });
     * });
     */
    start(camera, type, spaceType, options) {
        let callback = options;

        if (typeof options === 'object') {
            callback = options.callback;
        }

        if (!this._available[type]) {
            warnInsecureContext('WebXR');
            if (callback) callback(new Error('XR is not available'));
            return;
        }

        if (this._session) {
            if (callback) callback(new Error('XR session is already started'));
            return;
        }

        if (this._starting) {
            if (callback) callback(new Error('XR session is already starting'));
            return;
        }

        this._camera = camera;
        this._type = type;
        this._spaceType = spaceType;

        this._framebufferScaleFactor = options?.framebufferScaleFactor ?? 1.0;

        this._setClipPlanes(camera.nearClip, camera.farClip);

        // TODO
        // makeXRCompatible
        // scenario to test:
        // 1. app is running on integrated GPU
        // 2. XR device is connected, to another GPU
        // 3. probably immersive-vr will fail to be created
        // 4. call makeXRCompatible, very likely will lead to context loss

        const opts = {
            requiredFeatures: [spaceType],
            optionalFeatures: []
        };

        const device = this.app.graphicsDevice;
        if (device?.isWebGPU) {
            opts.requiredFeatures.push('webgpu');
        }

        if (type === XRTYPE_AR) {
            opts.optionalFeatures.push('light-estimation');
            opts.optionalFeatures.push('hit-test');

            if (options) {
                if (options.imageTracking && this.imageTracking.supported) {
                    opts.optionalFeatures.push('image-tracking');
                }

                if (options.planeDetection) {
                    opts.optionalFeatures.push('plane-detection');
                }

                if (options.meshDetection) {
                    opts.optionalFeatures.push('mesh-detection');
                }
            }

            if (this.domOverlay.supported && this.domOverlay.root) {
                opts.optionalFeatures.push('dom-overlay');
                opts.domOverlay = { root: this.domOverlay.root };
            }

            if (options && options.anchors && this.anchors.supported) {
                opts.optionalFeatures.push('anchors');
            }

            if (options && options.depthSensing && this.views.supportedDepth) {
                opts.optionalFeatures.push('depth-sensing');

                const usagePreference = [];
                const dataFormatPreference = [];

                usagePreference.push(XRDEPTHSENSINGUSAGE_GPU, XRDEPTHSENSINGUSAGE_CPU);
                dataFormatPreference.push(XRDEPTHSENSINGFORMAT_F32, XRDEPTHSENSINGFORMAT_L8A8, XRDEPTHSENSINGFORMAT_R16U);

                if (options.depthSensing.usagePreference) {
                    const ind = usagePreference.indexOf(options.depthSensing.usagePreference);
                    if (ind !== -1) usagePreference.splice(ind, 1);
                    usagePreference.unshift(options.depthSensing.usagePreference);
                }

                if (options.depthSensing.dataFormatPreference) {
                    const ind = dataFormatPreference.indexOf(options.depthSensing.dataFormatPreference);
                    if (ind !== -1) dataFormatPreference.splice(ind, 1);
                    dataFormatPreference.unshift(options.depthSensing.dataFormatPreference);
                }

                opts.depthSensing = {
                    usagePreference: usagePreference,
                    dataFormatPreference: dataFormatPreference
                };
            }

            if (options && options.cameraColor && this.views.supportedColor) {
                opts.optionalFeatures.push('camera-access');
            }
        }

        opts.optionalFeatures.push('hand-tracking');

        if (options && options.optionalFeatures) {
            opts.optionalFeatures = opts.optionalFeatures.concat(options.optionalFeatures);
        }

        // the session is requested asynchronously, so refuse other starts until it is granted or
        // fails to start
        this._starting = true;

        if (this.imageTracking.supported && this.imageTracking.images.length) {
            this.imageTracking.prepareImages((err, trackedImages) => {
                if (err) {
                    this._onStartFailed(err, callback);
                    return;
                }

                if (trackedImages !== null) {
                    opts.trackedImages = trackedImages;
                }

                this._onStartOptionsReady(type, spaceType, opts, callback);
            });
        } else {
            this._onStartOptionsReady(type, spaceType, opts, callback);
        }
    }

    /**
     * @param {string} type - Session type.
     * @param {string} spaceType - Reference space type.
     * @param {*} options - Session options.
     * @param {XrErrorCallback} callback - Error callback.
     * @private
     */
    _onStartOptionsReady(type, spaceType, options, callback) {
        // only a rejected request is handled here, as once granted, _onSessionStart ends a session
        // that fails to start
        navigator.xr.requestSession(type, options).then((session) => {
            this._onSessionStart(session, spaceType, callback);
        }, (ex) => {
            this._onStartFailed(ex, callback);
        });
    }

    /**
     * Resets the state set by {@link XrManager#start} when no session could be requested, and
     * reports the error.
     *
     * @param {Error} err - The error that stopped the session from starting.
     * @param {XrErrorCallback} callback - Error callback.
     * @private
     */
    _onStartFailed(err, callback) {
        this._starting = false;
        this._camera = null;
        this._type = null;
        this._spaceType = null;

        if (callback) callback(err);
        this.fire('error', err);
    }

    /**
     * Attempts to end XR session and optionally fires callback when session is ended or failed to
     * end.
     *
     * @param {XrErrorCallback} [callback] - Optional callback function called once session is
     * ended. The callback has one argument Error - it is null if successfully ended XR session.
     * @example
     * app.keyboard.on('keydown', (evt) => {
     *     if (evt.key === KEY_ESCAPE && app.xr.active) {
     *         app.xr.end();
     *     }
     * });
     */
    end(callback) {
        if (!this._session) {
            if (callback) callback(new Error('XR Session is not initialized'));
            return;
        }

        this.xrBridge?.releasePresentation();
        this._ending = true;

        if (callback) this.once('end', callback);

        this._session.end();
    }

    /**
     * Check if the specified type of session is available.
     *
     * @param {string} type - Session type. Can be one of the following:
     *
     * - {@link XRTYPE_INLINE}: Inline - always available type of session. It has limited features
     * availability and is rendered into HTML element.
     * - {@link XRTYPE_VR}: Immersive VR - session that provides exclusive access to VR device with
     * best available tracking features.
     * - {@link XRTYPE_AR}: Immersive AR - session that provides exclusive access to VR/AR device
     * that is intended to be blended with real-world environment.
     *
     * @example
     * if (app.xr.isAvailable(XRTYPE_VR)) {
     *     // VR is available
     * }
     * @returns {boolean} True if the specified session type is available.
     */
    isAvailable(type) {
        return this._available[type];
    }

    /** @private */
    _deviceAvailabilityCheck() {
        for (const key in this._available) {
            this._sessionSupportCheck(key);
        }
    }

    /**
     * Initiate manual room capture. If the underlying XR system supports manual capture of the
     * room, it will start the capturing process, which can affect plane and mesh detection,
     * and improve hit-test quality against real-world geometry.
     *
     * @param {XrRoomCaptureCallback} callback - Callback that will be fired once capture is complete
     * or failed.
     *
     * @example
     * this.app.xr.initiateRoomCapture((err) => {
     *     if (err) {
     *         // capture failed
     *         return;
     *     }
     *     // capture was successful
     * });
     */
    initiateRoomCapture(callback) {
        if (!this._session) {
            callback(new Error('Session is not active'));
            return;
        }
        if (!this._session.initiateRoomCapture) {
            callback(new Error('Session does not support manual room capture'));
            return;
        }

        this._session.initiateRoomCapture().then(() => {
            if (callback) callback(null);
        }).catch((err) => {
            if (callback) callback(err);
        });
    }

    /**
     * Update target frame rate of an XR session to one of supported value provided by
     * supportedFrameRates list.
     *
     * @param {number} frameRate - Target frame rate. It should be any value from the list
     * of supportedFrameRates.
     * @param {Function} [callback] - Callback that will be called when frameRate has been
     * updated or failed to update with error provided.
     */
    updateTargetFrameRate(frameRate, callback) {
        if (!this._session?.updateTargetFrameRate) {
            callback?.(new Error('unable to update frameRate'));
            return;
        }

        this._session.updateTargetFrameRate(frameRate)
        .then(() => {
            callback?.();
        })
        .catch((err) => {
            callback?.(err);
        });
    }

    /**
     * @param {string} type - Session type.
     * @private
     */
    _sessionSupportCheck(type) {
        navigator.xr.isSessionSupported(type).then((available) => {
            // A session reported as supported by the browser can still be unusable on the current
            // graphics backend (a WebGPU device requires `XRGPUBinding`). Reflect that requirement
            // so availability matches what can actually be started on this device.
            if (available && !XrManager._backendSupportsXr(this.app?.graphicsDevice?.deviceType)) {
                available = false;
            }

            if (this._available[type] === available) {
                return;
            }

            this._available[type] = available;
            this.fire('available', type, available);
            this.fire(`available:${type}`, available);
        }).catch((ex) => {
            this.fire('error', ex);
        });
    }

    /**
     * @param {XRSession} session - XR session.
     * @param {string} spaceType - Space type to request for the session.
     * @param {Function} callback - Callback to call when session is started.
     * @private
     */
    _onSessionStart(session, spaceType, callback) {
        let failed = false;

        this._starting = false;
        this._session = session;

        const onVisibilityChange = () => {
            this.fire('visibility:change', session.visibilityState);
        };

        // while the session runs, the camera reports the clip planes of the XR views, so follow the
        // values set on it
        const onNearClipChange = (nearClip) => {
            this._setClipPlanes(nearClip, this._depthFar);
        };

        const onFarClipChange = (farClip) => {
            this._setClipPlanes(this._depthNear, farClip);
        };

        const onFrameRateChange = () => {
            this.fire('frameratechange', this._session?.frameRate);
        };

        // clean up once session is ended
        const onEnd = () => {
            session.removeEventListener('end', onEnd);
            session.removeEventListener('visibilitychange', onVisibilityChange);
            session.removeEventListener('frameratechange', onFrameRateChange);

            this._ending = true;

            try {
                // fired before the session state is reset, so that its handlers, including those
                // of the input sources removed as it ends, can still use the camera
                if (!failed) this.fire('end');
            } finally {
                // reset even when a handler throws, which would otherwise leave the manager active
                // with no frames to drive the application
                if (this._camera) {
                    this._camera.off('set:nearClip', onNearClipChange);
                    this._camera.off('set:farClip', onFarClipChange);
                    this._camera.camera.xrViews = null;
                    this._camera = null;
                }

                if (this.xrBridge) {
                    this.xrBridge.destroy();
                    this.xrBridge = null;
                }

                this._session = null;
                this._ending = false;
                this._referenceSpace = null;
                this._width = 0;
                this._height = 0;
                this._type = null;
                this._spaceType = null;

                // the next session, possibly on another camera, derives its camera properties on
                // its first frame
                this._xrPropertiesProjMat.setIdentity();

                // old requestAnimationFrame will never be triggered,
                // so queue up new tick
                if (this.app.systems) {
                    this.app.requestAnimationFrame();
                }
            }
        };

        // end a session that fails to start and clean it up at once, so the manager is inactive when
        // the error is reported, unless the session has already ended. 'end' is not fired, as
        // 'start' was not.
        const abortStart = (ex) => {
            failed = true;

            if (this._session === session) {
                session.end();
                onEnd();
            }

            if (callback) callback(ex);
            this.fire('error', ex);
        };

        session.addEventListener('end', onEnd);

        try {
            // hand the scene camera the per-view data it needs for rendering, now that the session
            // is established. `views.list` is a stable array the manager mutates in place each
            // frame, so the camera tracks it by reference; assigning it marks the camera XR-active
            // (cleared on session end). Deferred to here rather than start() so the camera stays
            // on the mono path during the asynchronous session request.
            this._camera.camera.xrViews = this.views.list;

            this.xrBridge = new XrBridge(this.app.graphicsDevice, this);

            session.addEventListener('visibilitychange', onVisibilityChange);

            this._camera.on('set:nearClip', onNearClipChange);
            this._camera.on('set:farClip', onFarClipChange);

            Debug.assert(window, 'window is needed to scale the XR framebuffer. Are you running XR headless?');

            this.xrBridge.attachPresentation(this._session, {
                framebufferScaleFactor: this._getLayerScaleFactor(),
                depthNear: this._depthNear,
                depthFar: this._depthFar,
                onBindingError: (ex) => {
                    this.fire('error', ex);
                }
            });

            if (this.session.supportedFrameRates) {
                this._supportedFrameRates = Array.from(this.session.supportedFrameRates);
            } else {
                this._supportedFrameRates = null;
            }

            this._session.addEventListener('frameratechange', onFrameRateChange);
        } catch (ex) {
            abortStart(ex);
            return;
        }

        // request reference space
        session.requestReferenceSpace(spaceType).then((referenceSpace) => {
            this._referenceSpace = referenceSpace;

            // old requestAnimationFrame will never be triggered,
            // so queue up new tick
            this.app.requestAnimationFrame();

            if (callback) callback(null);
            this.fire('start');
        }).catch(abortStart);
    }

    /**
     * The framebuffer scale factor to make the layer of the session with. A framebuffer scale
     * factor of 1 is the full resolution of the display, so the factor is scaled by the graphics
     * device's maximum pixel ratio relative to the display's devicePixelRatio.
     *
     * @returns {number} The framebuffer scale factor of the layer.
     * @private
     */
    _getLayerScaleFactor() {
        return (this.app.graphicsDevice.maxPixelRatio / window.devicePixelRatio) * this._framebufferScaleFactor;
    }

    /**
     * @param {number} near - Near plane distance.
     * @param {number} far - Far plane distance.
     * @private
     */
    _setClipPlanes(near, far) {
        if (this._depthNear === near && this._depthFar === far) {
            return;
        }

        this._depthNear = near;
        this._depthFar = far;

        if (!this._session) {
            return;
        }

        // if session is available,
        // queue up render state update
        this._session.updateRenderState({
            depthNear: this._depthNear,
            depthFar: this._depthFar
        });
    }

    /**
     * @param {XRFrame} frame - XRFrame from requestAnimationFrame callback.
     * @returns {boolean} True if update was successful, false otherwise.
     * @ignore
     */
    update(frame) {
        if (!this._session) return false;

        // canvas resolution should be set on first frame availability or resolution changes
        this.xrBridge.getFramebufferSize(frame, this._framebufferSize);
        const width = this._framebufferSize.x;
        const height = this._framebufferSize.y;
        if (this._width !== width || this._height !== height) {
            this._width = width;
            this._height = height;
            this.app.graphicsDevice.setResolution(width, height);
        }

        const pose = frame.getViewerPose(this._referenceSpace);

        if (!pose) return false;

        // add views
        this.views.update(frame, pose.views);

        // reset position
        const posePosition = pose.transform.position;
        const poseOrientation = pose.transform.orientation;
        this._localPosition.set(posePosition.x, posePosition.y, posePosition.z);
        this._localRotation.set(poseOrientation.x, poseOrientation.y, poseOrientation.z, poseOrientation.w);

        // derive the camera properties from the projection of the first view whenever it changes,
        // as on the first frame, or once a change to the depth range of the session is applied
        const view = this.views.list[0];
        if (view && !view.projMat.equals(this._xrPropertiesProjMat)) {
            this._xrPropertiesProjMat.copy(view.projMat);
            const data = view.projMat.data;

            xrProperties.fov = (2.0 * Math.atan(1.0 / data[5]) * 180.0) / Math.PI;
            xrProperties.aspectRatio = data[5] / data[0];
            xrProperties.farClip = data[14] / (data[10] + 1);
            xrProperties.nearClip = data[14] / (data[10] - 1);

            this._camera.camera.setXrProperties(xrProperties);
        }

        // position and rotate camera based on calculated vectors
        this._camera.camera._node.setLocalPosition(this._localPosition);
        this._camera.camera._node.setLocalRotation(this._localRotation);

        this.input.update(frame);

        if (this._type === XRTYPE_AR) {
            if (this.hitTest.supported) {
                this.hitTest.update(frame);
            }

            if (this.lightEstimation.supported) {
                this.lightEstimation.update(frame);
            }

            if (this.imageTracking.supported) {
                this.imageTracking.update(frame);
            }

            if (this.anchors.supported) {
                this.anchors.update(frame);
            }

            if (this.planeDetection.supported) {
                this.planeDetection.update(frame);
            }

            if (this.meshDetection.supported) {
                this.meshDetection.update(frame);
            }
        }

        this.fire('update', frame);

        this.xrBridge.beginFrame(frame, this._referenceSpace);

        return true;
    }

    /**
     * True if XR is supported.
     *
     * @type {boolean}
     */
    get supported() {
        return this._supported;
    }

    /**
     * True if XR session is running.
     *
     * @type {boolean}
     */
    get active() {
        return !!this._session;
    }

    /**
     * Returns type of currently running XR session or null if no session is running. Can be any of
     * XRTYPE_*.
     *
     * @type {string|null}
     */
    get type() {
        return this._type;
    }

    /**
     * Returns reference space type of currently running XR session or null if no session is
     * running. Can be any of XRSPACE_*.
     *
     * @type {string|null}
     */
    get spaceType() {
        return this._spaceType;
    }

    /**
     * Provides access to XRSession of WebXR.
     *
     * @type {XRSession|null}
     */
    get session() {
        return this._session;
    }

    /**
     * XR session frameRate or null if this information is not available. This value can change
     * during an active XR session.
     *
     * @type {number|null}
     */
    get frameRate() {
        return this._session?.frameRate ?? null;
    }

    /**
     * List of supported frame rates, or null if this data is not available.
     *
     * @type {number[]|null}
     */
    get supportedFrameRates() {
        return this._supportedFrameRates;
    }

    /**
     * Sets the framebuffer scale factor of the XR session, which scales the resolution it renders
     * at: 1 is no scaling, and 0.5 renders at half the width and height. A session starts at the
     * `framebufferScaleFactor` option of {@link XrManager#start}. Changing it during the session
     * replaces the layer the session renders into with one at the new scale, from the next frame,
     * keeping its fixed foveation. Each change allocates a new layer, so avoid changing it on every
     * frame, such as while a slider is dragged. Setting it while no session is starting or active,
     * or once the session starts to end, does nothing.
     *
     * @type {number}
     * @example
     * // render at 70% of the resolution, to raise the frame rate of a scene that is limited by the
     * // GPU
     * app.xr.framebufferScaleFactor = 0.7;
     */
    set framebufferScaleFactor(value) {
        if (value === this._framebufferScaleFactor || this._ending || (!this._session && !this._starting)) {
            return;
        }

        this._framebufferScaleFactor = value;

        // a session still starting makes its layer at this scale when it starts
        this.xrBridge?.setFramebufferScaleFactor(this._getLayerScaleFactor());
    }

    /**
     * Gets the framebuffer scale factor of the XR session.
     *
     * @type {number}
     */
    get framebufferScaleFactor() {
        return this._framebufferScaleFactor;
    }

    /**
     * Set fixed foveation to the value between 0 and 1. Where 0 is no foveation and 1 is highest
     * foveation. It only can be set during an active XR session. Fixed foveation will reduce the
     * resolution of the back buffer at the edges of the screen, which can improve rendering
     * performance. On WebGL, it has no effect while the graphics device renders with MSAA, as it
     * does when created with `antialias` set to true.
     *
     * @type {number}
     */
    set fixedFoveation(value) {
        const layer = this.xrBridge?.presentationLayer;
        if ((layer?.fixedFoveation ?? null) !== null) {
            // WebGL draws with MSAA into a buffer of the graphics device's own, which the layer's
            // foveation does not apply to, and then copies it into the layer. On WebGPU, the
            // render pass that draws resolves MSAA into the layer, and foveation still applies.
            const device = this.app.graphicsDevice;
            if (device.isWebGL2 && device.samples > 1) {
                Debug.warnOnce('XrManager#fixedFoveation has no effect on WebGL while the graphics device renders with MSAA. Create it with antialias set to false for foveation to take effect.');
            }

            layer.fixedFoveation = value;
        }
    }

    /**
     * Gets the current fixed foveation level, which is between 0 and 1. 0 is no foveation and 1
     * is highest foveation. If fixed foveation is not supported, this value returns null.
     *
     * @type {number|null}
     */
    get fixedFoveation() {
        const layer = this.xrBridge?.presentationLayer;
        return layer?.fixedFoveation ?? null;
    }

    /**
     * Active camera for which XR session is running or null.
     *
     * @type {Entity|null}
     */
    get camera() {
        return this._camera ? this._camera.entity : null;
    }

    /**
     * Indicates whether WebXR content is currently visible to the user, and if it is, whether it's
     * the primary focus. Can be 'hidden', 'visible' or 'visible-blurred'.
     *
     * @type {"hidden"|"visible"|"visible-blurred"|null}
     * @ignore
     */
    get visibilityState() {
        if (!this._session) {
            return null;
        }

        return this._session.visibilityState;
    }
}

export { XrManager };
