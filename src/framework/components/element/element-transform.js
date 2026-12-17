import { Mat4 } from '../../../core/math/mat4.js';
import { Vec3 } from '../../../core/math/vec3.js';
import { Entity } from '../../entity.js';

/**
 * @import { ElementComponent } from './component.js'
 * @import { Quat } from '../../../core/math/quat.js'
 */

// An element places its entity with its anchor, pivot and margins. To do this, the element
// component replaces the methods of its entity that sync its transform and set its position. They
// run with `this` set to the entity.
//
// Under a screen, the parent space of an element is not its parent's world transform: it is the
// element's `_screenToWorld`, which adds the screen matrix, the elements above it and the anchor.
// Each method that sets the position from a world space position maps it through that instead.
//
// The margins and the local position describe the same placement, so each method that sets the
// position updates the margins from it. Other ways to change the local position, such as
// `translateLocal` and animation, leave the margins to be updated when the entity is synced.

const position = new Vec3();
const invParentWtm = new Mat4();

const depthOffset = new Vec3();
const pivotOffset = new Vec3();
const matA = new Mat4();
const matB = new Mat4();
const matC = new Mat4();

/**
 * Sets the world space position of an element.
 *
 * @this {Entity}
 * @param {number|Vec3} x - The x coordinate, or the position.
 * @param {number} [y] - The y coordinate.
 * @param {number} [z] - The z coordinate.
 */
function setPosition(x, y, z) {
    const element = /** @type {ElementComponent} */ (this.element);

    if (element.screen) {
        if (x instanceof Vec3) {
            position.copy(x);
        } else {
            position.set(x, y, z);
        }

        this.getWorldTransform(); // ensure hierarchy is up to date
        invParentWtm.copy(element._screenToWorld).invert();
        invParentWtm.transformPoint(position, this.localPosition);

        if (!this._dirtyLocal) {
            this._dirtifyLocal();
        }
    } else {
        Entity.prototype.setPosition.call(this, x, y, z);
    }

    element._calculateMargins(true, true);
}

/**
 * Sets the local space position of an element.
 *
 * @this {Entity}
 * @param {number|Vec3} x - The x coordinate, or the position.
 * @param {number} [y] - The y coordinate.
 * @param {number} [z] - The z coordinate.
 */
function setLocalPosition(x, y, z) {
    Entity.prototype.setLocalPosition.call(this, x, y, z);

    /** @type {ElementComponent} */ (this.element)._calculateMargins(true, true);
}

/**
 * Sets the world space position and rotation of an element.
 *
 * @this {Entity}
 * @param {Vec3} position - The world space position.
 * @param {Quat} rotation - The world space rotation.
 */
function setPositionAndRotation(position, rotation) {
    const element = /** @type {ElementComponent} */ (this.element);

    if (element.screen) {
        this.getWorldTransform(); // ensure hierarchy is up to date
        invParentWtm.copy(element._screenToWorld).invert();
        invParentWtm.transformPoint(position, this.localPosition);
        this.localRotation.setFromMat4(invParentWtm).mul(rotation);

        if (!this._dirtyLocal) {
            this._dirtifyLocal();
        }
    } else {
        Entity.prototype.setPositionAndRotation.call(this, position, rotation);
    }

    element._calculateMargins(true, true);
}

/**
 * Updates the local and world transforms of an element, and the transforms the element uses to
 * place itself on its screen. Replaces `GraphNode#_sync`.
 *
 * @this {Entity}
 */
