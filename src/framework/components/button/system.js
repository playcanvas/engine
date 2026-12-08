import { Debug } from '../../../core/debug.js';
import { SYSTEMORDER_BUTTON } from '../constants.js';
import { ComponentSystem } from '../system.js';
import { ButtonComponent } from './component.js';
import { FEATURE_UI } from '../../features/constants.js';
import { hasFeature } from '../../../scene/features/constants.js';

/**
 * @import { AppBase } from '../../app-base.js'
 * @import { Entity } from '../../entity.js'
 * @import { Vec4 } from '../../../core/math/vec4.js'
 */

/**
 * Options of the `button` component accepted by {@link ButtonComponentSystem} that differ from the
 * properties of {@link ButtonComponent}. Each replaces the same-named property of the options that
 * {@link Entity#addComponent} derives from the component class; see
 * {@link ComponentOptionsOverrides}.
 *
 * @typedef {object} ButtonComponentOptionsOverrides
 * @property {Vec4 | number[]} [hitPadding] - Same as {@link ButtonComponent#hitPadding}, also
 * accepting an `[x, y, z, w]` array.
 * @ignore
 */

const _properties = [
    'imageEntity',
    'active',
    'hitPadding',
    'transitionMode',
    'hoverTint',
    'pressedTint',
    'inactiveTint',
    'fadeDuration',
    'hoverSpriteAsset',
    'hoverSpriteFrame',
    'pressedSpriteAsset',
    'pressedSpriteFrame',
    'inactiveSpriteAsset',
    'inactiveSpriteFrame'
];

/**
 * Manages the {@link ButtonComponent}s of an application. Reach it through `app.systems.button`;
 * components are created with {@link Entity#addComponent}, never by calling the system directly.
 *
 * @category User Interface
 */
class ButtonComponentSystem extends ComponentSystem {
    /** @ignore */
    static order = SYSTEMORDER_BUTTON;

    /**
     * Create a new ButtonComponentSystem.
     *
     * @param {AppBase} app - The application.
     * @ignore
     */
    constructor(app) {
        super(app);

        this.id = 'button';

        Debug.assert(hasFeature(app.graphicsDevice, FEATURE_UI), 'The button component system is installed by featureUi. Add it to AppOptions#features instead of listing the system in AppOptions#componentSystems.');

        this.ComponentType = ButtonComponent;

        this.on('beforeremove', this.onBeforeRemove, this);

        this.app.systems.on('update', this.onUpdate, this);
    }

    initializeComponentData(component, data, properties) {
        for (let i = 0; i < _properties.length; i++) {
            const property = _properties[i];
            // Guard on `undefined` rather than `hasOwnProperty` so that explicitly
            // passing `{ hoverTint: undefined }` does not clobber the class-field
            // default, matching the base initializer's behavior
            if (data[property] !== undefined) {
                component[property] = data[property];
            }
        }

        super.initializeComponentData(component, data);
    }

    cloneComponent(entity, clone) {
        const c = entity.button;

        const data = {
            enabled: c.enabled
        };

        for (let i = 0; i < _properties.length; i++) {
            const property = _properties[i];
            data[property] = c[property];
        }

        return this.addComponent(clone, data);
    }

    onUpdate(dt) {
        const components = this.store;

        for (const id in components) {
            const entity = components[id].entity;
            const component = entity.button;
            if (component.enabled && entity.enabled) {
                component.onUpdate();
            }
        }
    }

    onBeforeRemove(entity, component) {
        component.onBeforeRemove();
    }

    destroy() {
        super.destroy();

        this.app.systems.off('update', this.onUpdate, this);
    }
}

export { ButtonComponentSystem };
