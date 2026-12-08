import { Debug } from '../../../core/debug.js';
import { SYSTEMORDER_LAYOUTCHILD } from '../constants.js';
import { ComponentSystem } from '../system.js';
import { LayoutChildComponent } from './component.js';
import { FEATURE_UI } from '../../features/constants.js';
import { hasFeature } from '../../../scene/features/constants.js';

/**
 * @import { AppBase } from '../../app-base.js'
 */

/**
 * Manages the {@link LayoutChildComponent}s of an application. Reach it through
 * `app.systems.layoutchild`; components are created with {@link Entity#addComponent}, never by
 * calling the system directly.
 *
 * @category User Interface
 */
class LayoutChildComponentSystem extends ComponentSystem {
    /** @ignore */
    static order = SYSTEMORDER_LAYOUTCHILD;

    /**
     * Create a new LayoutChildComponentSystem instance.
     *
     * @param {AppBase} app - The application.
     * @ignore
     */
    constructor(app) {
        super(app);

        this.id = 'layoutchild';

        Debug.assert(hasFeature(app.graphicsDevice, FEATURE_UI), 'The layout child component system is installed by featureUi. Add it to AppOptions#features instead of listing the system in AppOptions#componentSystems.');

        this.ComponentType = LayoutChildComponent;
    }

    initializeComponentData(component, data, properties) {
        if (data.enabled !== undefined) component.enabled = data.enabled;
        if (data.minWidth !== undefined) component.minWidth = data.minWidth;
        if (data.minHeight !== undefined) component.minHeight = data.minHeight;
        if (data.maxWidth !== undefined) component.maxWidth = data.maxWidth;
        if (data.maxHeight !== undefined) component.maxHeight = data.maxHeight;
        if (data.fitWidthProportion !== undefined) component.fitWidthProportion = data.fitWidthProportion;
        if (data.fitHeightProportion !== undefined) component.fitHeightProportion = data.fitHeightProportion;
        if (data.excludeFromLayout !== undefined) component.excludeFromLayout = data.excludeFromLayout;

        // pass an empty properties list as the enabled state is initialized above
        super.initializeComponentData(component, data, []);
    }

    cloneComponent(entity, clone) {
        const layoutChild = entity.layoutchild;

        return this.addComponent(clone, {
            enabled: layoutChild.enabled,
            minWidth: layoutChild.minWidth,
            minHeight: layoutChild.minHeight,
            maxWidth: layoutChild.maxWidth,
            maxHeight: layoutChild.maxHeight,
            fitWidthProportion: layoutChild.fitWidthProportion,
            fitHeightProportion: layoutChild.fitHeightProportion,
            excludeFromLayout: layoutChild.excludeFromLayout
        });
    }
}

export { LayoutChildComponentSystem };
