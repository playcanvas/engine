import { WebgpuXrBridge } from '../../../platform/graphics/webgpu/webgpu-xr-bridge.js';
import { Feature } from '../../../scene/features/feature.js';

/**
 * The part of {@link featureXr} on WebGPU, which `#features/xr` resolves to under the
 * `playcanvas-webgpu` package condition: the XR presentation of a WebGPU device.
 *
 * @type {Feature}
 * @ignore
 */
export const xrPlatform = /* #__PURE__ */ new Feature({
    // #if _DEBUG
    name: 'xr-webgpu',
    // #endif
    install: (host) => {
        const device = host.graphicsDevice;
        if (device.isWebGPU) {
            device.xrBridgeImpl = WebgpuXrBridge;
        }
    }
});
