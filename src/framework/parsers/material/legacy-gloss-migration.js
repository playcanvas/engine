// The conversion of the gloss properties of material data, saved before the material used
// roughness, which featureLegacyMaterials installs. Only the feature imports this module, so
// applications without the feature do not bundle it.

// the gloss properties replaced by roughness, with the default of the gloss
const GLOSS_FAMILIES = [
    ['gloss', 'roughness', 0.25],
    ['clearCoatGloss', 'clearCoatRoughness', 1],
    ['sheenGloss', 'sheenRoughness', 0]
];

// older names of gloss properties
const RENAMED_PROPERTIES = [
    ['glossMapVertexColor', 'glossVertexColor'],
    ['clearCoatGlossiness', 'clearCoatGloss'],
    ['sheenGlossiness', 'sheenGloss']
];

/**
 * Converts the gloss properties of material data to roughness. The conversion is exact: without
 * the deprecated invert flag, a gloss g with a map or vertex colors is a roughness of 2 - g
 * reading them as gloss, and without them a roughness of 1 - g. With the flag, the gloss
 * properties hold roughness. See {@link StandardMaterial#roughness}.
 *
 * @param {object} data - The material data, converted in place.
 * @ignore
 */
const migrateGloss = (data) => {
    for (const [oldName, newName] of RENAMED_PROPERTIES) {
        if (data[oldName] !== undefined) {
            if (data[newName] === undefined) {
                data[newName] = data[oldName];
            }
            delete data[oldName];
        }
    }

    // data saved with only the shininess holds the gloss in the range 0 to 100
    if (data.shininess !== undefined) {
        if (data.gloss === undefined) {
            data.gloss = data.shininess * 0.01;
        }
        delete data.shininess;
    }

    for (const [gloss, roughness, glossDefault] of GLOSS_FAMILIES) {
        const keys = Object.keys(data).filter(key => key.startsWith(gloss));
        if (keys.length === 0) {
            continue;
        }

        // data with the roughness properties already only drops the gloss ones
        if (data[roughness] === undefined) {
            const value = data[gloss] ?? glossDefault;
            const map = data[`${gloss}Map`];
            const hasSource = (map !== undefined && map !== null) || !!data[`${gloss}VertexColor`];

            if (data[`${gloss}Invert`]) {
                data[roughness] = value;
                data[`${roughness}FromGloss`] = false;
            } else {
                data[roughness] = hasSource ? 2 - value : 1 - value;
                data[`${roughness}FromGloss`] = hasSource;
            }

            // the map, its settings and the vertex colors are renamed
            for (const key of keys) {
                const suffix = key.slice(gloss.length);
                if (suffix.startsWith('Map') || suffix.startsWith('VertexColor')) {
                    data[`${roughness}${suffix}`] = data[key];
                }
            }
        }

        keys.forEach(key => delete data[key]);
    }
};

export { migrateGloss };
