// How to replace each property of the deprecated gloss API of StandardMaterial with the roughness
// API, for the messages of the debug builds: those of featureLegacyMaterials, and those of the
// material without it. Only messages use it, so release builds drop it.

// the gloss properties and the roughness properties replacing them
const families = [
    ['gloss', 'roughness'],
    ['clearCoatGloss', 'clearCoatRoughness'],
    ['sheenGloss', 'sheenRoughness']
];

// older names of gloss properties
const aliases = {
    sheenGlossiness: 'sheenGloss',
    clearCoatGlossiness: 'clearCoatGloss',
    glossMapVertexColor: 'glossVertexColor'
};

/**
 * Returns how to replace a property of the deprecated gloss API with the roughness API, as one
 * or more sentences.
 *
 * @param {string} name - The name of the gloss property, such as 'glossInvert'.
 * @returns {string} How to replace it.
 * @ignore
 */
const glossReplacement = (name) => {
    if (name === 'shininess') {
        return 'Use StandardMaterial#roughness instead, which is inverted: roughness = 1 - shininess / 100.';
    }

    const legacyName = aliases[name] ?? name;
    const [gloss, roughness] = families.find(([prefix]) => legacyName.startsWith(prefix));
    const suffix = legacyName.slice(gloss.length);

    // the constant holds the inverse
    if (suffix === '') {
        return `Use StandardMaterial#${roughness} instead, which is inverted: ${roughness} = 1 - ${name}, or 2 - ${name} with ${roughness}FromGloss when a gloss map or vertex colors are used.`;
    }

    // the roughness map is read as roughness unless told otherwise, the opposite of the flag
    if (suffix === 'Invert') {
        return `A ${roughness}Map is read as roughness by default, as ${name} = true did. Set StandardMaterial#${roughness}FromGloss = true only for a map that holds gloss.`;
    }

    // the map and the vertex colors held gloss
    if (suffix === 'Map' || suffix === 'VertexColor') {
        return `Use StandardMaterial#${roughness}${suffix} instead, with ${roughness}FromGloss = true if it holds gloss.`;
    }

    return `Use StandardMaterial#${roughness}${suffix} instead.`;
};

export { glossReplacement };
