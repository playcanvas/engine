import { expect } from 'chai';
import { restore, stub } from 'sinon';

import { WASMMODULE_MESHOPT } from '../../../src/framework/constants.js';
import { meshoptInitialize } from '../../../src/framework/parsers/meshopt-decoder.js';
import { resetWasmModule, WasmModule } from '../../../src/framework/wasm-module.js';

describe('meshoptInitialize (deprecated)', function () {

    afterEach(function () {
        restore();
        resetWasmModule(WASMMODULE_MESHOPT);
    });

    it('configures the decoder with WasmModule', function () {
        const warn = stub(console, 'warn');
        const decoder = { supported: true };
        meshoptInitialize({ decoder, numWorkers: 2 });

        expect(WasmModule.getConfig(WASMMODULE_MESHOPT)).to.deep.equal({ decoder, numWorkers: 2 });
        expect(warn.args.join()).to.contain('DEPRECATED').and.to.contain('meshoptInitialize');
    });
});
