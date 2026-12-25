// https://github.com/KhronosGroup/glTF/tree/main/extensions/2.0/Khronos/KHR_node_visibility
//
// The visible flag of a node controls the visibility of the node and all its descendants. The
// entities instantiated from the nodes apply it as the node visibility of the anim binders (see
// node-visibility.js): a hidden entity stays enabled, and only its visual components and those
// of its descendants stop rendering. The flag can be animated with the KHR_animation_pointer
// extension, see khr-animation-pointer.js.

const extensionName = 'KHR_node_visibility';

/**
 * Returns the visible flag of a glTF node.
 *
 * @param {object} gltfNode - The glTF node.
 * @returns {boolean} The visible flag, true when the node does not use the extension.
 * @ignore
 */
const isGltfNodeVisible = (gltfNode) => {
    return gltfNode.extensions?.[extensionName]?.visible !== false;
};

export { isGltfNodeVisible };
