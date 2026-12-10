import { Component } from '../component.js';

/**
 * The LayoutChildComponent enables an {@link Entity} to control the sizing and fitting behavior
 * applied to it by its parent {@link LayoutGroupComponent}. It allows per-child overrides of
 * minimum and maximum dimensions as well as fit proportions.
 *
 * You should never need to use the LayoutChildComponent constructor directly. To add a
 * LayoutChildComponent to an {@link Entity}, use {@link Entity#addComponent}:
 *
 * ```javascript
 * const entity = new Entity();
 * entity.addComponent('element', {
 *     type: ELEMENTTYPE_IMAGE
 * });
 * entity.addComponent('layoutchild', {
 *     minWidth: 50,
 *     maxWidth: 200,
 *     fitWidthProportion: 1
 * });
 * ```
 *
 * Once the LayoutChildComponent is added to the entity, you can access it via the
 * {@link Entity#layoutchild} property:
 *
 * ```javascript
 * entity.layoutchild.minWidth = 80; // Increase the minimum width
 *
 * console.log(entity.layoutchild.minWidth); // Get the minimum width and print it
 * ```
 *
 * Needs {@link featureUi}, listed in {@link AppOptions#features}.
 *
 * @hideconstructor
 * @category User Interface
 */
class LayoutChildComponent extends Component {
    /** @private */
    _minWidth = 0;

    /** @private */
    _minHeight = 0;

    /**
     * @type {number|null}
     * @private
     */
    _maxWidth = null;

    /**
     * @type {number|null}
     * @private
     */
    _maxHeight = null;

    /** @private */
    _fitWidthProportion = 0;

    /** @private */
    _fitHeightProportion = 0;

    /** @private */
    _excludeFromLayout = false;

    /**
     * Sets the minimum width the element should be rendered at.
     *
     * @type {number}
     */
    set minWidth(value) {
        if (value !== this._minWidth) {
            this._minWidth = value;
            this.fire('resize');
        }
    }

    /**
     * Gets the minimum width the element should be rendered at.
     *
     * @type {number}
     */
    get minWidth() {
        return this._minWidth;
    }

    /**
     * Sets the minimum height the element should be rendered at.
     *
     * @type {number}
     */
    set minHeight(value) {
        if (value !== this._minHeight) {
            this._minHeight = value;
            this.fire('resize');
        }
    }

    /**
     * Gets the minimum height the element should be rendered at.
     *
     * @type {number}
     */
    get minHeight() {
        return this._minHeight;
    }

    /**
     * Sets the maximum width the element should be rendered at.
     *
     * @type {number|null}
     */
    set maxWidth(value) {
        if (value !== this._maxWidth) {
            this._maxWidth = value;
            this.fire('resize');
        }
    }

    /**
     * Gets the maximum width the element should be rendered at.
     *
     * @type {number|null}
     */
    get maxWidth() {
        return this._maxWidth;
    }

    /**
     * Sets the maximum height the element should be rendered at.
     *
     * @type {number|null}
     */
    set maxHeight(value) {
        if (value !== this._maxHeight) {
            this._maxHeight = value;
            this.fire('resize');
        }
    }

    /**
     * Gets the maximum height the element should be rendered at.
     *
     * @type {number|null}
     */
    get maxHeight() {
        return this._maxHeight;
    }

    /**
     * Sets the amount of additional horizontal space that the element should take up, if necessary to
     * satisfy a Stretch/Shrink fitting calculation. This is specified as a proportion, taking into
     * account the proportion values of other siblings.
     *
     * @type {number}
     */
    set fitWidthProportion(value) {
        if (value !== this._fitWidthProportion) {
            this._fitWidthProportion = value;
            this.fire('resize');
        }
    }

    /**
     * Gets the amount of additional horizontal space that the element should take up, if necessary to
     * satisfy a Stretch/Shrink fitting calculation.
     *
     * @type {number}
     */
    get fitWidthProportion() {
        return this._fitWidthProportion;
    }

    /**
     * Sets the amount of additional vertical space that the element should take up, if necessary to
     * satisfy a Stretch/Shrink fitting calculation. This is specified as a proportion, taking into
     * account the proportion values of other siblings.
     *
     * @type {number}
     */
    set fitHeightProportion(value) {
        if (value !== this._fitHeightProportion) {
            this._fitHeightProportion = value;
            this.fire('resize');
        }
    }

    /**
     * Gets the amount of additional vertical space that the element should take up, if necessary to
     * satisfy a Stretch/Shrink fitting calculation.
     *
     * @type {number}
     */
    get fitHeightProportion() {
        return this._fitHeightProportion;
    }

    /**
     * Sets whether the child will be excluded from all layout calculations.
     *
     * @type {boolean}
     */
    set excludeFromLayout(value) {
        if (value !== this._excludeFromLayout) {
            this._excludeFromLayout = value;
            this.fire('resize');
        }
    }

    /**
     * Gets whether the child will be excluded from all layout calculations.
     *
     * @type {boolean}
     */
    get excludeFromLayout() {
        return this._excludeFromLayout;
    }
}

export { LayoutChildComponent };
