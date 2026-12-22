import { backgroundCore } from '../../scene/features/feature-background-core.js';
import { Feature } from '../../scene/features/feature.js';

/**
 * Draws the sky behind the scene, {@link Scene#background}. Add it to {@link AppOptions#features} to
 * draw a sky. Without it, the settings of the background are kept and nothing is drawn, while
 * {@link Scene#environment} still lights the scene, as lighting needs no feature.
 *
 * @type {Feature}
 * @category Graphics
 * @example
 * const options = new AppOptions();
 * options.features = [featureRender, featureBackground];
 */
export const featureBackground = /* #__PURE__ */ new Feature({
    // #if _DEBUG
    name: 'background-all',
    // #endif
    requires: [backgroundCore]
});
