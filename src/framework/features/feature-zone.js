import { DebugHelper } from '../../core/debug.js';
import { Feature } from '../../scene/features/feature.js';
import { ZoneComponentSystem } from '../components/zone/system.js';
import { FEATURE_ZONE } from './constants.js';

/**
 * Zones: the {@link ZoneComponent}, with its component system, which defines a box-shaped area
 * in world space. Add it to {@link AppOptions#features} to use zone components.
 *
 * @type {Feature}
 * @ignore
 */
export const featureZone = /* #__PURE__ */ new Feature({
    componentSystems: [ZoneComponentSystem]
});
DebugHelper.setName(featureZone, FEATURE_ZONE);
