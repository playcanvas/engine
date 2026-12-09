import { Debug } from '../../core/debug.js';
import { ResourceHandler } from './handler.js';
import { hasFeature } from '../../scene/features/constants.js';
import { FEATURE_PROJECT_ASSETS } from '../features/constants.js';

/**
 * Resource handler for the `folder` asset type. Folders only group other assets, so this handler
 * produces no resource.
 *
 * @ignore
 */
class FolderHandler extends ResourceHandler {
    constructor(app) {
        super(app, 'folder');

        Debug.assert(hasFeature(app.graphicsDevice, FEATURE_PROJECT_ASSETS), 'The folder handler is installed by featureProjectAssets. Add it to AppOptions#features instead of listing the handler in AppOptions#resourceHandlers.');
    }

    load(url, callback) {
        callback(null, null);
    }
}

export { FolderHandler };
