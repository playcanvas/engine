import { expect } from 'chai';
import { restore, stub } from 'sinon';

import { WASMMODULE_BASIS } from '../../../src/framework/constants.js';
import { basisInitialize, basisTranscode } from '../../../src/framework/handlers/basis.js';
import { resetWasmModule, WasmModule } from '../../../src/framework/wasm-module.js';
import { http } from '../../../src/platform/net/http.js';
import { jsdomSetup, jsdomTeardown } from '../../jsdom.mjs';

describe('basisTranscode', function () {

    // a device without compressed texture formats
    const device = { isWebGPU: false };

    // a transcode, as a promise settling with the error the callback is given
    const transcode = url => new Promise((resolve) => {
        expect(basisTranscode(device, url, new ArrayBuffer(4), resolve)).to.equal(true);
    });

    // answers the download of the transcoder script with its source, or fails it
    const stubDownload = (source) => {
        return stub(http, 'get').callsFake((url, options, callback) => {
            if (source) {
                callback(null, source);
            } else {
                callback(404);
            }
        });
    };

    beforeEach(function () {
        jsdomSetup();
    });

    afterEach(function () {
        restore();
        resetWasmModule(WASMMODULE_BASIS);
        jsdomTeardown();
    });

    it('transcodes nothing when the transcoder is not configured', function () {
        const callback = stub();
        expect(basisTranscode(device, 'a.basis', new ArrayBuffer(4), callback)).to.equal(false);
        expect(callback.called).to.equal(false);
    });

    it('does not answer a transcode made before the transcoder was configured', async function () {
        const early = stub();
        basisTranscode(device, 'a.basis', new ArrayBuffer(4), early);

        stubDownload(null);
        WasmModule.setConfig(WASMMODULE_BASIS, { fallbackUrl: 'basis.js', errorHandler() {} });
        await transcode('b.basis');
        expect(early.called).to.equal(false);
    });

    it('fails the waiting transcodes when the transcoder fails to load, and loads it again for the next', async function () {
        const get = stubDownload(null);
        WasmModule.setConfig(WASMMODULE_BASIS, { fallbackUrl: 'basis.js', errorHandler() {} });

        const errors = await Promise.all([transcode('a.basis'), transcode('b.basis')]);
        for (const err of errors) {
            expect(err).to.contain('Failed to load the Basis transcoder').and.to.contain('basis.js');
        }
        expect(get.callCount).to.equal(1);

        await transcode('c.basis');
        expect(get.callCount).to.equal(2);
    });

    it('fails the waiting transcodes when the workers cannot start, and starts them again for the next', async function () {
        const get = stubDownload('basis source');

        // the first worker starts, and the second is blocked, as by a content security policy
        const workers = [];
        let attempts = 0;
        stub(globalThis, 'Worker').value(class {
            constructor() {
                if (attempts++ % 2 === 1) {
                    throw new Error('worker blocked');
                }
                this.terminated = false;
                workers.push(this);
            }

            postMessage() {}

            addEventListener() {}

            terminate() {
                this.terminated = true;
            }
        });
        WasmModule.setConfig(WASMMODULE_BASIS, { fallbackUrl: 'basis.js', numWorkers: 2 });

        const errors = await Promise.all([transcode('a.basis'), transcode('b.basis')]);
        for (const err of errors) {
            expect(err).to.contain('Failed to start the Basis transcoder workers').and.to.contain('worker blocked');
        }
        expect(workers).to.have.lengthOf(1);
        expect(workers[0].terminated).to.equal(true);

        // the next transcode starts the workers again, from the transcoder already loaded
        expect(await transcode('c.basis')).to.contain('Failed to start the Basis transcoder workers');
        expect(attempts).to.equal(4);
        expect(get.callCount).to.equal(1);
    });

    it('terminates a worker whose init message fails', async function () {
        stubDownload('basis source');
        const workers = [];
        stub(globalThis, 'Worker').value(class {
            constructor() {
                this.terminated = false;
                workers.push(this);
            }

            postMessage() {
                throw new Error('cannot clone');
            }

            addEventListener() {}

            terminate() {
                this.terminated = true;
            }
        });
        WasmModule.setConfig(WASMMODULE_BASIS, { fallbackUrl: 'basis.js' });

        expect(await transcode('a.basis')).to.contain('cannot clone');
        expect(workers).to.have.lengthOf(1);
        expect(workers[0].terminated).to.equal(true);
    });

    // runs after the other transcodes, as the workers it starts stay for the module's later ones
    it('starts the configured workers with the configured format priorities', async function () {
        stubDownload('basis source');
        const workers = [];
        stub(globalThis, 'Worker').value(class {
            constructor(url) {
                this.url = url;
                this.messages = [];
                workers.push(this);
            }

            postMessage(message) {
                this.messages.push(message);
            }

            addEventListener() {}
        });
        WasmModule.setConfig(WASMMODULE_BASIS, { fallbackUrl: 'basis.js', numWorkers: 3, rgbPriority: ['astc'] });

        basisTranscode(device, 'a.basis', new ArrayBuffer(4), () => {});
        await new Promise((resolve) => {
            setTimeout(resolve);
        });

        expect(workers).to.have.lengthOf(3);
        const init = workers[0].messages[0];
        expect(init.type).to.equal('init');
        expect(init.config.module).to.equal(null);
        expect(init.config.rgbPriority).to.deep.equal(['astc']);
        expect(init.config.rgbaPriority).to.include('astc');
    });

    describe('basisInitialize (deprecated)', function () {

        /** @type {import('sinon').SinonStub} */
        let get;

        /** @type {import('sinon').SinonStub} */
        let warn;

        // the urls of the scripts downloaded
        const downloads = () => get.args.map(args => args[0]);

        // waits for the downloads started by a preload
        const settle = () => new Promise((resolve) => {
            setTimeout(resolve);
        });

        beforeEach(function () {
            get = stubDownload('basis source');
            warn = stub(console, 'warn');
        });

        it('configures the transcoder with WasmModule, and loads it', async function () {
            basisInitialize({ fallbackUrl: 'basis.js', numWorkers: 2 });
            await settle();

            expect(WasmModule.getConfig(WASMMODULE_BASIS)).to.deep.equal({ fallbackUrl: 'basis.js', numWorkers: 2 });
            expect(downloads()).to.deep.equal(['basis.js']);
            expect(warn.args.join()).to.contain('DEPRECATED').and.to.contain('basisInitialize');
        });

        it('keeps the urls already configured, and does not load with lazyInit', async function () {
            WasmModule.setConfig(WASMMODULE_BASIS, { fallbackUrl: 'basis.js' });
            basisInitialize({ numWorkers: 2, lazyInit: true });
            await settle();

            expect(WasmModule.getConfig(WASMMODULE_BASIS)).to.deep.equal({ fallbackUrl: 'basis.js', numWorkers: 2 });
            expect(downloads()).to.deep.equal([]);
        });

        it('loads the configured transcoder when called without a config, as the Editor calls it', async function () {
            WasmModule.setConfig(WASMMODULE_BASIS, { fallbackUrl: 'basis.js' });
            basisInitialize();
            await settle();

            expect(downloads()).to.deep.equal(['basis.js']);
        });

        it('does not load a transcoder without urls', async function () {
            basisInitialize({ numWorkers: 2 });
            await settle();

            expect(downloads()).to.deep.equal([]);
        });
    });
});
