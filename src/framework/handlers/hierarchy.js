import { Debug } from '../../core/debug.js';
import { SceneParser } from '../parsers/scene.js';
import { SceneUtils } from './scene-utils.js';
import { ResourceHandler } from './handler.js';
import { hasFeature } from '../../scene/features/constants.js';
import { FEATURE_PROJECT_ASSETS } from '../features/constants.js';

/**
 * @import { AppBase } from '../app-base.js'
 */

/**
 * Resource handler for the `hierarchy` asset type. Loads a PlayCanvas scene JSON file and
 * instantiates its entity hierarchy, returning the root {@link Entity} without making it the
 * active scene.
 *
 * @ignore
 */
class HierarchyHandler extends ResourceHandler {
    /**
     * @param {AppBase} app - The running {@link AppBase}.
     */
    constructor(app) {
        super(app, 'hierarchy');

        Debug.assert(hasFeature(app.graphicsDevice, FEATURE_PROJECT_ASSETS), 'The hierarchy handler is installed by featureProjectAssets. Add it to AppOptions#features instead of listing the handler in AppOptions#resourceHandlers.');
    }

    load(url, callback) {
        SceneUtils.load(url, this.maxRetries, callback);
    }

    open(url, data) {
        // prevent script initialization until entire scene is open
        const scripts = this._app.systems.script;
        if (scripts) scripts.preloading = true;

        const parser = new SceneParser(this._app, false);
        const parent = parser.parse(data);

        // re-enable script initialization
        if (scripts) scripts.preloading = false;

        return parent;
    }
}

export { HierarchyHandler };
