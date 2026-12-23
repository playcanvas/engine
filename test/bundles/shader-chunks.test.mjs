import { readFileSync } from 'node:fs';

import { expect } from 'chai';

import {
    ESM_TARGETS, UMD_TARGETS, createAppFrom, loadEsm, setupDom, teardownDom
} from './helpers.mjs';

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
        // features add their own chunks, so use them all
        const app = createAppFrom(pc, global.document, [pc.featureAll]);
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

    // the GLSL and WGSL versions of a shader are much alike, but gzip only finds repeated text
    // within 32 KB, so a bundle has to keep them together to compress well
    ['rel esm bundle', 'min esm bundle', 'rel umd', 'min umd'].forEach((name) => {
        it(`${name} keeps glsl and wgsl versions together`, async function () {
            setupDom();
            const glsl = await loadChunks('min esm bundle', 'glsl');
            const wgsl = await loadChunks('min esm bundle', 'wgsl');
            const target = [...ESM_TARGETS, ...UMD_TARGETS].find(t => t.name === name);
            const bundle = readFileSync(target.path, 'utf8');

            const names = [...glsl.keys()].filter(chunk => glsl.get(chunk) && wgsl.get(chunk));
            expect(names.length, 'number of pairs').to.be.greaterThan(100);
            const apart = names.filter((chunk) => {
                const positions = [glsl, wgsl].map(chunks => bundle.indexOf(chunks.get(chunk)));
                expect(positions, chunk).to.not.include(-1);
                return Math.abs(positions[0] - positions[1]) > 32 * 1024;
            });
            expect(apart).to.deep.equal([]);
        });
    });
});
