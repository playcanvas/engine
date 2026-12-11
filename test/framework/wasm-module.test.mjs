import { expect } from 'chai';
import { restore, stub } from 'sinon';

import { WASMMODULE_BASIS, WASMMODULE_DRACO, WASMMODULE_MESHOPT } from '../../src/framework/constants.js';
import { resetWasmModule, WasmModule } from '../../src/framework/wasm-module.js';
import { http } from '../../src/platform/net/http.js';
import { jsdomSetup, jsdomTeardown } from '../jsdom.mjs';

// The module state is static, so each test loads a module of its own name.
let moduleCount = 0;
const uniqueName = () => `WasmModuleTest${moduleCount++}`;

// A request for a module, as a promise settling with the instance or the error, which fails the
// test instead of waiting forever when the request never settles.
const request = (name, timeout = 500) => Promise.race([
    new Promise((resolve) => {
        WasmModule.getInstance(name, instance => resolve({ instance }), error => resolve({ error }));
    }),
    new Promise((resolve, reject) => {
        setTimeout(() => reject(new Error(`the request for ${name} did not settle`)), timeout);
    })
]);

describe('WasmModule', function () {

    /** @type {HTMLScriptElement[]} */
    let scripts;

    // The scripts the module appends, loaded or failed by the test. `define` sets the global the
    // glue script would define before its load event.
    const loadScript = (index, define) => {
        define?.();
        scripts[index].onload();
    };
    const failScript = (index) => {
        scripts[index].onerror();
    };

    beforeEach(function () {
        jsdomSetup();
        scripts = [];
        stub(document.body, 'appendChild').callsFake((node) => {
            scripts.push(node);
            return node;
        });
    });

    afterEach(function () {
        restore();
        jsdomTeardown();
    });

    describe('#getInstance', function () {

        it('gives the instance once the module loads', async function () {
            const name = uniqueName();
            WasmModule.setConfig(name, { glueUrl: 'glue.js', wasmUrl: 'module.wasm' });
            const result = request(name);
            loadScript(0, () => {
                window[name] = () => Promise.resolve('instance');
            });
            expect(await result).to.deep.equal({ instance: 'instance' });
        });

        it('fails the waiting requests when the glue script fails to load', async function () {
            const name = uniqueName();
            const errorHandler = stub();
            WasmModule.setConfig(name, { glueUrl: 'glue.js', wasmUrl: 'module.wasm', errorHandler });
            const first = request(name);
            const second = request(name);
            failScript(0);
            const results = await Promise.all([first, second]);
            for (const result of results) {
                expect(result.error).to.contain('glue.js');
            }
            expect(errorHandler.calledOnce).to.equal(true);
        });

        it('fails the request when the glue script does not define the module', async function () {
            const name = uniqueName();
            WasmModule.setConfig(name, { glueUrl: 'glue.js', wasmUrl: 'module.wasm', errorHandler() {} });
            const result = request(name);
            loadScript(0);
            expect((await result).error).to.contain(name);
        });

        it('fails the request when the module rejects', async function () {
            const name = uniqueName();
            WasmModule.setConfig(name, { glueUrl: 'glue.js', wasmUrl: 'module.wasm', errorHandler() {} });
            const result = request(name);
            loadScript(0, () => {
                window[name] = () => Promise.reject(new Error('instantiate failed'));
            });
            expect((await result).error).to.contain('instantiate failed');
        });

        it('fails the request when the module factory throws before returning its promise', async function () {
            const name = uniqueName();
            WasmModule.setConfig(name, { glueUrl: 'glue.js', wasmUrl: 'module.wasm', errorHandler() {} });
            const first = request(name);
            loadScript(0, () => {
                window[name] = () => {
                    throw new Error('factory failed');
                };
            });
            expect((await first).error).to.contain('factory failed');

            // the failed load does not leave the module initializing, so a later request loads it
            const second = request(name);
            expect(scripts).to.have.lengthOf(2);
            loadScript(1, () => {
                window[name] = () => Promise.resolve('instance');
            });
            expect(await second).to.deep.equal({ instance: 'instance' });
        });

        it('fails the request when the module factory returns no promise', async function () {
            const name = uniqueName();
            WasmModule.setConfig(name, { glueUrl: 'glue.js', wasmUrl: 'module.wasm', errorHandler() {} });
            const result = request(name);
            loadScript(0, () => {
                window[name] = () => undefined;
            });
            expect((await result).error).to.be.a('string');
        });

        it('reports an aborted module once, with the reason it aborted', async function () {
            const name = uniqueName();
            const errorHandler = stub();
            WasmModule.setConfig(name, { glueUrl: 'glue.js', wasmUrl: 'module.wasm', errorHandler });
            const result = request(name);
            loadScript(0, () => {
                // a glue script that aborts and then rejects, as the ZSTD one does when the wasm
                // fails to download or compile
                window[name] = ({ onAbort }) => {
                    const err = new Error('expected magic word');
                    onAbort(err);
                    return Promise.reject(err);
                };
            });
            const { error } = await result;
            expect(error).to.contain('aborted').and.contain('expected magic word');
            await new Promise((resolve) => {
                setTimeout(resolve, 0);
            });
            expect(errorHandler.calledOnce).to.equal(true);
        });

        it('reports a module that aborts synchronously and then throws once, without throwing', async function () {
            const name = uniqueName();
            const errorHandler = stub();
            WasmModule.setConfig(name, { glueUrl: 'glue.js', wasmUrl: 'module.wasm', errorHandler });
            const result = request(name);
            // as an Emscripten factory does when it aborts during the call: onAbort, then a throw
            expect(() => loadScript(0, () => {
                window[name] = ({ onAbort }) => {
                    onAbort('Aborted(init)');
                    throw new Error('Aborted(init)');
                };
            })).to.not.throw();
            expect((await result).error).to.contain('aborted').and.contain('init');
            expect(errorHandler.calledOnce).to.equal(true);
        });

        it('propagates the exception of the error handler when the module aborts synchronously', async function () {
            const name = uniqueName();
            WasmModule.setConfig(name, {
                glueUrl: 'glue.js',
                wasmUrl: 'module.wasm',
                errorHandler() {
                    throw new Error('handler failed');
                }
            });
            const result = request(name);
            expect(() => loadScript(0, () => {
                window[name] = ({ onAbort }) => {
                    onAbort();
                    return new Promise(() => {});
                };
            })).to.throw('handler failed');
            expect((await result).error).to.contain('aborted');
        });

        it('fails the request for a configuration without a usable url', async function () {
            const name = uniqueName();
            WasmModule.setConfig(name, { glueUrl: 'glue.js', errorHandler() {} });
            const { error } = await request(name);
            expect(error).to.contain(name).and.to.contain('glueUrl');
            expect(scripts).to.have.lengthOf(0);
        });

        it('loads the module again for a request after a failure', async function () {
            const name = uniqueName();
            WasmModule.setConfig(name, { glueUrl: 'glue.js', wasmUrl: 'module.wasm', errorHandler() {} });
            const first = request(name);
            failScript(0);
            expect((await first).error).to.be.a('string');

            const second = request(name);
            expect(scripts).to.have.lengthOf(2);
            loadScript(1, () => {
                window[name] = () => Promise.resolve('instance');
            });
            expect(await second).to.deep.equal({ instance: 'instance' });
        });

        it('fails the waiting requests also when the error handler throws', async function () {
            const name = uniqueName();
            WasmModule.setConfig(name, {
                glueUrl: 'glue.js',
                wasmUrl: 'module.wasm',
                errorHandler() {
                    throw new Error('handler failed');
                }
            });
            const result = request(name);
            expect(() => failScript(0)).to.throw('handler failed');
            expect((await result).error).to.contain('glue.js');
        });

        it('fails every waiting request also when an error callback throws', async function () {
            const name = uniqueName();
            WasmModule.setConfig(name, { glueUrl: 'glue.js', wasmUrl: 'module.wasm', errorHandler() {} });
            WasmModule.getInstance(name, () => {}, () => {
                throw new Error('callback failed');
            });
            const second = request(name);
            expect(() => failScript(0)).to.throw('callback failed');
            expect((await second).error).to.contain('glue.js');
        });

        it('gives every waiting request the instance also when a callback throws', async function () {
            const name = uniqueName();
            WasmModule.setConfig(name, { glueUrl: 'glue.js', wasmUrl: 'module.wasm' });
            WasmModule.getInstance(name, () => {
                throw new Error('callback failed');
            });
            const second = request(name);
            // a thenable that calls back synchronously, as the modules of older Emscripten builds do
            expect(() => loadScript(0, () => {
                window[name] = () => ({ then: resolve => resolve('instance') });
            })).to.throw('callback failed');
            expect(await second).to.deep.equal({ instance: 'instance' });
        });

        it('serves a request the error handler makes for a new configuration', async function () {
            const name = uniqueName();
            let retry = null;
            WasmModule.setConfig(name, {
                glueUrl: 'glue.js',
                wasmUrl: 'module.wasm',
                errorHandler() {
                    // retry from the handler, with another script
                    WasmModule.setConfig(name, { glueUrl: 'glue2.js', wasmUrl: 'module.wasm', errorHandler() {} });
                    retry = request(name);
                }
            });
            const first = request(name);
            failScript(0);
            expect((await first).error).to.contain('glue.js');

            loadScript(1, () => {
                window[name] = () => Promise.resolve('instance');
            });
            expect(await retry).to.deep.equal({ instance: 'instance' });
        });

        it('keeps a request without an error callback for a later successful load', async function () {
            const name = uniqueName();
            WasmModule.setConfig(name, { glueUrl: 'glue.js', wasmUrl: 'module.wasm', errorHandler() {} });
            const waiting = new Promise((resolve) => {
                WasmModule.getInstance(name, resolve);
            });
            failScript(0);

            const retry = request(name);
            loadScript(1, () => {
                window[name] = () => Promise.resolve('instance');
            });
            expect(await retry).to.deep.equal({ instance: 'instance' });
            expect(await waiting).to.equal('instance');
        });
    });

    describe('#setConfig', function () {

        // the warnings and errors setConfig logs for the config
        const warningsOf = (name, config) => {
            const warn = stub(console, 'warn');
            const error = stub(console, 'error');
            WasmModule.setConfig(name, config);
            const warnings = [...warn.args, ...error.args].map(args => args.join(' '));
            warn.restore();
            error.restore();
            return warnings;
        };

        afterEach(function () {
            resetWasmModule('basis');
            resetWasmModule('Draco');
            resetWasmModule(WASMMODULE_DRACO);
        });

        it('warns about a name that is an engine module name in other letter case, or without its suffix', function () {
            expect(warningsOf('basis', {}).join()).to.contain('\'BASIS\'');
            expect(warningsOf('Draco', {}).join()).to.contain('\'DracoDecoderModule\'');
        });

        it('does not warn about the engine module names or other names', function () {
            expect(warningsOf(WASMMODULE_DRACO, {})).to.deep.equal([]);
            expect(warningsOf(uniqueName(), {})).to.deep.equal([]);
        });

        it('reports the jsUrl and lazyInit options as removed', function () {
            const name = uniqueName();
            const warnings = warningsOf(name, { jsUrl: 'glue.js', wasmUrl: 'module.wasm', lazyInit: true });
            expect(warnings).to.have.lengthOf(2);
            expect(warnings[0]).to.contain('REMOVED').and.to.contain('jsUrl').and.to.contain('glueUrl');
            expect(warnings[1]).to.contain('REMOVED').and.to.contain('lazyInit').and.to.contain('getInstance');
        });
    });

    describe('modules running on workers', function () {

        // the smallest wasm module: the magic number and the version
        const wasmBytes = Uint8Array.of(0x0, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00);

        // answers the downloads of the scripts with their text, and fails the others
        const stubDownloads = (files) => {
            return stub(http, 'get').callsFake((url, options, callback) => {
                if (files.hasOwnProperty(url)) {
                    callback(null, files[url]);
                } else {
                    callback(404);
                }
            });
        };

        // answers the downloads of the wasm modules with their bytes, and fails the others
        const stubFetch = (files) => {
            return stub(globalThis, 'fetch').callsFake((url) => {
                return Promise.resolve(files.hasOwnProperty(url) ?
                    new Response(files[url], { headers: { 'Content-Type': 'application/wasm' } }) :
                    new Response('', { status: 404 }));
            });
        };

        afterEach(function () {
            resetWasmModule(WASMMODULE_BASIS);
            resetWasmModule(WASMMODULE_DRACO);
        });

        it('downloads the glue script and compiles the wasm, without instantiating it', async function () {
            const get = stubDownloads({ 'glue.js': 'glue source' });
            stubFetch({ 'module.wasm': wasmBytes });
            WasmModule.setConfig(WASMMODULE_DRACO, { glueUrl: 'glue.js', wasmUrl: 'module.wasm' });

            const { instance } = await request(WASMMODULE_DRACO);
            expect(instance.source).to.equal('glue source');
            expect(instance.module).to.be.an.instanceof(WebAssembly.Module);
            expect(get.firstCall.args[1]).to.include({ responseType: 'text', retry: true, maxRetries: 5 });

            // no script element runs the module on the main thread
            expect(scripts).to.have.lengthOf(0);
        });

        it('downloads only the fallback script without a wasm url', async function () {
            const get = stubDownloads({ 'fallback.js': 'fallback source' });
            const fetch = stubFetch({});
            WasmModule.setConfig(WASMMODULE_BASIS, { fallbackUrl: 'fallback.js' });

            expect(await request(WASMMODULE_BASIS)).to.deep.equal({ instance: { source: 'fallback source', module: null } });
            expect(get.firstCall.args[0]).to.equal('fallback.js');
            expect(fetch.called).to.equal(false);
        });

        it('retries a failed script download as many times as configured', async function () {
            const get = stubDownloads({ 'glue.js': 'glue source' });
            stubFetch({ 'module.wasm': wasmBytes });
            WasmModule.setConfig(WASMMODULE_BASIS, { glueUrl: 'glue.js', wasmUrl: 'module.wasm', maxRetries: 0 });

            await request(WASMMODULE_BASIS);
            expect(get.firstCall.args[1]).to.include({ retry: false, maxRetries: 0 });
        });

        it('fails the request when the glue script fails to download', async function () {
            stubDownloads({});
            stubFetch({ 'module.wasm': wasmBytes });
            WasmModule.setConfig(WASMMODULE_DRACO, { glueUrl: 'glue.js', wasmUrl: 'module.wasm', errorHandler() {} });

            expect((await request(WASMMODULE_DRACO)).error).to.contain('glue.js');
        });

        it('fails the request when the wasm fails to download', async function () {
            stub(console, 'warn');
            stubDownloads({ 'glue.js': 'glue source' });
            stubFetch({});
            WasmModule.setConfig(WASMMODULE_DRACO, { glueUrl: 'glue.js', wasmUrl: 'module.wasm', errorHandler() {} });

            const { error } = await request(WASMMODULE_DRACO);
            expect(error).to.contain('module.wasm').and.to.contain('404');
        });

        it('fails the request when the wasm does not compile', async function () {
            stub(console, 'warn');
            stubDownloads({ 'glue.js': 'glue source' });
            stubFetch({ 'module.wasm': Uint8Array.of(1, 2, 3) });
            WasmModule.setConfig(WASMMODULE_BASIS, { glueUrl: 'glue.js', wasmUrl: 'module.wasm', errorHandler() {} });

            expect((await request(WASMMODULE_BASIS)).error).to.contain('module.wasm');
        });

        it('loads the module again for a request after a failure', async function () {
            const failing = stubDownloads({});
            WasmModule.setConfig(WASMMODULE_BASIS, { fallbackUrl: 'fallback.js', errorHandler() {} });
            expect((await request(WASMMODULE_BASIS)).error).to.contain('fallback.js');

            failing.restore();
            stubDownloads({ 'fallback.js': 'fallback source' });
            expect((await request(WASMMODULE_BASIS)).instance.source).to.equal('fallback source');
        });
    });

    describe('imported modules', function () {

        afterEach(function () {
            resetWasmModule(WASMMODULE_MESHOPT);
        });

        it('gives the configured decoder once it is ready', async function () {
            let ready = false;
            const decoder = {
                ready: new Promise((resolve) => {
                    setTimeout(resolve, 10);
                }).then(() => {
                    ready = true;
                })
            };
            WasmModule.setConfig(WASMMODULE_MESHOPT, { decoder });

            expect(await request(WASMMODULE_MESHOPT)).to.deep.equal({ instance: decoder });
            expect(ready).to.equal(true);
        });

        it('imports the module, and gives its export named after the module', async function () {
            const code = 'export const MeshoptDecoder = { name: "decoder" }; export default "default";';
            WasmModule.setConfig(WASMMODULE_MESHOPT, { url: `data:text/javascript,${encodeURIComponent(code)}` });

            expect((await request(WASMMODULE_MESHOPT)).instance).to.deep.equal({ name: 'decoder' });
        });

        it('fails the request without a url or a decoder', async function () {
            WasmModule.setConfig(WASMMODULE_MESHOPT, { errorHandler() {} });

            expect((await request(WASMMODULE_MESHOPT)).error).to.be.a('string');
        });
    });
});
