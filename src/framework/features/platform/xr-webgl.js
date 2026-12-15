import { WebglXrBridge } from '../../../platform/graphics/webgl/webgl-xr-bridge.js';
import { Feature } from '../../../scene/features/feature.js';

/**
 * The part of {@link featureXr} on WebGL, which `#features/xr` resolves to under the
 * `playcanvas-webgl` package condition: the XR presentation of a WebGL device.
 *
 * @type {Feature}
 * @ignore
 */
export const xrPlatform = /* #__PURE__ */ new Feature({
    // #if _DEBUG
    name: 'xr-webgl',
    // #endif
    install: (host) => {
        const device = host.graphicsDevice;
        if (device.isWebGL2) {
            device.xrBridgeImpl = WebglXrBridge;
        }
    }
});
