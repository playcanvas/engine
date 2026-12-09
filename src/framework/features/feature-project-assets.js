import { DebugHelper } from '../../core/debug.js';
import { Feature } from '../../scene/features/feature.js';
import { FolderHandler } from '../handlers/folder.js';
import { HierarchyHandler } from '../handlers/hierarchy.js';
import { MaterialHandler } from '../handlers/material.js';
import { SceneHandler } from '../handlers/scene.js';
import { TemplateHandler } from '../handlers/template.js';
import { FEATURE_PROJECT_ASSETS } from './constants.js';

/**
 * @import { AppBase } from '../app-base.js'
 */

/**
 * The loading of the assets of a project in the formats the Editor stores: `scene` and
 * `hierarchy` assets, the scenes {@link AppBase#scenes} loads, `template` assets, `material`
 * assets, the JSON definitions of materials, and `folder` assets. Add it to
 * {@link AppOptions#features} to load scenes, templates or material assets. Applications that
 * create their content in code and load glTF files do not need it.
 *
 * @type {Feature}
 * @category Asset
 * @example
 * const options = new AppOptions();
 * options.features = [featureProjectAssets];
 */
export const featureProjectAssets = /* #__PURE__ */ new Feature({
    // the handlers of the assets of a project
    install: (host) => {
        const app = /** @type {AppBase} */ (host);
        app.loader.addHandler('scene', new SceneHandler(app));
        app.loader.addHandler('hierarchy', new HierarchyHandler(app));
        app.loader.addHandler('template', new TemplateHandler(app));
        app.loader.addHandler('material', new MaterialHandler(app));
        app.loader.addHandler('folder', new FolderHandler(app));
    }
});
DebugHelper.setName(featureProjectAssets, FEATURE_PROJECT_ASSETS);
