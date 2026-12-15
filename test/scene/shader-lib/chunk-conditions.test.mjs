import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

import { expect } from 'chai';

import { SHADERLANGUAGE_GLSL, SHADERLANGUAGE_WGSL } from '../../../src/platform/graphics/constants.js';

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const COLLECTIONS = fileURLToPath(new URL('../../../src/scene/shader-lib/collections/', import.meta.url));

// the '#chunks/*' slots, one for each file of both languages, such as '#chunks/particle' of
// particle-chunks.js, and the name each target exports, such as particleChunks
const slots = fs.readdirSync(COLLECTIONS).filter(file => file.endsWith('-chunks.js')).map((file) => {
    const name = file.slice(0, -'-chunks.js'.length);
    const exported = `${name.replace(/-(\w)/g, (match, letter) => letter.toUpperCase())}Chunks`;
    return { specifier: `#chunks/${name}`, exported };
});

// the languages of the collections each slot resolves to in node with the given package
// conditions, as a bundler with the same conditions would resolve them
const resolvedLanguages = (conditions) => {
    const script = `
        const slots = ${JSON.stringify(slots)};
        const result = {};
        for (const { specifier, exported } of slots) {
            const module = await import(specifier);
            result[specifier] = module[exported].map(collection => collection.language).join();
        }
        console.log(JSON.stringify(result));
    `;
    return JSON.parse(execFileSync(process.execPath, [
        ...conditions.map(condition => `--conditions=${condition}`),
        '--input-type=module', '--eval', script
    ], { cwd: ROOT, encoding: 'utf8' }));
};

describe('#chunks/* package imports', function () {

    this.timeout(30000);

    it('finds the chunk slots', function () {
        expect(slots.length).to.be.greaterThan(10);
    });

    [
        { conditions: [], languages: `${SHADERLANGUAGE_GLSL},${SHADERLANGUAGE_WGSL}` },
        { conditions: ['playcanvas-webgl'], languages: SHADERLANGUAGE_GLSL },
        { conditions: ['playcanvas-webgpu'], languages: SHADERLANGUAGE_WGSL }
    ].forEach(({ conditions, languages }) => {
        it(`resolves every slot to the chunks of ${languages} ${conditions.length ? `under ${conditions[0]}` : 'without a condition'}`, function () {
            const resolved = resolvedLanguages(conditions);
            for (const { specifier } of slots) {
                expect(resolved[specifier], specifier).to.equal(languages);
            }
        });
    });
});
