import { Debug } from '../../core/debug.js';
import { Quat } from '../../core/math/quat.js';
import { Feature } from '../../scene/features/feature.js';
import { FEATURE_LEGACY_LIGHT_DIRECTION } from './constants.js';

/**
 * @import { AppBase } from '../app-base.js'
 */

/**
 * The light direction of engine V2, for applications whose light rotations are not converted yet.
 * Lights shine along the negative z-axis of their entity, its {@link GraphNode#forward}, the axis
 * {@link GraphNode#lookAt} aims. With this feature, directional and spot lights shine along the
 * negative y-axis of their entity instead, as they did in engine V2, and the shadows, cookies and
 * area shapes of all lights keep their V2 orientation. glTF lights then keep the child entity
 * that turns them to the glTF direction.
 *
 * Add it to {@link AppOptions#features} while an application moves to the current direction.
 * Rotating a light by -90 degrees around its local x-axis keeps its lighting - subtract 90 from
 * the x Euler angle, or drop the `rotateLocal(90, 0, 0)` that followed `lookAt` - and an area
 * light also swaps the y and z of its entity scale. {@link featureLegacy} brings it, with the
 * other deprecated APIs. {@link featureAll} does not. Debug builds report its deprecation when it
 * is installed.
 *
 * @type {Feature}
 * @category Graphics
 * @example
 * const options = new AppOptions();
 * options.features = [featureAll, featureLegacyLightDirection];
 */
export const featureLegacyLightDirection = /* #__PURE__ */ new Feature({
    // #if _DEBUG
    name: FEATURE_LEGACY_LIGHT_DIRECTION,
    // #endif
    // lights created from now on turn their frame, along whose negative z-axis they shine, by
    // -90 degrees around their x-axis, so they shine along the negative y-axis of their entity
    install: (host) => {
        Debug.deprecated('featureLegacyLightDirection keeps lights shining along the negative y-axis of their entity, as in engine V2. Lights shine along the negative z-axis of their entity: rotate them by -90 degrees around their local x-axis (subtract 90 from the x Euler angle), and remove the feature.');

        const app = /** @type {AppBase} */ (host);
        app.scene._lightFrame = new Quat().setFromEulerAngles(-90, 0, 0);
    }
});
