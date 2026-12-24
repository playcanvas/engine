import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { expect } from 'chai';

import {
    ESM_TARGETS, EXPECTED_EXPORTS, SOURCE_INDEX, UMD_TARGETS,
    exportNames, loadEsm, loadUmdGlobal
} from './helpers.mjs';

describe('build / exports', function () {
    this.timeout(30000);

    let source;

    before(async function () {
        source = exportNames(await loadEsm(SOURCE_INDEX));
    });

    describe('expected exports present', function () {
        UMD_TARGETS.forEach((t) => {
            it(t.name, function () {
                const { pc, dom } = loadUmdGlobal(t.path);
                EXPECTED_EXPORTS.forEach(n => expect(pc, n).to.have.property(n));
                dom.window.close();
            });
        });

        ESM_TARGETS.forEach((t) => {
            it(t.name, async function () {
                const ns = await loadEsm(t.path);
                EXPECTED_EXPORTS.forEach(n => expect(ns, n).to.have.property(n));
            });
        });
    });

    describe('export parity with src/index.js', function () {
        UMD_TARGETS.forEach((t) => {
            it(t.name, function () {
                const { pc, dom } = loadUmdGlobal(t.path);
                expect(exportNames(pc)).to.deep.equal(source);
                dom.window.close();
            });
        });

        ESM_TARGETS.forEach((t) => {
            it(t.name, async function () {
                expect(exportNames(await loadEsm(t.path))).to.deep.equal(source);
            });
        });
    });

    // the root entry point is the only one: the platform package condition, not an entry point,
    // picks the device and the shader chunks an application bundles
    it('has no device entry points', function () {
        expect(() => import.meta.resolve('playcanvas/webgl')).to.throw();
        expect(() => import.meta.resolve('playcanvas/webgpu')).to.throw();
    });

    // the build files are not package subpaths: importing one beside the root entry point would
    // bundle a second copy of the engine, so they are only reached by file path or URL
    it('exposes no build subpaths', function () {
        expect(() => import.meta.resolve('playcanvas/build/playcanvas.mjs')).to.throw();
        expect(() => import.meta.resolve('playcanvas/build/playcanvas.js')).to.throw();
        expect(() => import.meta.resolve('playcanvas/build/playcanvas/src/index.js')).to.throw();
        expect(import.meta.resolve('playcanvas/package.json')).to.match(/\/package\.json$/);
    });

    // the package ships one declaration file: the per-module declarations the types build emits
    // are only its input, so the files npm publishes must not include them
    it('publishes a single declaration file', function () {
        const root = fileURLToPath(new URL('../../', import.meta.url));
        const [pack] = JSON.parse(execSync('npm pack --dry-run --json --ignore-scripts', { cwd: root, encoding: 'utf8' }));
        const types = pack.files.map(file => file.path).filter(path => path.endsWith('.d.ts'));
        expect(types).to.deep.equal(['build/playcanvas.d.ts']);
    });
});
