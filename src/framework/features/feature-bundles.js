import { DebugHelper } from '../../core/debug.js';
import { Feature } from '../../scene/features/feature.js';
import { BundleRegistry } from '../bundle/bundle-registry.js';
import { BundleHandler } from '../handlers/bundle.js';
import { FEATURE_BUNDLES } from './constants.js';

/**
 * @import { AppBase } from '../app-base.js'
 */

/**
 * Asset bundles: the loading of `bundle` assets, tar archives of the files of other assets, and
 * the loading of those assets from their bundles. Add it to {@link AppOptions#features} to use
 * bundle assets. Without it, assets load from their own files.
 *
 * @type {Feature}
 * @category Asset
 * @example
 * const options = new AppOptions();
 * options.features = [featureBundles];
 */
export const featureBundles = /* #__PURE__ */ new Feature({
    // creates the bundle registry of the application, and registers the handler of bundle
    // assets
    install: (host) => {
        const app = /** @type {AppBase} */ (host);
        app.bundles = new BundleRegistry(app.assets);
        app.loader.addHandler('bundle', new BundleHandler(app));
    }
});
DebugHelper.setName(featureBundles, FEATURE_BUNDLES);
