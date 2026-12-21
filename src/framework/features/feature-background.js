import { backgroundCore } from '../../scene/features/feature-background-core.js';
import { Feature } from '../../scene/features/feature.js';

/**
 * Draws the sky behind the scene: the skybox of the {@link Scene}, or its environment lighting,
 * with the settings of {@link Scene#sky}, such as its type and projection. Add it to
 * {@link AppOptions#features} to draw a sky. Without it, the sky settings are kept and nothing is
 * drawn, while the environment of the scene still lights it, as lighting needs no feature.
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
