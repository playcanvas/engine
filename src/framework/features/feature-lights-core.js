import { lightChunks } from '#chunks/light';
import { FEATURE_LIGHTS } from '../../scene/features/constants.js';
import { Feature } from '../../scene/features/feature.js';
import { LightComponentSystem } from '../components/light/system.js';

/**
 * The part of lights every light feature requires: the {@link LightComponentSystem}, and the
 * shader chunks of lights, in the language of the platform package condition, or in both without
 * one.
 *
 * @type {Feature}
 * @ignore
 */
export const lightsCore = /* #__PURE__ */ new Feature({
    // #if _DEBUG
    name: FEATURE_LIGHTS,
    // #endif
    chunks: lightChunks,
    componentSystems: [LightComponentSystem]
});
