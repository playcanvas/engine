import { DebugHelper } from '../../core/debug.js';
import { Feature } from '../../scene/features/feature.js';
import { ModelComponentSystem } from '../components/model/system.js';
import { ModelHandler } from '../handlers/model.js';
import { FEATURE_MODEL } from './constants.js';

/**
 * @import { AppBase } from '../app-base.js'
 */

/**
 * Models: the {@link ModelComponent}, with its component system, and the loading of `model`
 * assets. The model component is the legacy way to render meshes, replaced by the
 * {@link RenderComponent}. Add it to {@link AppOptions#features} to use model components, such as
 * in projects that still have them.
 *
 * @type {Feature}
 * @category Graphics
 * @example
 * const options = new AppOptions();
 * options.features = [featureModel];
 */
export const featureModel = /* #__PURE__ */ new Feature({
    componentSystems: [ModelComponentSystem],
    // the handler of model assets
    install: (host) => {
        const app = /** @type {AppBase} */ (host);
        app.loader.addHandler('model', new ModelHandler(app));
    }
});
DebugHelper.setName(featureModel, FEATURE_MODEL);
