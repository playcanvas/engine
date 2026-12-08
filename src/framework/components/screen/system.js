import { Debug } from '../../../core/debug.js';
import { IndexedList } from '../../../core/indexed-list.js';
import { Vec2 } from '../../../core/math/vec2.js';
import { SYSTEMORDER_SCREEN } from '../constants.js';
import { ComponentSystem } from '../system.js';
import { ScreenComponent } from './component.js';
import { FEATURE_UI } from '../../features/constants.js';
import { hasFeature } from '../../../scene/features/constants.js';

/**
 * @import { AppBase } from '../../app-base.js'
 * @import { Entity } from '../../entity.js'
 */

/**
 * Options of the `screen` component accepted by {@link ScreenComponentSystem} that differ from the
 * properties of {@link ScreenComponent}. Each replaces the same-named property of the options that
 * {@link Entity#addComponent} derives from the component class; see
 * {@link ComponentOptionsOverrides}.
 *
 * @typedef {object} ScreenComponentOptionsOverrides
 * @property {Vec2 | number[]} [referenceResolution] - Same as
 * {@link ScreenComponent#referenceResolution}, also accepting an `[width, height]` array.
 * @property {Vec2 | number[]} [resolution] - Same as {@link ScreenComponent#resolution}, also
 * accepting an `[width, height]` array.
 * @ignore
 */

/**
 * Manages the {@link ScreenComponent}s of an application. Reach it through `app.systems.screen`;
 * components are created with {@link Entity#addComponent}, never by calling the system directly.
 *
 * @category User Interface
 */
class ScreenComponentSystem extends ComponentSystem {
    /** @ignore */
    static order = SYSTEMORDER_SCREEN;

    /**
     * Create a new ScreenComponentSystem instance.
     *
     * @param {AppBase} app - The application.
     * @ignore
     */
    constructor(app) {
        super(app);

        this.id = 'screen';

        Debug.assert(hasFeature(app.graphicsDevice, FEATURE_UI), 'The screen component system is installed by featureUi. Add it to AppOptions#features instead of listing the system in AppOptions#componentSystems.');

        this.ComponentType = ScreenComponent;

        this.windowResolution = new Vec2();

        // queue of callbacks
        this._drawOrderSyncQueue = new IndexedList();

        this.app.graphicsDevice.on('resizecanvas', this._onResize, this);

        this.app.systems.on('update', this._onUpdate, this);

        this.on('beforeremove', this.onBeforeRemove, this);
    }

    initializeComponentData(component, data, properties) {
        if (data.priority !== undefined) component.priority = data.priority;
        if (data.screenSpace !== undefined) component.screenSpace = data.screenSpace;
        component.cull = component.screenSpace;
        if (data.scaleMode !== undefined) component.scaleMode = data.scaleMode;
        if (data.scaleBlend !== undefined) component.scaleBlend = data.scaleBlend;
        if (data.resolution !== undefined) {
            if (data.resolution instanceof Vec2) {
                component._resolution.copy(data.resolution);
            } else {
                component._resolution.set(data.resolution[0], data.resolution[1]);
            }
            component.resolution = component._resolution;
        }
        if (data.referenceResolution !== undefined) {
            if (data.referenceResolution instanceof Vec2) {
                component._referenceResolution.copy(data.referenceResolution);
            } else {
                component._referenceResolution.set(data.referenceResolution[0], data.referenceResolution[1]);
            }
            component.referenceResolution = component._referenceResolution;
        }

        // Update any existing element components in the hierarchy that don't have a screen yet.
        // This handles cases where element components were added before the screen component.
        this._updateDescendantElements(component.entity, component.entity);

        // queue up a draw order sync
        component.syncDrawOrder();
        super.initializeComponentData(component, data);
    }

    _updateDescendantElements(entity, screenEntity) {
        const children = entity.children;
        for (let i = 0; i < children.length; i++) {
            const child = children[i];
            if (child.element && !child.element.screen) {
                child.element._updateScreen(screenEntity);
            }
            // Continue traversing unless this child has its own screen component
            if (!child.screen) {
                this._updateDescendantElements(child, screenEntity);
            }
        }
    }

    destroy() {
        super.destroy();

        this.app.graphicsDevice.off('resizecanvas', this._onResize, this);
        this.app.systems.off('update', this._onUpdate, this);
    }

    _onUpdate(dt) {
        const components = this.store;

        for (const id in components) {
            if (components[id].entity.screen.update) components[id].entity.screen.update(dt);
        }
    }

    _onResize(width, height) {
        this.windowResolution.x = width;
        this.windowResolution.y = height;
    }

    cloneComponent(entity, clone) {
        const screen = entity.screen;

        return this.addComponent(clone, {
            enabled: screen.enabled,
            screenSpace: screen.screenSpace,
            scaleMode: screen.scaleMode,
            scaleBlend: screen.scaleBlend,
            priority: screen.priority,
            resolution: screen.resolution.clone(),
            referenceResolution: screen.referenceResolution.clone()
        });
    }

    onBeforeRemove(entity, component) {
        component.onBeforeRemove();
    }

    processDrawOrderSyncQueue() {
        const list = this._drawOrderSyncQueue.list();

        for (let i = 0; i < list.length; i++) {
            const item = list[i];
            item.callback.call(item.scope);
        }
        this._drawOrderSyncQueue.clear();
    }

    queueDrawOrderSync(id, fn, scope) {
        // first queued sync this frame
        // attach an event listener
        if (!this._drawOrderSyncQueue.list().length) {
            this.app.once('prerender', this.processDrawOrderSyncQueue, this);
        }

        if (!this._drawOrderSyncQueue.has(id)) {
            this._drawOrderSyncQueue.push(id, {
                callback: fn,
                scope: scope
            });
        }
    }
}

export { ScreenComponentSystem };
