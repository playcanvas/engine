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

        const entries = [
            {
                specifier: 'playcanvas/webgl',
                file: 'index-webgl.js',
                create: 'graphics-device-create-webgl.js',
                gsplat: 'featureGsplatWebgl',
                fontAssets: 'featureFontAssetsWebgl',
                all: 'featureAllWebgl',
                lighting: [
                    ['featureLights', 'feature-lights.js'], ['featureLightmapper', 'feature-lightmapper.js'], ['featureLightsBasic', 'feature-lights-basic.js'],
                    ['featureClusteredLights', 'feature-clustered-lights.js'],
                    ['featureDirectionalShadows', 'feature-directional-shadows.js'], ['featureDirectionalPcf', 'feature-directional-pcf.js'],
                    ['featureDirectionalPcss', 'feature-directional-pcss.js'], ['featureDirectionalVsm', 'feature-directional-vsm.js'], ['featureLocalShadows', 'feature-local-shadows.js'],
                    ['featureAreaLights', 'feature-area-lights.js'], ['featureXr', 'feature-xr.js']
                ].map(([name, file]) => ({ name, file, device: `${name}Webgl` }))
            },
            {
                specifier: 'playcanvas/webgpu',
                file: 'index-webgpu.js',
                create: 'graphics-device-create-webgpu.js',
                gsplat: 'featureGsplatWebgpu',
                fontAssets: 'featureFontAssetsWebgpu',
                all: 'featureAllWebgpu',
                lighting: [
                    ['featureLights', 'feature-lights.js'], ['featureLightmapper', 'feature-lightmapper.js'], ['featureLightsBasic', 'feature-lights-basic.js'],
                    ['featureClusteredLights', 'feature-clustered-lights.js'],
                    ['featureDirectionalShadows', 'feature-directional-shadows.js'], ['featureDirectionalPcf', 'feature-directional-pcf.js'],
                    ['featureDirectionalPcss', 'feature-directional-pcss.js'], ['featureDirectionalVsm', 'feature-directional-vsm.js'], ['featureLocalShadows', 'feature-local-shadows.js'],
                    ['featureAreaLights', 'feature-area-lights.js'], ['featureXr', 'feature-xr.js']
                ].map(([name, file]) => ({ name, file, device: `${name}Webgpu` }))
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
                    const particles = await loadEsm(build(`${tree}/src/framework/features/feature-particles.js`));
                    const gsplat = await loadEsm(build(`${tree}/src/framework/features/feature-gsplat.js`));
                    const fontAssets = await loadEsm(build(`${tree}/src/framework/features/feature-font-assets.js`));
                    const all = await loadEsm(build(`${tree}/src/framework/features/feature-all.js`));

                    expect(exportNames(ns)).to.deep.equal(source);
                    expect(ns.createGraphicsDevice, 'createGraphicsDevice').to.equal(create.createGraphicsDevice);
                    expect(ns.createGraphicsDevice, 'createGraphicsDevice').to.not.equal(root.createGraphicsDevice);
                    // one feature for both devices, its shader chunks picked by package condition
                    expect(ns.featureParticles, 'featureParticles').to.equal(particles.featureParticles);
                    expect(ns.featureParticles, 'featureParticles').to.equal(root.featureParticles);
                    expect(ns.featureGsplat, 'featureGsplat').to.equal(gsplat[entry.gsplat]);
                    expect(ns.featureFontAssets, 'featureFontAssets').to.equal(fontAssets[entry.fontAssets]);
                    expect(ns.featureAll, 'featureAll').to.equal(all[entry.all]);
                    const lightingModules = await Promise.all(entry.lighting.map(({ file }) => loadEsm(build(`${tree}/src/framework/features/${file}`))));
                    entry.lighting.forEach(({ name, device }, i) => {
                        expect(ns[name], name).to.equal(lightingModules[i][device]);
                    });

                    // the same module instances as the root entry point
                    expect(ns.Entity).to.equal(root.Entity);
                    expect(ns.AppBase).to.equal(root.AppBase);
                });
            });
        });
    });
});
