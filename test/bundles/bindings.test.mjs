import { expect } from 'chai';

import {
    ESM_TARGETS, UMD_TARGETS,
    createAppFrom, loadEsm, loadUmdCjs, loadUmdGlobal, mutableExports, setupDom, teardownDom
} from './helpers.mjs';

// guards the #8836 regression: `pc.app` must stay a live binding on the umd namespace, so that
// reading the global `pc.app` reflects the app created later. A plain property would keep its
// load-time null.
describe('build / live bindings (pc.app)', function () {
    this.timeout(30000);

    describe('umd global', function () {
        UMD_TARGETS.forEach((t) => {
            it(t.name, function () {
                const { pc, dom } = loadUmdGlobal(t.path);
                expect(Object.getOwnPropertyDescriptor(pc, 'app').get, 'app is a live getter').to.be.a('function');
                expect(pc.app, 'app starts null').to.be.null;
                const app = createAppFrom(pc, dom.window.document);
                expect(pc.app, 'app updates after construct').to.equal(app);
                app.destroy();
                dom.window.close();
            });
        });
    });

    describe('umd commonjs', function () {
        UMD_TARGETS.forEach((t) => {
            it(t.name, function () {
                const pc = loadUmdCjs(t.path);
                expect(Object.getOwnPropertyDescriptor(pc, 'app').get, 'app is a live getter').to.be.a('function');
                expect(pc.app, 'app starts null').to.be.null;
            });
        });
    });

    describe('esm', function () {
        afterEach(teardownDom);

        ESM_TARGETS.forEach((t) => {
            it(t.name, async function () {
                setupDom();
                const pc = await loadEsm(t.path);
                const app = createAppFrom(pc, global.document);
                expect(pc.app, 'app updates after construct').to.equal(app);
                app.destroy();
            });
        });
    });
});

// guards the #8839 follow-up: #8837 made every umd export getter-only, silently breaking
// consumers that reassign members of the global `pc` (e.g. the editor's classic-script worker
// overriding pc.createScript). exports must stay writable while keeping their live binding.
describe('build / overridable exports (#8839)', function () {
    this.timeout(30000);

    describe('umd global', function () {
        UMD_TARGETS.forEach((t) => {
            it(t.name, function () {
                const { pc, dom } = loadUmdGlobal(t.path);
                const stub = function stub() {};
                pc.createScript = stub;
                expect(pc.createScript, 'override takes effect').to.equal(stub);
                // overriding one member must not break another member's live binding
                const app = createAppFrom(pc, dom.window.document);
                expect(pc.app, 'live binding survives override').to.equal(app);
                app.destroy();
                dom.window.close();
            });
        });
    });

    describe('umd commonjs', function () {
        UMD_TARGETS.forEach((t) => {
            it(t.name, function () {
                const pc = loadUmdCjs(t.path);
                const stub = function stub() {};
                pc.createScript = stub;
                expect(pc.createScript, 'override takes effect').to.equal(stub);
            });
        });
    });
});

// the spot-checks above prove the two real-world break cases (#8836 `app`, #8839 `createScript`)
// end to end; this generalizes them to the whole surface. Every umd export must be overridable, and
// only the exports that the engine reassigns after it has loaded may be accessors, because about
// 1,400 of them take almost half of the load time (#10451).
describe('build / all umd exports', function () {
    this.timeout(30000);

    let mutable;

    before(function () {
        mutable = mutableExports();
        expect(mutable, 'mutable exports of the source').to.include('app');
    });

    UMD_TARGETS.forEach((t) => {
        it(`${t.name} has accessors for the mutable exports only`, function () {
            const { pc, dom } = loadUmdGlobal(t.path);
            const descriptors = Object.entries(Object.getOwnPropertyDescriptors(pc));
            const accessors = descriptors.filter(([, d]) => d.get).map(([k]) => k);
            expect(accessors).to.have.members(mutable.filter(k => k in pc));
            dom.window.close();
        });

        it(`${t.name} is overridable`, function () {
            const { pc, dom } = loadUmdGlobal(t.path);
            const stub = {};
            const keys = Object.keys(pc);
            keys.forEach((k) => {
                pc[k] = stub;
            });
            expect(keys.filter(k => pc[k] !== stub), 'exports not overridable').to.be.empty;
            expect(Object.keys(pc), 'overrides stay enumerable').to.deep.equal(keys);
            dom.window.close();
        });
    });

    it('commonjs exports are marked as an ES module', function () {
        UMD_TARGETS.forEach((t) => {
            const pc = loadUmdCjs(t.path);
            expect(pc.__esModule, t.name).to.equal(true);
            expect(Object.keys(pc), t.name).to.not.include('__esModule');
        });
    });
});
