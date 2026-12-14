import { Debug } from '../../core/debug.js';
import { StandardMaterial } from './standard-material.js';

// The deprecated gloss API of StandardMaterial, which featureLegacyMaterials installs. Only the
// feature imports this module, so applications without the feature do not bundle it.
//
// The gloss properties keep their old meaning: the gloss constant scales the gloss of the map and
// the vertex colors, and the product is inverted to roughness, unless the deprecated invert flag
// is set, and they hold roughness. Both convert exactly to the roughness properties. A gloss g
// without a map or vertex colors is a roughness of 1 - g. With them it is a roughness of 2 - g
// reading them as gloss, since 1 - g * source = mix(1 - source, 1, 1 - g), which is what a
// roughness above 1 evaluates. The invert flags are kept in StandardMaterial#_legacyGlossInvert,
// one bit per family, which the material resets and copies.

const families = [
    { gloss: 'gloss', roughness: 'roughness', bit: 1 },
    { gloss: 'clearCoatGloss', roughness: 'clearCoatRoughness', bit: 2 },
    { gloss: 'sheenGloss', roughness: 'sheenRoughness', bit: 4 }
];

const hasRoughnessSource = (material, family) => {
    return !!material[`${family.roughness}Map`] || !!material[`${family.roughness}VertexColor`];
};

// the gloss of a family as the deprecated API sees it
const getGloss = (material, family) => {
    const roughness = material[family.roughness];
    if (material._legacyGlossInvert & family.bit) {
        return roughness;
    }
    return material[`${family.roughness}FromGloss`] ? 2 - roughness : 1 - roughness;
};

// sets the gloss of a family as the deprecated API defines it
const setGloss = (material, family, gloss) => {
    const fromGloss = `${family.roughness}FromGloss`;
    if (material._legacyGlossInvert & family.bit) {
        material[fromGloss] = false;
        material[family.roughness] = gloss;
    } else {
        const hasSource = hasRoughnessSource(material, family);
        material[fromGloss] = hasSource;
        material[family.roughness] = hasSource ? 2 - gloss : 1 - gloss;
    }
};

const deprecated = (name, replacement) => {
    Debug.deprecated(`StandardMaterial#${name} is deprecated. Use ${replacement} instead.`);
};

// defines a deprecated accessor, configurable so that it replaces the debug stub of the material
const define = (name, get, set) => {
    Object.defineProperty(StandardMaterial.prototype, name, { get, set, configurable: true });
};

// a deprecated property which is another property under an old name, with the property to use
// instead, when the other property is deprecated too
const defineAlias = (oldName, newName, replacement = newName) => {
    define(oldName, function () {
        deprecated(oldName, `StandardMaterial#${replacement}`);
        return this[newName];
    }, function (value) {
        deprecated(oldName, `StandardMaterial#${replacement}`);
        this[newName] = value;
    });
};

// defines the deprecated gloss properties of a roughness family
const defineFamily = (family) => {
    const { gloss, roughness } = family;

    // the gloss constant
    define(gloss, function () {
        deprecated(gloss, `StandardMaterial#${roughness}`);
        return getGloss(this, family);
    }, function (value) {
        deprecated(gloss, `StandardMaterial#${roughness}`);
        setGloss(this, family, value);
    });

    // the invert flag reinterprets the gloss value, which is kept
    const invert = `${gloss}Invert`;
    const invertReplacement = `StandardMaterial#${roughness}FromGloss, which applies to the map and vertex colors only,`;
    define(invert, function () {
        deprecated(invert, invertReplacement);
        return !!(this._legacyGlossInvert & family.bit);
    }, function (value) {
        deprecated(invert, invertReplacement);
        const glossValue = getGloss(this, family);
        this._legacyGlossInvert = value ? (this._legacyGlossInvert | family.bit) : (this._legacyGlossInvert & ~family.bit);
        setGloss(this, family, glossValue);
    });

    // the map and the vertex colors change how the gloss value converts
    ['Map', 'VertexColor'].forEach((suffix) => {
        const name = `${gloss}${suffix}`;
        const newName = `${roughness}${suffix}`;
        define(name, function () {
            deprecated(name, `StandardMaterial#${newName}`);
            return this[newName];
        }, function (value) {
            deprecated(name, `StandardMaterial#${newName}`);
            const glossValue = getGloss(this, family);
            this[newName] = value;
            setGloss(this, family, glossValue);
        });
    });

    // the rest are plain renames
    ['MapUv', 'MapChannel', 'MapTiling', 'MapOffset', 'MapRotation', 'VertexColorChannel'].forEach((suffix) => {
        defineAlias(`${gloss}${suffix}`, `${roughness}${suffix}`);
    });
};

/**
 * Defines the deprecated gloss properties on {@link StandardMaterial}: the gloss, clear coat gloss
 * and sheen gloss properties with their maps, invert flags and vertex colors, the shininess, and
 * the older names of some of them. Defining them again replaces them with the same properties.
 *
 * @ignore
 */
const installLegacyGloss = () => {
    families.forEach(defineFamily);

    // the shininess is the gloss in the range 0 to 100
    define('shininess', function () {
        deprecated('shininess', 'StandardMaterial#roughness');
        return getGloss(this, families[0]) * 100;
    }, function (value) {
        deprecated('shininess', 'StandardMaterial#roughness');
        setGloss(this, families[0], value * 0.01);
    });

    // older names of gloss properties
    defineAlias('sheenGlossiness', 'sheenGloss', 'sheenRoughness');
    defineAlias('clearCoatGlossiness', 'clearCoatGloss', 'clearCoatRoughness');
    defineAlias('glossMapVertexColor', 'glossVertexColor', 'roughnessVertexColor');
};

export { installLegacyGloss };
