import { Debug } from '../../../core/debug.js';
import { TRACEID_ELEMENT } from '../../../core/constants.js';
import {
    FUNC_ALWAYS, FUNC_EQUAL, STENCILOP_DECREMENT, STENCILOP_INCREMENT, STENCILOP_REPLACE
} from '../../../platform/graphics/constants.js';
import { StencilParameters } from '../../../platform/graphics/stencil-parameters.js';

/**
 * @import { AppBase } from '../../app-base.js'
 * @import { ElementComponent } from './component.js'
 * @import { Entity } from '../../entity.js'
 */

/**
 * Finds the element that renders last in the hierarchy below an entity.
 *
 * @param {Entity} entity - The entity.
 * @returns {Entity|null} The entity of the element, or null if there is none.
 */
const getLastChild = (entity) => {
    const children = entity.children;
    let last = null;
    for (let i = 0; i < children.length; i++) {
        if (children[i].element) {
            last = children[i];
        }
    }

    return last && (getLastChild(last) ?? last);
};

/**
 * Keeps the stencil state of masks and the elements they mask up to date.
 *
 * A mask is an image element that writes a value into the stencil buffer where it renders, and
 * the elements below it in the hierarchy render only where the stencil buffer holds that value. A
 * mask that is not inside another mask writes 1, and a mask inside another mask increments the
 * value of that mask, so it renders only inside it. Once the elements below a mask have rendered,
 * its unmask mesh instance decrements the value again, so that the elements after the mask are not
 * clipped by it.
 *
 * When an element moves in the hierarchy, or an image element becomes a mask or stops being one,
 * the hierarchy below its top-level element is queued, and its stencil state is updated once
 * before the next frame is rendered.
 *
 * @ignore
 */
class ElementMasks {
    /**
     * @type {AppBase}
     * @private
     */
    _app;

    /**
     * The top-level entities of the hierarchies whose stencil state needs an update.
     *
     * @type {Entity[]}
     * @private
     */
    _dirtyRoots = [];

    /**
     * @param {AppBase} app - The application.
     */
    constructor(app) {
        this._app = app;
    }

    destroy() {
        this._app.off('prerender', this.update, this);
        this._dirtyRoots.length = 0;
    }

    /**
     * Queues the hierarchy of an element for an update of its stencil state before the next frame
     * is rendered.
     *
     * @param {ElementComponent} element - The element.
     */
    markDirty(element) {
        const roots = this._dirtyRoots;
        let current = element.entity;
        while (current) {
            // the top-level element is the one whose parent is a screen, or which has no parent
            const next = current.parent;
            if ((next === null || next.screen) && current.element) {
                if (!roots.length) {
                    this._app.once('prerender', this.update, this);
                    Debug.trace(TRACEID_ELEMENT, 'register prerender');
                }

                // the hierarchy of the top-level element includes the element
                const i = roots.indexOf(element.entity);
                if (i >= 0) {
                    roots.splice(i, 1);
                }
                if (roots.indexOf(current) < 0) {
                    roots.push(current);
                }
                Debug.trace(TRACEID_ELEMENT, `set prerender root to: ${current.name}`);
            }

            current = next;
        }
    }

    /**
     * Updates the stencil state of the queued hierarchies now. This runs before each frame that
     * follows a change, and the batcher also calls it, as it can batch before that.
     */
    update() {
        const roots = this._dirtyRoots;
        for (let i = 0; i < roots.length; i++) {
            const root = roots[i];
            Debug.trace(TRACEID_ELEMENT, `prerender from: ${root.name}`);

            // the element may have been removed since its hierarchy was queued
            const element = root.element;
            if (element) {
                this._updateElement(element, this._findMask(root), 1);
            }
        }

        roots.length = 0;
    }

