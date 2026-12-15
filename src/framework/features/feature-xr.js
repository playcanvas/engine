import { xrPlatform } from '#features/xr';
import { Feature } from '../../scene/features/feature.js';
import { XrManager } from '../xr/xr-manager.js';
import { FEATURE_XR } from './constants.js';

/**
 * @import { AppBase } from '../app-base.js'
 */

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
    // #if _DEBUG
    name: FEATURE_XR,
    // #endif
    // the XR presentation of the device, of the platform package condition, or of both devices
    // without one
    requires: [xrPlatform],
    // creates the XR manager of the application
    install: (host) => {
        const app = /** @type {AppBase} */ (host);
        app.xr = new XrManager(app);
    }
});
