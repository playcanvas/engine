import { Feature } from '../../scene/features/feature.js';
import { getDefaultMaterial, setDefaultMaterial } from '../../scene/materials/default-material.js';
import { StandardMaterial } from '../../scene/materials/standard-material.js';
import { FEATURE_DEFAULT_MATERIAL } from './constants.js';

/**
 * A {@link StandardMaterial} as the default material, used for meshes without a material, such as
 * render components of a primitive type created without one, so that they render lit by the lights
 * and the environment of the scene. Without it, and without {@link AppOptions#defaultMaterial},
 * meshes without a material are not rendered. {@link AppOptions#defaultMaterial} takes precedence
 * over it.
 *
 * @type {Feature}
 * @category Graphics
 * @example
 * const options = new AppOptions();
 * options.features = [featureRender, featureLights, featureDefaultMaterial];
 */
export const featureDefaultMaterial = /* #__PURE__ */ new Feature({
    // #if _DEBUG
    name: FEATURE_DEFAULT_MATERIAL,
    // #endif
    // makes a StandardMaterial the default material of the device, unless the application set one
    install: (host) => {
        const device = host.graphicsDevice;
        if (!getDefaultMaterial(device)) {
            const material = new StandardMaterial();
            material.name = 'Default Material';
            setDefaultMaterial(device, material);
        }
    }
});
