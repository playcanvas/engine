import { SourceMap } from 'node:module';

import { expect } from 'chai';
import { createSandbox } from 'sinon';

import files from '../../examples/iframe/files.mjs';

describe('Example module debugging', function () {
    const sandbox = createSandbox();
    const name = 'example.mjs';
    const source = 'const a = 1;\nexport default a;';
    let createUrl;
    let runtime;

    before(async function () {
        if (!globalThis.window) {
            sandbox.define(globalThis, 'window', {});
        }
        runtime = await import('../../examples/iframe/runtime.mjs');
        sandbox.restore();
    });

    beforeEach(function () {
        // Node cannot import blob URLs. Inspect the generated blob and import an empty module.
        createUrl = sandbox.stub(URL, 'createObjectURL').returns('data:text/javascript,');
    });

    afterEach(function () {
        sandbox.restore();
        runtime.clearImports();
        files[name] = '';
    });

    const load = async (headers) => {
        const url = 'http://localhost/iframe/demo_test.example.mjs?t=1';
        sandbox.stub(globalThis, 'fetch').resolves({ url, headers: new Headers(headers), text: () => Promise.resolve(source) });
        files[name] = await runtime.fetchFile(name, url);
        return url;
    };

    [0, 4, 33].forEach((offset) => {
        it(`maps module lines after removing ${offset} header lines`, async function () {
            const path = 'file:///examples/src/examples/demo/test/example.mjs';
            const url = await load({ 'X-Example-Source': path, 'X-Example-Line-Offset': offset });
            await runtime.importModule(name);
            const code = await createUrl.firstCall.args[0].text();
            expect(files[name]).to.equal(source);
            expect(code).to.include(`${source}\n//# sourceURL=${url}\n`);
            const encoded = code.split('base64,')[1];
            const map = new SourceMap(JSON.parse(atob(encoded)));
            expect(map.findEntry(1, 0)).to.include({ originalSource: path, originalLine: offset + 1 });
        });
    });

    it('does not map editor changes to stale disk lines', async function () {
        await load({ 'X-Example-Source': 'file:///example.mjs' });
        files[name] = `\n${source}`;
        await runtime.importModule(name);
        expect(await createUrl.firstCall.args[0].text()).to.equal(files[name]);
    });

    it('leaves production modules unchanged', async function () {
        await load({});
        await runtime.importModule(name);
        expect(await createUrl.firstCall.args[0].text()).to.equal(source);
    });
});
