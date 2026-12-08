import { DebugHelper } from '../../core/debug.js';
import { WebglXrBridge } from '../../platform/graphics/webgl/webgl-xr-bridge.js';
import { WebgpuXrBridge } from '../../platform/graphics/webgpu/webgpu-xr-bridge.js';
import { Feature } from '../../scene/features/feature.js';
import { XrManager } from '../xr/xr-manager.js';
import { FEATURE_XR } from './constants.js';

/**
 * @import { AppBase } from '../app-base.js'
 */

// The engine code of XR, installed once when a host installs the features of both devices.
const xrCode = /* #__PURE__ */ new Feature({
    // creates the XR manager of the application
    install: (host) => {
        const app = /** @type {AppBase} */ (host);
        app.xr = new XrManager(app);
    }
});
DebugHelper.setName(xrCode, FEATURE_XR);

/**
 * {@link featureXr} on a WebGL device, with the XR presentation of WebGL only.
 *
 * @type {Feature}
 * @ignore
 */
export const featureXrWebgl = /* #__PURE__ */ new Feature({
    // the XR presentation of a WebGL device
    install: (host) => {
        const device = host.graphicsDevice;
        if (device.isWebGL2) {
            device.xrBridgeImpl = WebglXrBridge;
        }
    },
    requires: [xrCode]
});
DebugHelper.setName(featureXrWebgl, 'xr-webgl');

/**
 * {@link featureXr} on a WebGPU device, with the XR presentation of WebGPU only.
 *
 * @type {Feature}
 * @ignore
 */
export const featureXrWebgpu = /* #__PURE__ */ new Feature({
    // the XR presentation of a WebGPU device
    install: (host) => {
        const device = host.graphicsDevice;
        if (device.isWebGPU) {
            device.xrBridgeImpl = WebgpuXrBridge;
        }
    },
    requires: [xrCode]
});
DebugHelper.setName(featureXrWebgpu, 'xr-webgpu');

/**
 * WebXR: {@link AppBase#xr}, which starts immersive VR and AR sessions, with
 * {@link CameraComponent#startXr}, and brings their input sources, hit testing, anchors, plane,
 * mesh and image tracking, light estimation and DOM overlay. Add it to
 * {@link AppOptions#features} to use XR. Without it, `app.xr` is null.
 *
 * @type {Feature}
 * @category XR
 * @example
 * const options = new AppOptions();
 * options.features = [featureXr];
 */
export const featureXr = /* #__PURE__ */ new Feature({
    requires: [featureXrWebgl, featureXrWebgpu]
});
DebugHelper.setName(featureXr, 'xr-all');
