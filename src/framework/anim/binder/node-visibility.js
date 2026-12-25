/**
 * @import { Component } from '../../components/component.js'
 * @import { GraphNode } from '../../../scene/graph-node.js'
 */

// Visibility of node hierarchies, as defined by the glTF KHR_node_visibility extension: a node is
// visible if and only if its own visible flag and those of all its ancestors are true. Hiding a
// node stops the rendering of the visual components of the node and its descendants. It does not
// disable the entities, so their scripts, cameras and other components keep running, and an anim
// component on a hidden entity keeps playing.
//
// The visual components are hidden by disabling them. A component disabled this way is
// marked, and only marked components are enabled again when the node becomes visible. This keeps
// the components which are disabled for other reasons disabled, for example the lights of a glTF
// asset, which are created disabled.
//
// Visibility is applied when it changes. Entities added to a hidden hierarchy later, or
// components added to them, are not hidden.

// types of the components which render visual features of an entity, and are hidden with it
const visualComponents = ['render', 'model', 'gsplat', 'light', 'sprite', 'particlesystem'];

// the own visible flag of a node, stored on the node once it has been set
const visibleKey = Symbol('visible');

// marks a component which visibility disabled
const hiddenKey = Symbol('hidden');

/**
 * Returns the own visible flag of a node.
 *
 * @param {GraphNode} node - The node.
 * @returns {boolean} False if the node was hidden, true otherwise.
 * @ignore
 */
const isNodeVisible = (node) => {
    return node[visibleKey] !== false;
};

/**
 * Returns true if the node and all its ancestors are visible.
 *
 * @param {GraphNode|null} node - The node.
 * @returns {boolean} True if the node is visible in the hierarchy.
 * @ignore
 */
const isNodeVisibleInHierarchy = (node) => {
    while (node) {
        if (node[visibleKey] === false) {
            return false;
        }
        node = node.parent;
    }
    return true;
};

// hides or shows the visual components of the node and its descendants, where visible is the
// visibility of the parent of the node in the hierarchy
const updateVisibility = (node, visible) => {
    visible = visible && node[visibleKey] !== false;

    const components = /** @type {any} */ (node).c;
    if (components) {
        for (let i = 0; i < visualComponents.length; i++) {
            /** @type {Component} */
            const component = components[visualComponents[i]];
            if (component) {
                if (!visible) {
                    if (component.enabled) {
                        component[hiddenKey] = true;
                        component.enabled = false;
                    }
                } else if (component[hiddenKey]) {
                    component[hiddenKey] = false;
                    component.enabled = true;
                }
            }
        }
    }

    const children = node.children;
    for (let i = 0; i < children.length; i++) {
        updateVisibility(children[i], visible);
    }
};

/**
 * Sets the own visible flag of a node, and hides or shows the visual components of the node and
 * its descendants to match the visibility in the hierarchy. Does nothing if the flag does not
 * change, so it is cheap to call every frame.
 *
 * @param {GraphNode} node - The node.
 * @param {boolean} visible - The visible flag of the node.
 * @ignore
 */
const setNodeVisible = (node, visible) => {
    if ((node[visibleKey] !== false) === visible) {
        return;
    }

    node[visibleKey] = visible;
    updateVisibility(node, isNodeVisibleInHierarchy(node.parent));
};

export { isNodeVisible, isNodeVisibleInHierarchy, setNodeVisible };
