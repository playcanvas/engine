import { DebugHelper } from '../../core/debug.js';
import { BatchManager } from '../../scene/batching/batch-manager.js';
import { Feature } from '../../scene/features/feature.js';
import { FEATURE_BATCHING } from './constants.js';

/**
 * @import { AppBase } from '../app-base.js'
 */

/**
 * Batching: {@link AppBase#batcher}, which merges the mesh instances of the components in a batch
 * group into fewer draw calls. Batch groups come from the project settings, or from
 * {@link BatchManager#addGroup}, and components join them with their `batchGroupId`. The batches
 * are generated on the first frame, and again when asked. Add it to {@link AppOptions#features}
 * to batch meshes.
 *
 * @type {Feature}
 * @category Graphics
 * @example
 * const options = new AppOptions();
 * options.features = [featureBatching];
 */
export const featureBatching = /* #__PURE__ */ new Feature({
    // creates the batch manager of the application, which generates the batches on the first frame
    install: (host) => {
        const app = /** @type {AppBase} */ (host);
        app._batcher = new BatchManager(app.graphicsDevice, app.root, app.scene);
        app.once('prerender', () => app._batcher?.generate());
    }
});
DebugHelper.setName(featureBatching, FEATURE_BATCHING);
