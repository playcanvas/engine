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

    // the 'playcanvas/webgl' and 'playcanvas/webgpu' entry points export the names of the root entry
    // point, with the device-specific ones bound to their device, and share all other modules
    describe('device entry points', function () {
        const build = p => fileURLToPath(new URL(`../../build/${p}`, import.meta.url));

        // the features that are one feature for both devices, their shader chunks and device code
        // picked by package condition, so each device entry point exports the one of the root
        const shared = [
            ['featureParticles', 'feature-particles.js'], ['featureFontAssets', 'feature-font-assets.js'],
            ['featureLights', 'feature-lights.js'], ['featureLightmapper', 'feature-lightmapper.js'], ['featureLightsBasic', 'feature-lights-basic.js'],
            ['featureClusteredLights', 'feature-clustered-lights.js'],
            ['featureDirectionalShadows', 'feature-directional-shadows.js'], ['featureDirectionalPcf', 'feature-directional-pcf.js'],
            ['featureDirectionalPcss', 'feature-directional-pcss.js'], ['featureDirectionalVsm', 'feature-directional-vsm.js'], ['featureLocalShadows', 'feature-local-shadows.js'],
            ['featureAreaLights', 'feature-area-lights.js'], ['featureXr', 'feature-xr.js']
        ];

        const entries = [
            {
                specifier: 'playcanvas/webgl',
                file: 'index-webgl.js',
                create: 'graphics-device-create-webgl.js',
                gsplat: 'featureGsplatWebgl',
                all: 'featureAllWebgl'
            },
            {
                specifier: 'playcanvas/webgpu',
                file: 'index-webgpu.js',
                create: 'graphics-device-create-webgpu.js',
                gsplat: 'featureGsplatWebgpu',
                all: 'featureAllWebgpu'
            }
        ];

        entries.forEach((entry) => {
            it(`${entry.specifier} resolves to the esm tree through the package exports`, function () {
                expect(fileURLToPath(import.meta.resolve(entry.specifier))).to.equal(build(`playcanvas/src/${entry.file}`));
            });

            ['playcanvas', 'playcanvas.dbg'].forEach((tree) => {
                it(`${tree}/src/${entry.file} binds the device-specific exports to its device`, async function () {
                    const ns = await loadEsm(build(`${tree}/src/${entry.file}`));
                    const root = await loadEsm(build(`${tree}/src/index.js`));
                    const create = await loadEsm(build(`${tree}/src/platform/graphics/${entry.create}`));
                    const gsplat = await loadEsm(build(`${tree}/src/framework/features/feature-gsplat.js`));
                    const all = await loadEsm(build(`${tree}/src/framework/features/feature-all.js`));

                    expect(exportNames(ns)).to.deep.equal(source);
                    expect(ns.createGraphicsDevice, 'createGraphicsDevice').to.equal(create.createGraphicsDevice);
                    expect(ns.createGraphicsDevice, 'createGraphicsDevice').to.not.equal(root.createGraphicsDevice);
                    expect(ns.featureGsplat, 'featureGsplat').to.equal(gsplat[entry.gsplat]);
                    expect(ns.featureAll, 'featureAll').to.equal(all[entry.all]);
                    const sharedModules = await Promise.all(shared.map(([, file]) => loadEsm(build(`${tree}/src/framework/features/${file}`))));
                    shared.forEach(([name], i) => {
                        expect(ns[name], name).to.equal(sharedModules[i][name]);
                        expect(ns[name], name).to.equal(root[name]);
                    });

                    // the same module instances as the root entry point
                    expect(ns.Entity).to.equal(root.Entity);
                    expect(ns.AppBase).to.equal(root.AppBase);
                });
            });
        });
    });
});