function sync() {
    const element = /** @type {ElementComponent} */ (this.element);
    const screen = element.screen;

    if (screen) {
        if (element._anchorDirty) {
            let resx = 0;
            let resy = 0;
            let px = 0;
            let py = 1;

            if (this._parent && this._parent.element) {
                // use parent rect
                resx = this._parent.element.calculatedWidth;
                resy = this._parent.element.calculatedHeight;
                px = this._parent.element.pivot.x;
                py = this._parent.element.pivot.y;
            } else {
                // use screen rect
                const resolution = screen.screen.resolution;
                resx = resolution.x / screen.screen.scale;
                resy = resolution.y / screen.screen.scale;
            }

            element._anchorTransform.setTranslate(resx * (element.anchor.x - px), -(resy * (py - element.anchor.y)), 0);
            element._anchorDirty = false;
            element._calculateLocalAnchors();
        }

        // if element size is dirty
        // recalculate its size
        // WARNING: Order is important as calculateSize resets dirtyLocal
        // so this needs to run before resetting dirtyLocal to false below
        if (element._sizeDirty) {
            element._calculateSize(false, false);
        }
    }

    if (this._dirtyLocal) {
        this.localTransform.setTRS(this.localPosition, this.localRotation, this.localScale);
        element._calculateMargins(true, true);

        this._dirtyLocal = false;
    }

    if (!screen) {
        if (this._dirtyWorld) {
            element._cornersDirty = true;
            element._canvasCornersDirty = true;
            element._worldCornersDirty = true;
        }

        Entity.prototype._sync.call(this);
        return;
    }

    if (this._dirtyWorld) {
        if (this._parent === null) {
            this.worldTransform.copy(this.localTransform);
        } else {
            // transform element hierarchy
            if (this._parent.element) {
                element._screenToWorld.mul2(this._parent.element._modelTransform,
                    element._anchorTransform);
            } else {
                element._screenToWorld.copy(element._anchorTransform);
            }

            element._modelTransform.mul2(element._screenToWorld, this.localTransform);

            element._screenToWorld.mul2(screen.screen._screenMatrix, element._screenToWorld);

            if (!screen.screen.screenSpace) {
                element._screenToWorld.mul2(screen.worldTransform, element._screenToWorld);
            }

            this.worldTransform.mul2(element._screenToWorld, this.localTransform);

            // update parent world transform
            const parentWorldTransform = element._parentWorldTransform;
            parentWorldTransform.setIdentity();
            const parent = this._parent;
            if (parent && parent.element && parent !== screen) {
                matA.setTRS(Vec3.ZERO, parent.getLocalRotation(), parent.getLocalScale());
                parentWorldTransform.mul2(parent.element._parentWorldTransform, matA);
            }

            // update element transform
            // rotate and scale around pivot
            depthOffset.set(0, 0, this.localPosition.z);

            pivotOffset.set(element._absLeft + element._pivot.x * element.calculatedWidth,
                element._absBottom + element._pivot.y * element.calculatedHeight, 0);

            matA.setTranslate(-pivotOffset.x, -pivotOffset.y, -pivotOffset.z);
            matB.setTRS(depthOffset, this.getLocalRotation(), this.getLocalScale());
            matC.setTranslate(pivotOffset.x, pivotOffset.y, pivotOffset.z);

            element._screenTransform
            .mul2(element._parentWorldTransform, matC)
            .mul(matB)
            .mul(matA);

            element._cornersDirty = true;
            element._canvasCornersDirty = true;
            element._worldCornersDirty = true;
        }

        this._dirtyWorld = false;
    }
}

/**
 * Replaces the methods of an element's entity that sync its transform and set its position.
 *
 * @param {Entity} entity - The entity of the element.
 * @ignore
 */
function overrideTransform(entity) {
    entity._sync = sync;
    entity.setPosition = setPosition;
    entity.setLocalPosition = setLocalPosition;
    entity.setPositionAndRotation = setPositionAndRotation;
}

/**
 * Restores the methods that {@link overrideTransform} replaced, once the entity no longer has an
 * element.
 *
 * @param {Entity} entity - The entity of the element.
 * @ignore
 */
function restoreTransform(entity) {
    entity._sync = Entity.prototype._sync;
    entity.setPosition = Entity.prototype.setPosition;
    entity.setLocalPosition = Entity.prototype.setLocalPosition;
    entity.setPositionAndRotation = Entity.prototype.setPositionAndRotation;
}

export { overrideTransform, restoreTransform };
