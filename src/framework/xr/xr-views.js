import { Debug } from '../../core/debug.js';
import { platform } from '../../core/platform.js';
import { EventHandler } from '../../core/event-handler.js';
import { XrView } from './xr-view.js';
import { XRTYPE_AR, XRDEPTHSENSINGUSAGE_GPU, XRDEPTHSENSINGFORMAT_L8A8, XRDEPTHSENSINGFORMAT_R16U } from './constants.js';
import { PIXELFORMAT_R32F, PIXELFORMAT_DEPTH } from '../../platform/graphics/constants.js';

/**
 * @import { XrManager } from './xr-manager.js'
 */

/**
 * Provides access to list of {@link XrView}s and information about their capabilities, such as
 * support and availability of view's camera color texture, depth texture and other parameters.
 *
 * @category XR
 */
class XrViews extends EventHandler {
    /**
     * Fired when a view has been added. Views are not available straight away on session start and
     * are added mid-session. They can be added/removed mid session by the underlying system. The
     * handler is passed the {@link XrView} that has been added.
     *
     * @event
     * @example
     * xr.views.on('add', (view) => {
     *     console.log('View added');
     * });
     */
    static EVENT_ADD = 'add';

    /**
     * Fired when a view has been removed. They can be added/removed mid session by the underlying
     * system. The handler is passed the {@link XrView} that has been removed.
     *
     * @event
     * @example
     * xr.views.on('remove', (view) => {
     *     console.log('View removed');
     * });
     */
    static EVENT_REMOVE = 'remove';

    /**
     * @type {XrManager}
     * @private
     */
    _manager;

    /**
     * @type {Map<string,XrView>}
     * @private
     */
    _index = new Map();

    /**
     * @type {Map<string,XrView>}
     * @private
     */
    _indexTmp = new Map();

    /**
     * @type {XrView[]}
     * @private
     */
    _list = [];

    /**
     * @type {boolean}
     * @private
     */
    _supportedColor = false;

    /**
     * @type {boolean}
     * @private
     */
    _supportedDepth = platform.browser && !!window.XRDepthInformation;

    /** @private */
    _availableColor = false;

    /** @private */
    _availableDepth = false;

    /** @private */
    _depthUsage = '';

    /** @private */
    _depthFormat = '';

    /**
     * Create a new XrViews instance.
     *
     * @param {XrManager} manager - WebXR Manager.
     * @ignore
     */
    constructor(manager) {
        super();

        this._manager = manager;

        const gd = manager.app?.graphicsDevice;
        if (platform.browser && !!window.XRCamera) {
            if (gd?.isWebGL2 && !!window.XRWebGLBinding) {
                this._supportedColor = true;
            } else if (gd?.isWebGPU && !!window.XRGPUBinding) {
                this._supportedColor = true;
            }
        }

        this._manager.on('start', this._onSessionStart, this);
        this._manager.on('end', this._onSessionEnd, this);
    }

    /**
     * An array of {@link XrView}s of this session. Views are not available straight away on
     * session start, and can be added/removed mid-session. So use of `add`/`remove` events is
     * required for accessing views.
     *
     * @type {XrView[]}
     */
    get list() {
        return this._list;
    }

    /**
     * Check if Camera Color is supported. It might be still unavailable even if requested,
     * based on hardware capabilities and granted permissions.
     *
     * @type {boolean}
     */
    get supportedColor() {
        return this._supportedColor;
    }

    /**
     * Check if Camera Depth is supported. It might be still unavailable even if requested,
     * based on hardware capabilities and granted permissions.
     *
     * @type {boolean}
     */
    get supportedDepth() {
        return this._supportedDepth;
    }

    /**
     * Check if Camera Color is available. This information becomes available only after
     * session has started.
     *
     * @type {boolean}
     */
    get availableColor() {
        return this._availableColor;
    }

    /**
     * Check if Camera Depth is available. This information becomes available only after
     * session has started.
     *
     * @type {boolean}
     */
    get availableDepth() {
        return this._availableDepth;
    }

