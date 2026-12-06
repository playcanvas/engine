import { expect } from 'chai';
import { restore, stub } from 'sinon';

import { WasmModule } from '../../src/core/wasm-module.js';
import { decodeIntegerBlind } from '../../src/framework/parsers/sog-integer-blind.js';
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

        it('reports an aborted module once, also when it then rejects', async function () {
            const name = uniqueName();
            const errorHandler = stub();
            WasmModule.setConfig(name, { glueUrl: 'glue.js', wasmUrl: 'module.wasm', errorHandler });
            const result = request(name);
            loadScript(0, () => {
                window[name] = ({ onAbort }) => {
                    onAbort();
                    return Promise.reject(new Error('aborted'));
                };
            });
            expect((await result).error).to.contain('aborted');
            await new Promise((resolve) => {
                setTimeout(resolve, 0);
            });
            expect(errorHandler.calledOnce).to.equal(true);
        });

        it('fails the request for a configuration without a url', async function () {
            const name = uniqueName();
            WasmModule.setConfig(name, { glueUrl: 'glue.js', errorHandler() {} });
            const { error } = await request(name);
            expect(error).to.contain(name).and.contain('wasmUrl').and.contain('fallbackUrl');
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

        it('fails the request when the module rejects with an empty error', async function () {
            const name = uniqueName();
            WasmModule.setConfig(name, { glueUrl: 'glue.js', wasmUrl: 'module.wasm', errorHandler() {} });
            const result = request(name);
            loadScript(0, () => {
                window[name] = () => Promise.reject(new Error(''));
            });
            const { error } = await result;
            expect(error).to.be.a('string').and.not.equal('');
        });

        it('fails the request when the module factory throws undefined', async function () {
            const name = uniqueName();
            WasmModule.setConfig(name, { glueUrl: 'glue.js', wasmUrl: 'module.wasm', errorHandler() {} });
            const result = request(name);
            loadScript(0, () => {
                // a value without a message, which is also the unset state of the exception kept
                // from the callbacks
                const nothing = undefined;
                window[name] = () => {
                    throw nothing;
                };
            });
            const { error } = await result;
            expect(error).to.be.a('string').and.not.equal('');
        });

        it('fails the request when the module rejects with a symbol', async function () {
            const name = uniqueName();
            WasmModule.setConfig(name, { glueUrl: 'glue.js', wasmUrl: 'module.wasm', errorHandler() {} });
            const result = request(name);
            loadScript(0, () => {
                window[name] = () => Promise.reject(Symbol('failed'));
            });
            expect((await result).error).to.contain('failed');
        });

        it('loads the module once configured after a configuration was cleared', async function () {
            const name = uniqueName();
            const result = request(name);
            WasmModule.setConfig(name);
            WasmModule.setConfig(name, { glueUrl: 'glue.js', wasmUrl: 'module.wasm' });
            loadScript(0, () => {
                window[name] = () => Promise.resolve('instance');
            });
            expect(await result).to.deep.equal({ instance: 'instance' });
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

    describe('the ZSTD decoder of SOG integer blind data', function () {

        it('fails the decode when the decoder module fails to load', async function () {
            WasmModule.setConfig('ZstdDecoderModule', { glueUrl: 'zstd.js', wasmUrl: 'zstd.wasm', errorHandler() {} });
            const entry = { files: ['blind_0.bin'], format: 'r32u', compression: 'zstd' };
            const decode = decodeIntegerBlind(entry, new Uint8Array(4), 1, 1);
            failScript(0);
            const settled = await Promise.race([
                decode.then(() => 'resolved', err => err),
                new Promise((resolve) => {
                    setTimeout(() => resolve('pending'), 500);
                })
            ]);
            expect(settled).to.be.an('error');
            expect(settled.message).to.contain('ZSTD decoder');
        });
    });
});
