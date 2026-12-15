// Measures the size of a minimal application — an empty AppBase with no features — bundled from the
// esm tree the way an application's bundler would, so it is the engine code every application pays
// for. One application per platform package condition: 'playcanvas-webgl' and 'playcanvas-webgpu'
// hold one device each, while 'playcanvas' without a condition holds both. Run from the repo root
// after `npm run build:rel:esm`; emits JSON on stdout:
//   node utils/app-size.mjs > app-sizes.json
// Output shape, per application:
//   { "playcanvas-webgl": { code: { raw, gzip }, shipped: { raw, gzip, brotli }, modules: { path: bytes } }, ... }
// - code: minified with identifier renaming off, so its deltas track the code change. esbuild names
//   identifiers by use count across the whole bundle, so renaming reshuffles names on any change.
// - shipped: fully minified, the size an application would ship.
// - modules: the bytes each engine module contributes to the code build, keyed by its path under src/.
// An application that fails to bundle (an API it uses changed) reports { error } instead, and the
// report shows n/a for it.

import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';

import esbuild from 'esbuild';

const REPO_ROOT = fileURLToPath(new URL('..', import.meta.url));
const TREE = 'build/playcanvas/src/';

// application name -> the platform package conditions it is bundled with
const ENTRIES = {
    'playcanvas-webgl': ['playcanvas-webgl'],
    'playcanvas-webgpu': ['playcanvas-webgpu'],
    'playcanvas': []
};

// the minimal application: create the device, then init and start an AppBase with no features
const APP_SOURCE = `
import { AppBase, AppOptions, createGraphicsDevice } from 'playcanvas';

const canvas = document.createElement('canvas');
createGraphicsDevice(canvas).then((device) => {
    const options = new AppOptions();
    options.graphicsDevice = device;

    const app = new AppBase(canvas);
    app.init(options);
    app.start();
});
`;

const bundle = (entry, minifyIdentifiers) => esbuild.build({
    stdin: { contents: APP_SOURCE, resolveDir: REPO_ROOT, loader: 'js' },
    absWorkingDir: REPO_ROOT,
    conditions: ENTRIES[entry],
    bundle: true,
    write: false,
    metafile: true,
    format: 'esm',
    target: 'es2020',
    minifyWhitespace: true,
    minifySyntax: true,
    minifyIdentifiers,
    // the engine's worker sources import these for node support; application bundlers must
    // externalize them the same way
    external: ['node:worker_threads', 'url'],
    logLevel: 'silent',
    plugins: [{
        name: 'playcanvas-entry',
        setup(build) {
            build.onResolve({ filter: /^playcanvas$/ }, () => {
                const path = fileURLToPath(new URL(`../${TREE}index.js`, import.meta.url));
                if (!existsSync(path)) {
                    return { errors: [{ text: 'no esm tree file for \'playcanvas\'' }] };
                }
                return { path };
            });
        }
    }]
});

const gzip = buf => gzipSync(buf, { level: 9 }).length;
const brotli = buf => brotliCompressSync(buf, { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } }).length;

const measure = async (entry) => {
    try {
        const [code, shipped] = await Promise.all([bundle(entry, false), bundle(entry, true)]);
        const codeBuf = code.outputFiles[0].contents;
        const shippedBuf = shipped.outputFiles[0].contents;

        const modules = {};
        const output = Object.values(code.metafile.outputs)[0];
        for (const [path, { bytesInOutput }] of Object.entries(output.inputs)) {
            if (path.startsWith(TREE) && bytesInOutput) {
                modules[path.slice(TREE.length)] = bytesInOutput;
            }
        }

        return {
            code: { raw: codeBuf.length, gzip: gzip(codeBuf) },
            shipped: { raw: shippedBuf.length, gzip: gzip(shippedBuf), brotli: brotli(shippedBuf) },
            modules
        };
    } catch (err) {
        // esbuild's own messages name the missing file or export
        return { error: err.errors?.length ? err.errors.map(e => e.text).join('\n') : err.message };
    }
};

const entries = Object.keys(ENTRIES);
const results = await Promise.all(entries.map(measure));
const sizes = Object.fromEntries(entries.map((entry, i) => [entry, results[i]]));

process.stdout.write(`${JSON.stringify(sizes, null, 2)}\n`);