    /**
     * @type {string}
     * @ignore
     */
    get depthUsage() {
        return this._depthUsage;
    }

    /**
     * Whether the depth sensing is GPU optimized.
     *
     * @type {boolean}
     */
    get depthGpuOptimized() {
        return this._depthUsage === XRDEPTHSENSINGUSAGE_GPU;
    }

    /**
     * @type {string}
     * @ignore
     */
    get depthFormat() {
        return this._depthFormat;
    }

    /**
     * The pixel format of the depth texture, see {@link XrView#textureDepth}, or null when depth is
     * not available. Can be:
     *
     * - {@link PIXELFORMAT_R32F}: always the format of depth sensed on the CPU, whichever format the
     * browser gives it in
     * - {@link PIXELFORMAT_DEPTH}: values stored as in a depth buffer, as Quest Browser gives
     * them, see {@link XrView#depthNear}
     *
     * @type {typeof PIXELFORMAT_DEPTH|typeof PIXELFORMAT_R32F|null}
     */
    get depthPixelFormat() {
        if (!this._depthFormat) {
            return null;
        }
        return this.depthGpuOptimized && this._depthFormat === XRDEPTHSENSINGFORMAT_R16U ? PIXELFORMAT_DEPTH : PIXELFORMAT_R32F;
    }

    /**
     * @param {XRFrame} frame - XRFrame from requestAnimationFrame callback.
     * @param {XRView[]} xrViews - XRViews from the WebXR API.
     * @ignore
     */
    update(frame, xrViews) {
        for (let i = 0; i < xrViews.length; i++) {
            this._indexTmp.set(xrViews[i].eye, xrViews[i]);
        }

        for (const [eye, xrView] of this._indexTmp) {
            let view = this._index.get(eye);

            if (!view) {
                // add new view
                view = new XrView(this._manager, xrView, xrViews.length);
                this._index.set(eye, view);
                this._list.push(view);
                view.update(frame, xrView);
                this.fire('add', view);
            } else {
                // update existing view0
                view.update(frame, xrView);
            }
        }

        // remove views
        for (const [eye, view] of this._index) {
            if (this._indexTmp.has(eye)) {
                continue;
            }

            view.destroy();
            this._index.delete(eye);
            const ind = this._list.indexOf(view);
            if (ind !== -1) this._list.splice(ind, 1);
            this.fire('remove', view);
        }

        this._indexTmp.clear();
    }

    /**
     * Get an {@link XrView} by its associated eye constant.
     *
     * @param {string} eye - An XREYE_* view is associated with. Can be 'none' for monoscope views.
     * @returns {XrView|null} View or null if view of such eye is not available.
     */
    get(eye) {
        return this._index.get(eye) || null;
    }

    /** @private */
    _onSessionStart() {
        if (this._manager.type !== XRTYPE_AR) {
            return;
        }

        if (!this._manager.session.enabledFeatures) {
            return;
        }

        this._availableColor = this._manager.session.enabledFeatures.indexOf('camera-access') !== -1;
        this._availableDepth = this._manager.session.enabledFeatures.indexOf('depth-sensing') !== -1;

        if (this._availableDepth) {
            const session = this._manager.session;

            // a texture of the browser with depth packed in two channels, which no browser is known
            // to give
            if (session.depthUsage === XRDEPTHSENSINGUSAGE_GPU && session.depthDataFormat === XRDEPTHSENSINGFORMAT_L8A8) {
                Debug.warn('XrViews: GPU optimized depth sensing in the luminance-alpha format is not supported, so depth is not available.');
                this._availableDepth = false;
                return;
            }

            this._depthUsage = session.depthUsage;
            this._depthFormat = session.depthDataFormat;
        }
    }

    /** @private */
    _onSessionEnd() {
        for (const view of this._index.values()) {
            view.destroy();
        }
        this._index.clear();
        this._availableColor = false;
        this._availableDepth = false;
        this._depthUsage = '';
        this._depthFormat = '';
        this._list.length = 0;
    }
}

export { XrViews };
