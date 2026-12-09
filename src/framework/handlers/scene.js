import { Debug } from '../../core/debug.js';
import { SceneUtils } from './scene-utils.js';
import { SceneParser } from '../parsers/scene.js';
import { ResourceHandler } from './handler.js';
import { hasFeature } from '../../scene/features/constants.js';
import { FEATURE_PROJECT_ASSETS } from '../features/constants.js';

/**
 * @import { AppBase } from '../app-base.js'
 */

/**
 * Resource handler for the `scene` asset type. Loads a PlayCanvas scene JSON file, instantiates
 * its entity hierarchy as the root of {@link AppBase#scene} and applies the scene's settings.
 *
 * @category Asset
 */
class SceneHandler extends ResourceHandler {
    /**
     * Create a new SceneHandler instance.
     *
     * @param {AppBase} app - The running {@link AppBase}.
     * @ignore
     */
    constructor(app) {
        super(app, 'scene');

        Debug.assert(hasFeature(app.graphicsDevice, FEATURE_PROJECT_ASSETS), 'The scene handler is installed by featureProjectAssets. Add it to AppOptions#features instead of listing the handler in AppOptions#resourceHandlers.');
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

        // set scene root
        const scene = this._app.scene;
        scene.root = parent;

        this._app.applySceneSettings(data.settings);

        // re-enable script initialization
        if (scripts) scripts.preloading = false;

        return scene;
    }
}

export { SceneHandler };
