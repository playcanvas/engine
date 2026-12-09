import { DebugHelper } from '../../core/debug.js';
import { Feature } from '../../scene/features/feature.js';
import { ScriptComponentSystem } from '../components/script/system.js';
import { ScriptHandler } from '../handlers/script.js';
import { ScriptRegistry } from '../script/script-registry.js';
import { FEATURE_SCRIPTS } from './constants.js';

/**
 * @import { AppBase } from '../app-base.js'
 */

/**
 * Scripts: the {@link ScriptComponent} with its component system, the {@link ScriptRegistry} of
 * the application, {@link AppBase#scripts}, and the loading of `script` assets, classic scripts
 * and ES modules. The code libraries of a project load as scripts too, so they need it as well.
 * Add it to {@link AppOptions#features} to use scripts. Without it, the application has no script
 * registry, and {@link createScript} and {@link registerScript} cannot register scripts.
 *
 * @type {Feature}
 * @category Script
 * @example
 * const options = new AppOptions();
 * options.features = [featureScripts];
 */
export const featureScripts = /* #__PURE__ */ new Feature({
    componentSystems: [ScriptComponentSystem],
    // creates the script registry of the application, and the handler that loads scripts into it
    install: (host) => {
        const app = /** @type {AppBase} */ (host);
        app._scripts = new ScriptRegistry(app);
        app.loader.addHandler('script', new ScriptHandler(app));
    }
});
DebugHelper.setName(featureScripts, FEATURE_SCRIPTS);
