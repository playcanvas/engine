import { DebugHelper } from '../../core/debug.js';
import { Feature } from '../../scene/features/feature.js';
import { I18n } from '../i18n/i18n.js';
import { FEATURE_I18N } from './constants.js';

/**
 * @import { AppBase } from '../app-base.js'
 */

/**
 * Localization: translated texts of {@link ElementComponent#key}, localized assets, and the
 * localization assets of a project, all handled by {@link AppBase#i18n}. Add it to
 * {@link AppOptions#features} to localize an application. Without it, `app.i18n` does not exist.
 *
 * @type {Feature}
 * @category User Interface
 * @example
 * const options = new AppOptions();
 * options.features = [featureI18n];
 */
export const featureI18n = /* #__PURE__ */ new Feature({
    // creates the localization of the application
    install: (host) => {
        const app = /** @type {AppBase} */ (host);
        app.setI18n(new I18n(app));
    }
});
DebugHelper.setName(featureI18n, FEATURE_I18N);
