import { Feature } from '../../../scene/features/feature.js';
import { vsmCore } from '../../../scene/features/feature-vsm-core.js';

/**
 * The part of {@link featureLocalShadows} on WebGL, which `#features/local-shadows` resolves to
 * under the `playcanvas-webgl` package condition, and without a condition: the VSM shadows of
 * spot lights, which only non-clustered lighting supports, so WebGL only.
 *
 * @type {Feature}
 * @ignore
 */
export const localShadowsPlatform = /* #__PURE__ */ new Feature({
    // #if _DEBUG
    name: 'localShadows-webgl',
    // #endif
    requires: [vsmCore]
});