    /**
     * Sets the draw order of the unmask mesh instance of a mask, so that it renders after the
     * elements below the mask. Call it once the screen has synced the draw order of its elements.
     *
     * @param {ElementComponent} element - The element of the mask.
     */
    updateUnmaskDrawOrder(element) {
        const renderable = element._image._renderable;
        const unmaskMeshInstance = renderable.unmaskMeshInstance;

        // The unmask renders midway between the last element below the mask and the next one.
        // The offset is reduced a little each time, so that masks that end on the same element
        // unmask in the right order.
        const lastChild = getLastChild(element.entity);
        if (lastChild) {
            unmaskMeshInstance.drawOrder = lastChild.element.drawOrder + this._getMaskOffset(lastChild.element);
        } else {
            unmaskMeshInstance.drawOrder = renderable.meshInstance.drawOrder + this._getMaskOffset(element);
        }
        Debug.trace(TRACEID_ELEMENT, 'setDrawOrder: ', unmaskMeshInstance.name, unmaskMeshInstance.drawOrder);
    }

    /**
     * Finds the mask an entity is inside, below its screen.
     *
     * @param {Entity} entity - The entity.
     * @returns {Entity|null} The entity of the closest mask above it, or null if there is none.
     * @private
     */
    _findMask(entity) {
        let parent = entity._parent;
        while (parent && !parent.screen) {
            if (parent.element?.mask) {
                return parent;
            }
            parent = parent._parent;
        }

        return null;
    }

    /**
     * Sets the stencil state of an element and the elements below it.
     *
     * @param {ElementComponent} element - The element.
     * @param {Entity|null} mask - The entity of the mask the element is inside, or null.
     * @param {number} depth - The value that a mask at this level writes if it is not inside
     * another mask.
     * @private
     */
    _updateElement(element, mask, depth) {
        element._maskedBy = mask;
        const maskRef = mask ? mask.element._image._maskRef : 0;

        if (element.mask) {
            // a mask inside another mask increments its value, any other mask replaces the value
            const stencil = mask ?
                new StencilParameters({ ref: maskRef, func: FUNC_EQUAL, zpass: STENCILOP_INCREMENT }) :
                new StencilParameters({ ref: depth, func: FUNC_ALWAYS, zpass: STENCILOP_REPLACE });
            this._setStencil(element, stencil, maskRef);
            element._image._maskRef = depth;

            Debug.trace(TRACEID_ELEMENT, `masking from: ${element.entity.name} with ${mask ? maskRef + 1 : depth}`);

            depth++;
            mask = element.entity;
        } else if (mask) {
            Debug.trace(TRACEID_ELEMENT, `masking: ${element.entity.name} with ${maskRef}`);
            this._setStencil(element, new StencilParameters({ ref: maskRef, func: FUNC_EQUAL }), maskRef);
        } else {
            Debug.trace(TRACEID_ELEMENT, `no masking on: ${element.entity.name}`);
            this._setStencil(element, null, maskRef);
        }

        const children = element.entity.children;
        for (let i = 0; i < children.length; i++) {
            const child = children[i].element;
            if (child) {
                this._updateElement(child, mask, depth);
            }
        }
    }

    /**
     * Sets the stencil parameters of the mesh instances of an image or text element.
     *
     * @param {ElementComponent} element - The element.
     * @param {StencilParameters|null} stencil - The stencil parameters.
     * @param {number} maskRef - The value of the mask the element is inside, or 0.
     * @private
     */
    _setStencil(element, stencil, maskRef) {
        const image = element._image;
        if (image) {
            const renderable = image._renderable;
            renderable.setStencil(stencil);

            // the unmask of a mask restores the value of the mask it is inside
            if (renderable.unmaskMeshInstance) {
                renderable.setUnmaskStencil(new StencilParameters({
                    ref: maskRef + 1,
                    func: FUNC_EQUAL,
                    zpass: STENCILOP_DECREMENT
                }));
            }
        } else {
            element._text?._renderable?.setStencil(stencil);
        }
    }

    /**
     * Returns the offset of the draw order of an unmask from the element it renders after. It
     * counts down from 0.5 within each frame.
     *
     * @param {ElementComponent} element - The element the unmask renders after.
     * @returns {number} The offset.
     * @private
     */
    _getMaskOffset(element) {
        const frame = this._app.frame;
        if (element._maskOffsetFrame !== frame) {
            element._maskOffset = 0.5;
            element._maskOffsetFrame = frame;
        }
        const offset = element._maskOffset;
        element._maskOffset -= 0.001;
        return offset;
    }
}

export { ElementMasks };
