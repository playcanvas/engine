import { expect } from 'chai';

import { ESM_TARGETS, createAppFrom, loadEsm, setupDom, teardownDom } from './helpers.mjs';

// release builds strip comments, indentation and blank lines from the shader chunks. The text of
// each line has to stay as written: applications patch chunks by searching for parts of a line, and
// develop those patches against the debug build, which keeps the chunks as they are in the source.
describe('build / shader chunks', function () {
    this.timeout(30000);

    afterEach(teardownDom);

    // built by the engine at runtime, so it is not a shader the build processes
    const GENERATED = 'lightBufferDefinesPS';

    const loadChunks = async (name, language) => {
        const pc = await loadEsm(ESM_TARGETS.find(t => t.name === name).path);
        const app = createAppFrom(pc, global.document);
        const chunks = new Map(pc.ShaderChunks.get(app.graphicsDevice, language));
        app.destroy();
        chunks.delete(GENERATED);
        return chunks;
    };

    // the lines of code in a debug build chunk. Release builds turn 4 spaces inside a line to a tab
    const codeLines = chunk => chunk
    .replace(/\/\/.*|\/\*[\s\S]*?\*\//g, '')
    .split('\n')
    .map(line => line.trim().replace(/ {4}/g, '\t'))
    .filter(line => line);

    ['rel esm bundle', 'min esm bundle', 'rel esm tree'].forEach((name) => {
        ['glsl', 'wgsl'].forEach((language) => {
            it(`${name} ${language}`, async function () {
                setupDom();
                const source = await loadChunks('dbg esm bundle', language);
                const release = await loadChunks(name, language);

                expect(source.size, 'number of chunks').to.be.greaterThan(100);
                expect([...release.keys()]).to.have.members([...source.keys()]);
                source.forEach((code, chunk) => {
                    expect(release.get(chunk).trim(), chunk).to.equal(codeLines(code).join('\n'));
                });
            });
        });
    });
});
