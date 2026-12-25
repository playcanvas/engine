import { Debug } from '../../../../core/debug.js';

// https://github.com/KhronosGroup/glTF/tree/main/extensions/2.0/Khronos/KHR_animation_pointer
//
// An animation channel with the 'pointer' target path animates the property of the asset which its
// JSON pointer refers to. Each supported pointer is described by a template below, which matches
// the pointer and gives the anim curve path of the property, relative to the node captured by the
// first group of the expression. Channels with other pointers are ignored.
//
// Only the visibility of nodes (KHR_node_visibility) is supported. Further properties can be
// added as templates, together with the binder targets which apply them.

const extensionName = 'KHR_animation_pointer';

/**
 * The type of a property animated by a pointer, as defined by the glTF 2.0 Asset Object Model.
 * The output values of a 'float' property are used as they are. Those of a 'bool' property are
 * converted to 0 for false and 1 for true, and are always interpolated with STEP interpolation.
 *
 * @typedef {'bool'|'float'} PointerType
 * @ignore
 */

/**
 * @type {{ regex: RegExp, type: PointerType, component: string, propertyPath: string[] }[]}
 */
const pointerTemplates = [{
    // KHR_node_visibility, see node-visibility.js for the binder target
    regex: /^\/nodes\/(\d+)\/extensions\/KHR_node_visibility\/visible$/,
    type: 'bool',
    component: 'graph',
    propertyPath: ['visible']
}];

/**
 * Resolves the JSON pointer of an animation channel target.
 *
 * @param {object} target - The glTF animation channel target, with 'pointer' path.
 * @returns {{ nodeIndex: number, type: PointerType, component: string, propertyPath: string[] }|null}
 * The index of the animated node, the type of the property and the component and property path of
 * the anim curve path, or null if the pointer is not supported.
 * @ignore
 */
const resolveAnimationPointer = (target) => {
    const pointer = target.extensions?.[extensionName]?.pointer;
    if (typeof pointer === 'string') {
        for (let i = 0; i < pointerTemplates.length; i++) {
            const template = pointerTemplates[i];
            const match = template.regex.exec(pointer);
            if (match) {
                return {
                    nodeIndex: Number(match[1]),
                    type: template.type,
                    component: template.component,
                    propertyPath: template.propertyPath.slice()
                };
            }
        }
    }

    Debug.warnOnce(`glTF ${extensionName} pointer '${pointer}' is not supported, the animation channel is ignored.`);
    return null;
};

/**
 * Converts the output values of an animation channel to the values of the property type.
 *
 * @param {PointerType} type - The type of the animated property.
 * @param {ArrayLike<number>} data - The output values of the channel.
 * @returns {ArrayLike<number>} The converted values, which are a new array if any conversion is
 * needed.
 * @ignore
 */
const convertPointerOutput = (type, data) => {
    if (type === 'bool') {
        // zero is false, any other value is true
        const result = new Float32Array(data.length);
        for (let i = 0; i < data.length; i++) {
            result[i] = data[i] === 0 ? 0 : 1;
        }
        return result;
    }
    return data;
};

export { resolveAnimationPointer, convertPointerOutput };
