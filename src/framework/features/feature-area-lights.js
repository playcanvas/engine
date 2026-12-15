import { areaLightChunks } from '#chunks/area-light';
import { AreaLightLuts } from '../../scene/area-light-luts.js';
import { FEATURE_AREA_LIGHTS } from '../../scene/features/constants.js';
import { Feature } from '../../scene/features/feature.js';
import { lightsCore } from './feature-lights-core.js';

/**
 * Area lights: lights of rectangle, disk and sphere shapes, evaluated with linearly transformed
 * cosines, and their lookup tables. Add it to {@link AppOptions#features} for lights whose
 * {@link LightComponent#shape} is not punctual. It is not included in {@link featureLights}, as its
 * lookup tables are large, so list it next to it. On its own, it brings light components without
 * shadows or clustered lighting, as {@link featureLightsBasic} does: add {@link featureLights}, or
 * the features of the shadows and clustered lighting an application uses, for those.
 *
 * @type {Feature}
 * @category Graphics
 * @example
 * const options = new AppOptions();
 * options.features = [featureLights, featureAreaLights];
 */
export const featureAreaLights = /* #__PURE__ */ new Feature({
    // #if _DEBUG
    name: FEATURE_AREA_LIGHTS,
    // #endif
    chunks: areaLightChunks,
    // the lights, installed before the code that builds on them
    requires: [lightsCore],
    // creates the LUT textures of area lights from the LUT data the feature brings
    install: (host) => {
        AreaLightLuts.create(host.graphicsDevice);
    }
});
