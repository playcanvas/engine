import { DebugHelper } from '../../core/debug.js';
import { Feature } from '../../scene/features/feature.js';
import { RenderComponentSystem } from '../components/render/system.js';
import { RenderHandler } from '../handlers/render.js';
import { FEATURE_RENDER } from './constants.js';

/**
 * @import { AppBase } from '../app-base.js'
 */

/**
 * Rendering meshes with the {@link RenderComponent}: its component system, and the loading of
 * `render` assets, each the meshes of one mesh of a glTF container. Add it to
 * {@link AppOptions#features} to use render components, including the entities
 * {@link ContainerResource#instantiateRenderEntity} creates, and primitive shapes such as boxes
 * and spheres. Applications that only draw user interfaces, sprites or gaussian splats do not
 * need it.
 *
 * @type {Feature}
 * @category Graphics
 * @example
 * const options = new AppOptions();
 * options.features = [featureRender];
 */
export const featureRender = /* #__PURE__ */ new Feature({
    componentSystems: [RenderComponentSystem],
    // the handler of render assets
    install: (host) => {
        const app = /** @type {AppBase} */ (host);
        app.loader.addHandler('render', new RenderHandler(app));
    }
});
DebugHelper.setName(featureRender, FEATURE_RENDER);
