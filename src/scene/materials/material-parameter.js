import { Debug } from '../../core/debug.js';
import {
    TEXTUREDIMENSION_2D, TEXTUREDIMENSION_2D_ARRAY, TEXTUREDIMENSION_3D, TEXTUREDIMENSION_CUBE,
    UNIFORMTYPE_FLOAT, UNIFORMTYPE_INT, UNIFORMTYPE_IVEC2, UNIFORMTYPE_IVEC3, UNIFORMTYPE_IVEC4,
    UNIFORMTYPE_MAT3, UNIFORMTYPE_MAT4, UNIFORMTYPE_TEXTURE2D, UNIFORMTYPE_TEXTURE2D_ARRAY,
    UNIFORMTYPE_TEXTURE3D, UNIFORMTYPE_TEXTURECUBE, UNIFORMTYPE_UINT, UNIFORMTYPE_UVEC2,
    UNIFORMTYPE_UVEC3, UNIFORMTYPE_UVEC4, UNIFORMTYPE_VEC2, UNIFORMTYPE_VEC3, UNIFORMTYPE_VEC4
} from '../../platform/graphics/constants.js';
import { MaterialProperty } from './material-property.js';

/**
 * @import { ScopeId } from '../../platform/graphics/scope-id.js'
 * @import { Texture } from '../../platform/graphics/texture.js'
 * @import { MaterialTextureDescriptor } from './standard-material-textures.js'
 */

// the number of components of the value of a uniform, and the array its copy is stored in
const uniformTypes = new Map([
    [UNIFORMTYPE_FLOAT, { size: 1, ArrayType: Float32Array }],
    [UNIFORMTYPE_VEC2, { size: 2, ArrayType: Float32Array }],
    [UNIFORMTYPE_VEC3, { size: 3, ArrayType: Float32Array }],
    [UNIFORMTYPE_VEC4, { size: 4, ArrayType: Float32Array }],
    [UNIFORMTYPE_INT, { size: 1, ArrayType: Int32Array }],
    [UNIFORMTYPE_IVEC2, { size: 2, ArrayType: Int32Array }],
    [UNIFORMTYPE_IVEC3, { size: 3, ArrayType: Int32Array }],
    [UNIFORMTYPE_IVEC4, { size: 4, ArrayType: Int32Array }],
    [UNIFORMTYPE_UINT, { size: 1, ArrayType: Uint32Array }],
    [UNIFORMTYPE_UVEC2, { size: 2, ArrayType: Uint32Array }],
    [UNIFORMTYPE_UVEC3, { size: 3, ArrayType: Uint32Array }],
    [UNIFORMTYPE_UVEC4, { size: 4, ArrayType: Uint32Array }],
    [UNIFORMTYPE_MAT3, { size: 9, ArrayType: Float32Array }],
    [UNIFORMTYPE_MAT4, { size: 16, ArrayType: Float32Array }]
]);

const textureDimensions = new Map([
    [UNIFORMTYPE_TEXTURE2D, TEXTUREDIMENSION_2D],
    [UNIFORMTYPE_TEXTURECUBE, TEXTUREDIMENSION_CUBE],
    [UNIFORMTYPE_TEXTURE3D, TEXTUREDIMENSION_3D],
    [UNIFORMTYPE_TEXTURE2D_ARRAY, TEXTUREDIMENSION_2D_ARRAY]
]);

/**
 * A parameter of a material. Without a type its value is only referenced, and applied through the
 * scope for each draw. With one, it is part of the layout of the material: a uniform is copied, and
 * stored in the uniform buffer of the material, and a texture is a slot of its bind group.
 *
 * @ignore
 */
class MaterialParameter {
    /**
     * The value. The copy of it for a typed uniform.
     *
     * @type {any}
     */
    data;

    /**
     * The scope variable of the name, resolved when the parameter is first applied through it.
     *
     * @type {ScopeId|null}
     */
    scopeId = null;

    /**
     * The type, one of UNIFORMTYPE_***, or undefined for a parameter without one.
     *
     * @type {number|undefined}
     */
    type;

    /**
     * Describes the uniform of a typed parameter in the layout of the material.
     *
     * @type {MaterialProperty|null}
     */
    property = null;

    /**
     * Describes the texture of a typed parameter in the layout of the material.
     *
     * @type {MaterialTextureDescriptor|null}
     */
    texture = null;

    /**
     * @param {string} name - The name of the parameter, followed by `[0]` for an array.
     * @param {any} data - The value.
     * @param {number} [type] - The type, one of UNIFORMTYPE_***.
     */
    constructor(name, data, type) {
        const uniformType = uniformTypes.get(type);
        if (uniformType) {
            const { size, ArrayType } = uniformType;
            const isArray = name.endsWith('[0]');
            const count = isArray ? data.length / size : 0;
            Debug.assert(Number.isInteger(count), `Material#setParameter: the length ${data.length} of the array '${name}' is not a multiple of ${size}, the number of components of its type.`);

            this.property = new MaterialProperty(name, isArray ? name.slice(0, -3) : name, type, null, count);
            this.data = isArray || size > 1 ? new ArrayType(size * (count || 1)) : 0;
            this.type = type;
            this.setUniform(data);

        } else {
            const dimension = textureDimensions.get(type);
            if (dimension) {
                this.texture = { name, samplerName: `${name}Sampler`, mapName: null, dimension };
                this.type = type;
            }
            Debug.assert(dimension || type === undefined, `Material#setParameter: the type ${type} of '${name}' is not supported, and is ignored.`);
            this.data = data;
        }
    }

    /**
     * Returns whether a value fits the parameter, which an array of a different size does not.
     *
     * @param {any} data - The value.
     * @returns {boolean} True if the value fits.
     */
    fits(data) {
        return !this.property?.count || this.data.length === data.length;
    }

    /**
     * Copies the value of a typed uniform.
     *
     * @param {any} value - The value.
     * @returns {boolean} True if the value is different from the one it replaced.
     */
    setUniform(value) {
        const { data } = this;
        if (typeof data === 'number') {
            this.data = Number(value);
            return this.data !== data;
        }

        Debug.assert(value.length >= data.length, `Material#setParameter: the value of '${this.property.name}' has ${value.length} components instead of ${data.length}.`);
        let changed = false;
        for (let i = 0; i < data.length; i++) {
            const previous = data[i];
            data[i] = value[i];
            changed ||= data[i] !== previous;
        }
        return changed;
    }
}

export { MaterialParameter };
