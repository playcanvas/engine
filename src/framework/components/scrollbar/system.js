import { Debug } from '../../../core/debug.js';
import { SYSTEMORDER_SCROLLBAR } from '../constants.js';
import { ComponentSystem } from '../system.js';
import { ScrollbarComponent } from './component.js';
import { FEATURE_UI } from '../../features/constants.js';
import { hasFeature } from '../../../scene/features/constants.js';

/**
 * @import { AppBase } from '../../app-base.js'
 */

const _properties = ['orientation', 'value', 'handleSize', 'handleEntity'];

/**
 * Manages the {@link ScrollbarComponent}s of an application. Reach it through
 * `app.systems.scrollbar`; components are created with {@link Entity#addComponent}, never by
 * calling the system directly.
 *
 * @category User Interface
 */
class ScrollbarComponentSystem extends ComponentSystem {
    /** @ignore */
    static order = SYSTEMORDER_SCROLLBAR;

    /**
     * Create a new ScrollbarComponentSystem.
     *
     * @param {AppBase} app - The application.
     * @ignore
     */
    constructor(app) {
        super(app);

        this.id = 'scrollbar';

        Debug.assert(hasFeature(app.graphicsDevice, FEATURE_UI), 'The scrollbar component system is installed by featureUi. Add it to AppOptions#features instead of listing the system in AppOptions#componentSystems.');

        this.ComponentType = ScrollbarComponent;

        this.on('add', this._onAddComponent, this);
        this.on('beforeremove', this.onBeforeRemove, this);
    }

    initializeComponentData(component, data, properties) {
        for (let i = 0; i < _properties.length; i++) {
            const property = _properties[i];
            if (data.hasOwnProperty(property)) {
                component[property] = data[property];
            }
        }

        super.initializeComponentData(component, data);
    }

    cloneComponent(entity, clone) {
        const c = entity.scrollbar;

        const data = {
            enabled: c.enabled
        };

        for (let i = 0; i < _properties.length; i++) {
            const property = _properties[i];
            data[property] = c[property];
        }

        return this.addComponent(clone, data);
    }

    _onAddComponent(entity) {
        entity.fire('scrollbar:add');
    }

    onBeforeRemove(entity, component) {
        component.onBeforeRemove();
    }
}

export { ScrollbarComponentSystem };
