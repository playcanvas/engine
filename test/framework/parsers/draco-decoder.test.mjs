import { expect } from 'chai';
import { restore, stub } from 'sinon';

import { WASMMODULE_DRACO } from '../../../src/framework/constants.js';
import { dracoDecode, dracoInitialize } from '../../../src/framework/parsers/draco-decoder.js';
import { resetWasmModule, WasmModule } from '../../../src/framework/wasm-module.js';
import { http } from '../../../src/platform/net/http.js';
import { jsdomSetup, jsdomTeardown } from '../../jsdom.mjs';

describe('dracoDecode', function () {

    // a decode, as a promise settling with the error the callback is given
    const decode = () => new Promise((resolve) => {
        expect(dracoDecode(new ArrayBuffer(4), resolve)).to.equal(true);
    });

    beforeEach(function () {
        jsdomSetup();
    });

    afterEach(function () {
        restore();
        resetWasmModule(WASMMODULE_DRACO);
        jsdomTeardown();
    });

    it('decodes nothing when the decoder is not configured', function () {
        const callback = stub();
        expect(dracoDecode(new ArrayBuffer(4), callback)).to.equal(false);
        expect(callback.called).to.equal(false);
    });

    it('fails the waiting decodes when the decoder fails to load, and loads it again for the next', async function () {
        const get = stub(http, 'get').callsFake((url, options, callback) => callback(404));
        WasmModule.setConfig(WASMMODULE_DRACO, { fallbackUrl: 'draco.js', errorHandler() {} });

        const errors = await Promise.all([decode(), decode()]);
        for (const err of errors) {
            expect(err.message).to.contain('Failed to load the Draco decoder').and.to.contain('draco.js');
        }
        expect(get.callCount).to.equal(1);

        await decode();
        expect(get.callCount).to.equal(2);
    });

    describe('dracoInitialize (deprecated)', function () {

        // waits for the downloads started by a preload
        const settle = () => new Promise((resolve) => {
            setTimeout(resolve);
        });

        it('configures the decoder with WasmModule, with its jsUrl as the glueUrl, and loads it', async function () {
            const get = stub(http, 'get').callsFake((url, options, callback) => callback(null, 'draco source'));
            const warn = stub(console, 'warn');
            const wasm = Uint8Array.of(0x0, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00);
            stub(globalThis, 'fetch').callsFake(() => Promise.resolve(new Response(wasm, { headers: { 'Content-Type': 'application/wasm' } })));

            dracoInitialize({ jsUrl: 'draco.js', wasmUrl: 'draco.wasm', numWorkers: 4, lazyInit: true });
            await settle();
            expect(WasmModule.getConfig(WASMMODULE_DRACO)).to.deep.equal({ glueUrl: 'draco.js', wasmUrl: 'draco.wasm', numWorkers: 4 });
            expect(get.called).to.equal(false);
            expect(warn.args.join()).to.contain('DEPRECATED').and.to.contain('dracoInitialize');

            dracoInitialize();
            await settle();
            expect(get.args.map(args => args[0])).to.deep.equal(['draco.js']);
        });
    });
});
