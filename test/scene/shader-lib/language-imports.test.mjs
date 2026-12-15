import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { expect } from 'chai';

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const SRC = path.join(ROOT, 'src');

// the '#glsl/*' and '#wgsl/*' imports of the engine source: the shaders of one language, which a
// bundle with the platform package condition of the other language leaves out
const languageImports = (() => {
    const found = new Set();
    const walk = (dir) => {
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
            const file = path.join(dir, entry.name);
            if (entry.isDirectory()) {
                walk(file);
            } else if (entry.name.endsWith('.js')) {
                for (const match of fs.readFileSync(file, 'utf8').matchAll(/from '(#(?:glsl|wgsl)\/[^']+)'/g)) {
                    found.add(match[1]);
                }
            }
        }
    };
    walk(SRC);
    return [...found].sort();
})();

// the size of what each import resolves to in node with the given package conditions, as a
// bundler with the same conditions would resolve it: the length of a shader source, or the number
// of chunks in a map of them
const resolvedLengths = (conditions) => {
    const script = `
        const specifiers = ${JSON.stringify(languageImports)};
        const result = {};
        for (const specifier of specifiers) {
            const value = (await import(specifier)).default;
            result[specifier] = typeof value === 'string' ? value.length : Object.keys(value).length;
        }
        console.log(JSON.stringify(result));
    `;
    return JSON.parse(execFileSync(process.execPath, [
        ...conditions.map(condition => `--conditions=${condition}`),
        '--input-type=module', '--eval', script
    ], { cwd: ROOT, encoding: 'utf8' }));
};

describe('#glsl/* and #wgsl/* package imports', function () {

    this.timeout(30000);

    it('finds the language imports', function () {
        expect(languageImports.length).to.be.greaterThan(0);
    });

    it('each imports a shader of its language from the engine source', function () {
        for (const specifier of languageImports) {
            const [, language, file] = specifier.match(/^#(glsl|wgsl)\/(.+)$/);
            expect(fs.existsSync(path.join(SRC, file)), specifier).to.equal(true);
            expect(file.split('/'), specifier).to.include(language);
        }
    });

    [
        { conditions: [], glsl: true, wgsl: true },
        { conditions: ['playcanvas-webgl'], glsl: true, wgsl: false },
        { conditions: ['playcanvas-webgpu'], glsl: false, wgsl: true }
    ].forEach(({ conditions, glsl, wgsl }) => {
        it(`resolves to the shaders of ${[glsl && 'GLSL', wgsl && 'WGSL'].filter(Boolean).join(' and ')} ${conditions.length ? `under ${conditions[0]}` : 'without a condition'}`, function () {
            const lengths = resolvedLengths(conditions);
            for (const specifier of languageImports) {
                const kept = specifier.startsWith('#glsl/') ? glsl : wgsl;
                expect(lengths[specifier] > 0, specifier).to.equal(kept);
            }
        });
    });
});
