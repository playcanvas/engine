import { DebugHelper } from '../../core/debug.js';
import { AreaLightLuts } from '../../scene/area-light-luts.js';
import { areaLightChunksGLSL } from '../../scene/shader-lib/glsl/collections/area-light-chunks-glsl.js';
import { areaLightChunksWGSL } from '../../scene/shader-lib/wgsl/collections/area-light-chunks-wgsl.js';
import { FEATURE_AREA_LIGHTS } from '../../scene/features/constants.js';
import { Feature } from '../../scene/features/feature.js';
import { lightsCoreWebgl, lightsCoreWebgpu } from './feature-lights-core.js';

// The engine code of area lights, shared by the feature for each device, so that it is installed
// once when a host installs both.
const areaLightsCode = /* #__PURE__ */ new Feature({
    // creates the LUT textures of area lights from the LUT data the feature brings
    install: (host) => {
        AreaLightLuts.create(host.graphicsDevice);
    }
});
DebugHelper.setName(areaLightsCode, FEATURE_AREA_LIGHTS);

/**
 * {@link featureAreaLights} on a WebGL device, with the shader chunks of WebGL only.
 *
 * @type {Feature}
 * @ignore
 */
export const featureAreaLightsWebgl = /* #__PURE__ */ new Feature({
    chunks: areaLightChunksGLSL,
    requires: [lightsCoreWebgl, areaLightsCode]
});
DebugHelper.setName(featureAreaLightsWebgl, 'areaLights-webgl');

/**
 * {@link featureAreaLights} on a WebGPU device, with the shader chunks of WebGPU only.
 *
 * @type {Feature}
 * @ignore
 */
export const featureAreaLightsWebgpu = /* #__PURE__ */ new Feature({
    chunks: areaLightChunksWGSL,
    requires: [lightsCoreWebgpu, areaLightsCode]
});
DebugHelper.setName(featureAreaLightsWebgpu, 'areaLights-webgpu');

/**
 * Area lights: lights of rectangle, disk and sphere shapes, evaluated with linearly transformed
 * cosines, and their lookup tables. Add it to {@link AppOptions#features} for lights whose
 * {@link LightComponent#shape} is not punctual.
 *
 * @type {Feature}
 * @category Graphics
 * @example
 * const options = new AppOptions();
 * options.features = [featureAreaLights];
 */
export const featureAreaLights = /* #__PURE__ */ new Feature({
    requires: [featureAreaLightsWebgl, featureAreaLightsWebgpu]
});
DebugHelper.setName(featureAreaLights, 'areaLights-all');
