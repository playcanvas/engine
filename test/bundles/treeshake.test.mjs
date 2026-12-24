import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

import { expect } from 'chai';
import esbuild from 'esbuild';

import { setupDom, teardownDom } from './helpers.mjs';

// bundle small apps against the esm tree the way a consumer's bundler would. every module in the
// package is declared side-effect-free ("sideEffects": false in package.json), which cuts both
// ways: a module-scope side effect anywhere reachable from src/index.js (as the deprecated.js
// prototype patches once were) drags hundreds of KB into every consumer bundle, while a deprecated
// shim that is not attached to the class that owns it gets dropped from consumer bundles entirely.
// The first test guards the former, the second the latter.
describe('build / treeshake', function () {
    this.timeout(30000);

    // resolves to the same file as `import 'playcanvas'` under the production condition
    const ESM_TREE_INDEX = fileURLToPath(new URL('../../build/playcanvas/src/index.js', import.meta.url));
    const REPO_ROOT = fileURLToPath(new URL('../..', import.meta.url));

    const bundle = (contents, format = 'esm', conditions = []) => esbuild.build({
        stdin: { contents, resolveDir: REPO_ROOT, loader: 'js' },
        conditions,
        alias: { playcanvas: ESM_TREE_INDEX },
        bundle: true,
        minify: true,
        write: false,
        metafile: true,
        format,
        target: 'es2020',
        // the engine's worker sources import these for node support; real app bundlers must
        // externalize them the same way
        external: ['node:worker_threads', 'url'],
        logLevel: 'silent'
    });

    it('a single small import stays small', async function () {
        const result = await bundle('import { Vec3 } from "playcanvas"; console.log(new Vec3(1, 2, 3).length());');
        const bytes = result.outputFiles[0].contents.length;
        expect(bytes, 'bundle size').to.be.greaterThan(500);
        expect(bytes, 'bundle size').to.be.lessThan(10240);
    });

    // the modules of the GLSL and WGSL shader chunks a bundle retains
    const retainedLanguages = (result) => {
        const inputs = Object.keys(Object.values(result.metafile.outputs)[0].inputs);
        return {
            glsl: inputs.filter(path => path.includes('/shader-lib/glsl/')),
            wgsl: inputs.filter(path => path.includes('/shader-lib/wgsl/'))
        };
    };

    // the features that are one feature for both devices: the platform package condition picks
    // their shader chunks, through '#chunks/*', and their device code, through '#features/*'
    const sharedFeatures = [
        { module: 'scene/features/feature-core-chunks.js', name: 'featureCoreChunks' },
        { module: 'scene/features/feature-shadows-core.js', name: 'shadowsCore' },
        { module: 'scene/features/feature-directional-shadows-core.js', name: 'directionalShadowsCore' },
        { module: 'scene/features/feature-vsm-core.js', name: 'vsmCore' },
        { module: 'framework/features/feature-lights-core.js', name: 'lightsCore' },
        { module: 'framework/features/feature-lights-basic.js', name: 'featureLightsBasic' },
        { module: 'framework/features/feature-lights.js', name: 'featureLights' },
        { module: 'framework/features/feature-lightmapper.js', name: 'featureLightmapper' },
        { module: 'framework/features/feature-clustered-lights.js', name: 'featureClusteredLights' },
        { module: 'framework/features/feature-directional-pcf.js', name: 'featureDirectionalPcf' },
        { module: 'framework/features/feature-directional-shadows.js', name: 'featureDirectionalShadows' },
        { module: 'framework/features/feature-local-shadows.js', name: 'featureLocalShadows' },
        { module: 'framework/features/feature-area-lights.js', name: 'featureAreaLights' },
        { module: 'framework/features/feature-directional-pcss.js', name: 'featureDirectionalPcss' },
        { module: 'framework/features/feature-directional-vsm.js', name: 'featureDirectionalVsm' },
        { module: 'framework/features/feature-font-assets.js', name: 'featureFontAssets' },
        { module: 'framework/features/feature-gsplat.js', name: 'featureGsplat' },
        { module: 'framework/features/feature-all.js', name: 'featureAll' }
    ];

    for (const feature of sharedFeatures) {
        it(`${feature.module}: the platform condition of one device leaves out the shader chunks of the other`, async function () {
            const featureModule = fileURLToPath(new URL(`../../build/playcanvas/src/${feature.module}`, import.meta.url));
            const retainedChunks = async conditions => retainedLanguages(await bundle(`
                import { ${feature.name} } from ${JSON.stringify(featureModule)};
                globalThis.__feature = ${feature.name};
            `, 'esm', conditions));

            const webgl = await retainedChunks(['playcanvas-webgl']);
            expect(webgl.glsl, 'GLSL chunks under playcanvas-webgl').to.not.be.empty;
            expect(webgl.wgsl, 'retained WGSL chunks under playcanvas-webgl').to.deep.equal([]);

            const webgpu = await retainedChunks(['playcanvas-webgpu']);
            expect(webgpu.wgsl, 'WGSL chunks under playcanvas-webgpu').to.not.be.empty;
            expect(webgpu.glsl, 'retained GLSL chunks under playcanvas-webgpu').to.deep.equal([]);

            const both = await retainedChunks([]);
            expect(both.glsl, 'GLSL chunks without a condition').to.not.be.empty;
            expect(both.wgsl, 'WGSL chunks without a condition').to.not.be.empty;
        });
    }

    // the XR presentation of each device is device code, picked by the platform condition through
    // '#features/xr'
    it('the platform condition of one device leaves the XR bridge of the other out of featureXr', async function () {
        const bridges = async (conditions) => {
            const result = await bundle(`
                import { featureXr } from "playcanvas";
                globalThis.__feature = featureXr;
            `, 'esm', conditions);
            const inputs = Object.keys(Object.values(result.metafile.outputs)[0].inputs);
            return {
                webgl: inputs.some(path => path.endsWith('/webgl-xr-bridge.js')),
                webgpu: inputs.some(path => path.endsWith('/webgpu-xr-bridge.js'))
            };
        };
        expect(await bridges(['playcanvas-webgl'])).to.deep.equal({ webgl: true, webgpu: false });
        expect(await bridges(['playcanvas-webgpu'])).to.deep.equal({ webgl: false, webgpu: true });
        expect(await bridges([])).to.deep.equal({ webgl: true, webgpu: true });
    });

    // shadow rendering is created by the shadows feature, so the renderer alone does not bring it
    it('the renderer does not retain shadow rendering, which the shadows feature brings', async function () {
        const result = await bundle(`
            import { ForwardRenderer } from "playcanvas";
            globalThis.__renderer = ForwardRenderer;
        `);
        const output = Object.values(result.metafile.outputs)[0];
        const inputs = Object.keys(output.inputs);
        const retained = inputs.filter(path => /\/renderer\/shadow-renderer[^/]*\.js$/.test(path) ||
            path.endsWith('/renderer/shadow-map-cache.js') ||
            path.endsWith('/renderer/shadow-vsm-blur.js') ||
            path.endsWith('/renderer/render-pass-shadow-directional.js') ||
            path.endsWith('/renderer/render-pass-shadow-local-non-clustered.js') ||
            path.includes('/shadow-chunks-') ||
            path.includes('/features/feature-shadows-core') ||
            path.includes('/features/feature-directional-') ||
            path.endsWith('/features/feature-local-shadows.js'));
        expect(retained, 'retained shadow rendering modules').to.deep.equal([]);
    });

    // the PCSS shadows of directional lights are brought by their own feature, so the PCF one does
    // not retain them
    it('featureDirectionalPcf does not retain the directional PCSS chunks, which featureDirectionalPcss brings', async function () {
        const result = await bundle(`
            import { featureDirectionalPcf } from "playcanvas";
            globalThis.__feature = featureDirectionalPcf;
        `);
        const inputs = Object.keys(Object.values(result.metafile.outputs)[0].inputs);
        expect(inputs.some(path => path.includes('/directional-shadow-chunks-')), 'directional shadow chunks').to.equal(true);
        expect(inputs.filter(path => path.includes('/directional-pcss-chunks-') || path.endsWith('/features/feature-directional-pcss.js')), 'retained PCSS modules').to.deep.equal([]);
    });

    // the light direction of engine V2 is a compatibility feature outside featureAll, so an
    // application with every feature does not retain it
    it('featureAll does not retain featureLegacyLightDirection', async function () {
        const result = await bundle(`
            import { featureAll } from "playcanvas";
            globalThis.__feature = featureAll;
        `);
        const inputs = Object.keys(Object.values(result.metafile.outputs)[0].inputs);
        expect(inputs.filter(path => path.endsWith('/features/feature-legacy-light-direction.js')), 'retained legacy light direction').to.deep.equal([]);
    });

    // VSM shadows are brought by the directional VSM feature, and for spot lights by the local
    // shadows of WebGL, so PCF shadows, and the local shadows of WebGPU, do not retain them
    it('featureDirectionalPcf and the local shadows of WebGPU do not retain VSM shadows', async function () {
        const retainedVsm = inputs => inputs.filter(path => path.includes('/vsm-chunks-') ||
            path.endsWith('/renderer/shadow-vsm-blur.js') ||
            path.endsWith('/features/feature-vsm-core.js'));

        const result = await bundle(`
            import { featureDirectionalPcf } from "playcanvas";
            globalThis.__feature = featureDirectionalPcf;
        `);
        expect(retainedVsm(Object.keys(Object.values(result.metafile.outputs)[0].inputs)), 'retained VSM modules').to.deep.equal([]);

        // local shadows bring VSM through their platform part, '#features/local-shadows': not on
        // WebGPU, whose local lights are clustered, and on WebGL or without a condition
        const localShadows = conditions => bundle(`
            import { featureLocalShadows } from "playcanvas";
            globalThis.__feature = featureLocalShadows;
        `, 'esm', conditions);
        const webgpu = await localShadows(['playcanvas-webgpu']);
        expect(retainedVsm(Object.keys(Object.values(webgpu.metafile.outputs)[0].inputs)), 'retained VSM modules of local shadows under playcanvas-webgpu').to.deep.equal([]);

        const webgl = await localShadows(['playcanvas-webgl']);
        expect(Object.keys(Object.values(webgl.metafile.outputs)[0].inputs).some(path => path.endsWith('/vsm-chunks-glsl.js')), 'VSM chunks of local shadows under playcanvas-webgl').to.equal(true);

        const both = await localShadows([]);
        expect(Object.keys(Object.values(both.metafile.outputs)[0].inputs).some(path => path.endsWith('/feature-vsm-core.js')), 'VSM of local shadows without a condition').to.equal(true);
    });

    // area lights are brought by the area lights feature, so the core shader chunks and the
    // renderer do not retain their shader chunks or LUT code
    it('the core shader chunks and the renderer do not retain area lights', async function () {
        const collection = language => fileURLToPath(new URL(`../../build/playcanvas/src/scene/shader-lib/${language}/collections/shader-chunks-${language}.js`, import.meta.url));
        const result = await bundle(`
            import { ForwardRenderer } from "playcanvas";
            import { shaderChunksGLSL } from ${JSON.stringify(collection('glsl'))};
            import { shaderChunksWGSL } from ${JSON.stringify(collection('wgsl'))};
            globalThis.__imports = { ForwardRenderer, shaderChunksGLSL, shaderChunksWGSL };
        `);
        const output = Object.values(result.metafile.outputs)[0];
        const inputs = Object.keys(output.inputs);
        const retained = inputs.filter(path => path.endsWith('/area-light-luts.js') ||
            path.endsWith('/area-light-luts-data.js') ||
            path.endsWith('/lit/frag/ltc.js') ||
            path.endsWith('/lit/frag/clusteredLightArea.js') ||
            path.includes('/area-light-chunks-') ||
            path.endsWith('/features/feature-area-lights.js'));
        expect(retained, 'retained area light modules').to.deep.equal([]);
    });

    // StandardMaterial and the lit shader chunks are only bundled when the application uses a lit
    // material: one it creates, AppOptions#defaultMaterial, or featureDefaultMaterial, which featureAll
    // includes. Meshes without a material have no default without them
    it('AppBase and the light features do not retain StandardMaterial and the lit chunks, which a StandardMaterial brings', async function () {
        const materialModules = async (features, conditions = [], extra = '', defaultMaterial = '') => {
            const result = await bundle(`
                import { AppBase, AppOptions, createGraphicsDevice, ${features.join(', ')} } from "playcanvas";
                ${extra}
                createGraphicsDevice(document.createElement('canvas')).then((device) => {
                    const options = new AppOptions();
                    options.graphicsDevice = device;
                    options.features = [${features.join(', ')}];
                    ${defaultMaterial}
                    new AppBase(document.createElement('canvas')).init(options);
                });
            `, 'esm', conditions);
            const inputs = Object.keys(Object.values(result.metafile.outputs)[0].inputs);
            const has = name => inputs.some(path => path.includes(name));
            return {
                standard: has('/materials/standard-material.js'),
                lit: has('/collections/lit-chunks-'),
                standardChunks: has('/collections/standard-chunks-')
            };
        };

        const none = { standard: false, lit: false, standardChunks: false };
        const all = { standard: true, lit: true, standardChunks: true };
        const lean = await Promise.all([[], ['playcanvas-webgl'], ['playcanvas-webgpu']].map(conditions => materialModules(['featureRender', 'featureLights'], conditions)));
        for (const modules of lean) {
            expect(modules).to.deep.equal(none);
        }

        // a StandardMaterial the application creates, sets as its default material, or that the
        // default material feature creates, brings its chunks
        expect(await materialModules(['featureRender'], ['playcanvas-webgpu'], 'import { StandardMaterial } from "playcanvas"; globalThis.__material = new StandardMaterial();')).to.deep.equal(all);
        expect(await materialModules(['featureRender'], ['playcanvas-webgpu'], 'import { StandardMaterial } from "playcanvas";', 'options.defaultMaterial = new StandardMaterial();')).to.deep.equal(all);
        expect(await materialModules(['featureRender', 'featureDefaultMaterial'], ['playcanvas-webgpu'])).to.deep.equal(all);
    });

    // area lights, with their large lookup tables, are not part of featureLights, so an application
    // listing it does not bundle them, while featureAll does
    it('featureLights does not retain area lights, which featureAreaLights and featureAll bring', async function () {
        const areaLightModules = async (name) => {
            const result = await bundle(`
                import { ${name} } from "playcanvas";
                globalThis.__feature = ${name};
            `);
            const inputs = Object.keys(Object.values(result.metafile.outputs)[0].inputs);
            return inputs.filter(path => path.endsWith('/area-light-luts-data.js') ||
                path.includes('/area-light-chunks-') ||
                path.endsWith('/features/feature-area-lights.js'));
        };

        expect(await areaLightModules('featureLights'), 'area light modules of featureLights').to.deep.equal([]);
        expect(await areaLightModules('featureAreaLights'), 'area light modules of featureAreaLights').to.not.be.empty;
        expect(await areaLightModules('featureAll'), 'area light modules of featureAll').to.not.be.empty;
    });

    // the shader chunks of MSDF text are brought by the font assets feature, so the core shader
    // chunks do not retain them
    it('the core shader chunks do not retain the MSDF text chunks, which the font assets feature brings', async function () {
        const collection = language => fileURLToPath(new URL(`../../build/playcanvas/src/scene/shader-lib/${language}/collections/shader-chunks-${language}.js`, import.meta.url));
        const result = await bundle(`
            import { shaderChunksGLSL } from ${JSON.stringify(collection('glsl'))};
            import { shaderChunksWGSL } from ${JSON.stringify(collection('wgsl'))};
            globalThis.__imports = { shaderChunksGLSL, shaderChunksWGSL };
        `);
        const inputs = Object.keys(Object.values(result.metafile.outputs)[0].inputs);
        const retained = inputs.filter(path => path.endsWith('/frag/msdf.js') || path.endsWith('/vert/msdf.js') ||
            path.includes('/msdf-chunks-'));
        expect(retained, 'retained MSDF chunk modules').to.deep.equal([]);
    });

    // every feature is brought by the all feature, which the application alone does not retain
    it('AppBase does not retain the all feature, which brings every feature', async function () {
        const modules = ['feature-all.js', 'feature-texture-assets.js', 'feature-texture-image.js', 'feature-texture-dds.js',
            'feature-texture-ktx.js', 'feature-texture-hdr.js', 'feature-texture-basis.js', 'feature-font-assets.js',
            'feature-gltf-assets.js', 'feature-gltf-draco.js', 'feature-anim.js', 'feature-gsplat.js',
            'feature-particles.js', 'feature-bundles.js', 'feature-i18n.js'].map(file => `/features/${file}`);
        const retained = inputs => inputs.filter(path => modules.some(module => path.endsWith(module)));

        const result = await bundle(`
            import { AppBase, AppOptions } from "playcanvas";
            globalThis.__imports = { AppBase, AppOptions };
        `);
        const inputs = Object.keys(Object.values(result.metafile.outputs)[0].inputs);
        expect(retained(inputs), 'retained feature modules').to.deep.equal([]);

        // and the all feature does bring every feature
        const withFeature = await bundle(`
            import { AppBase, AppOptions, featureAll } from "playcanvas";
            globalThis.__imports = { AppBase, AppOptions, featureAll };
        `);
        const featureInputs = Object.keys(Object.values(withFeature.metafile.outputs)[0].inputs);
        for (const module of modules) {
            expect(featureInputs.some(path => path.endsWith(module)), module).to.equal(true);
        }
    });

    // asset bundles are brought by the bundles feature, so the asset code that loads from bundles
    // when the feature is installed does not retain them
    it('asset loading does not retain asset bundles, which the bundles feature brings', async function () {
        const result = await bundle(`
            import { Asset, AssetRegistry, ResourceLoader, TextureAtlasHandler } from "playcanvas";
            globalThis.__imports = { Asset, AssetRegistry, ResourceLoader, TextureAtlasHandler };
        `);
        const output = Object.values(result.metafile.outputs)[0];
        const inputs = Object.keys(output.inputs);
        const retained = inputs.filter(path => path.includes('/framework/bundle/') ||
            path.endsWith('/handlers/bundle.js') ||
            path.endsWith('/handlers/untar.js') ||
            path.endsWith('/features/feature-bundles.js'));
        expect(retained, 'retained asset bundle modules').to.deep.equal([]);
    });

    it('AppBase does not retain asset bundles, which the bundles feature brings', async function () {
        const retainedBundles = inputs => inputs.filter(path => path.includes('/framework/bundle/') ||
            path.endsWith('/handlers/bundle.js') ||
            path.endsWith('/handlers/untar.js') ||
            path.endsWith('/features/feature-bundles.js'));

        const result = await bundle(`
            import { AppBase, AppOptions } from "playcanvas";
            globalThis.__imports = { AppBase, AppOptions };
        `);
        const inputs = Object.keys(Object.values(result.metafile.outputs)[0].inputs);
        expect(retainedBundles(inputs), 'retained asset bundle modules').to.deep.equal([]);

        // and the bundles feature does bring them
        const withFeature = await bundle(`
            import { AppBase, AppOptions, featureBundles } from "playcanvas";
            globalThis.__imports = { AppBase, AppOptions, featureBundles };
        `);
        const featureInputs = Object.keys(Object.values(withFeature.metafile.outputs)[0].inputs);
        expect(featureInputs.some(path => path.endsWith('/framework/bundle/bundle-registry.js')), 'bundle registry').to.equal(true);
        expect(featureInputs.some(path => path.endsWith('/handlers/bundle.js')), 'bundle handler').to.equal(true);
    });

    // the texture handler is brought by the texture features, so an application that loads no
    // texture assets does not retain it
    it('AppBase does not retain the texture handler, which the texture features bring', async function () {
        const modules = ['/handlers/texture.js', '/parsers/texture/img.js', '/features/feature-texture-image.js'];
        const retained = inputs => inputs.filter(path => modules.some(module => path.endsWith(module)));

        const result = await bundle(`
            import { AppBase, AppOptions } from "playcanvas";
            globalThis.__imports = { AppBase, AppOptions };
        `);
        const inputs = Object.keys(Object.values(result.metafile.outputs)[0].inputs);
        expect(retained(inputs), 'retained texture handler modules').to.deep.equal([]);

        // and the image texture feature does bring them
        const withFeature = await bundle(`
            import { AppBase, AppOptions, featureTextureImage } from "playcanvas";
            globalThis.__imports = { AppBase, AppOptions, featureTextureImage };
        `);
        const featureInputs = Object.keys(Object.values(withFeature.metafile.outputs)[0].inputs);
        for (const module of modules) {
            expect(featureInputs.some(path => path.endsWith(module)), module).to.equal(true);
        }
    });

    // the parser of the image formats is brought by the image texture feature, so the feature of
    // another format alone does not retain it
    it('featureTextureDds does not retain the image parser, which the image texture feature brings', async function () {
        const result = await bundle(`
            import { AppBase, AppOptions, featureTextureDds } from "playcanvas";
            globalThis.__imports = { AppBase, AppOptions, featureTextureDds };
        `);
        const inputs = Object.keys(Object.values(result.metafile.outputs)[0].inputs);
        expect(inputs.some(path => path.endsWith('/handlers/texture.js')), 'texture handler').to.equal(true);
        expect(inputs.filter(path => path.endsWith('/parsers/texture/img.js')), 'retained image parser').to.deep.equal([]);
    });

    // the texture assets feature brings every texture format
    it('featureTextureAssets brings the parsers of all texture formats', async function () {
        const result = await bundle(`
            import { AppBase, AppOptions, featureTextureAssets } from "playcanvas";
            globalThis.__imports = { AppBase, AppOptions, featureTextureAssets };
        `);
        const inputs = Object.keys(Object.values(result.metafile.outputs)[0].inputs);
        for (const module of ['img', 'dds', 'ktx', 'hdr', 'basis', 'ktx2']) {
            expect(inputs.some(path => path.endsWith(`/parsers/texture/${module}.js`)), module).to.equal(true);
        }
    });

    // the parsers of texture file formats with a feature are brought by their feature, so the
    // image texture feature alone does not retain them
    [
        { format: 'DDS', feature: 'featureTextureDds', featureFile: 'feature-texture-dds.js', modules: ['/parsers/texture/dds.js'] },
        { format: 'KTX', feature: 'featureTextureKtx', featureFile: 'feature-texture-ktx.js', modules: ['/parsers/texture/ktx.js'] },
        { format: 'HDR', feature: 'featureTextureHdr', featureFile: 'feature-texture-hdr.js', modules: ['/parsers/texture/hdr.js'] },
        {
            format: 'Basis',
            feature: 'featureTextureBasis',
            featureFile: 'feature-texture-basis.js',
            // the parsers of both containers, and the Basis transcoder they share
            modules: ['/parsers/texture/basis.js', '/parsers/texture/ktx2.js', '/handlers/basis.js', '/handlers/basis-worker.js']
        }
    ].forEach(({ format, feature, featureFile, modules }) => {
        it(`featureTextureImage does not retain the ${format} parsers, which the ${format} texture feature brings`, async function () {
            const retained = inputs => inputs.filter(path => modules.some(module => path.endsWith(module)) ||
                path.endsWith(`/features/${featureFile}`));

            const result = await bundle(`
                import { AppBase, AppOptions, featureTextureImage } from "playcanvas";
                globalThis.__imports = { AppBase, AppOptions, featureTextureImage };
            `);
            const inputs = Object.keys(Object.values(result.metafile.outputs)[0].inputs);
            expect(retained(inputs), `retained ${format} modules`).to.deep.equal([]);

            // and the feature does bring them
            const withFeature = await bundle(`
                import { AppBase, AppOptions, ${feature} } from "playcanvas";
                globalThis.__imports = { AppBase, AppOptions, ${feature} };
            `);
            const featureInputs = Object.keys(Object.values(withFeature.metafile.outputs)[0].inputs);
            for (const module of modules) {
                expect(featureInputs.some(path => path.endsWith(module)), module).to.equal(true);
            }
        });
    });

    // the glTF parser and the glTF handler are brought by the glTF assets feature, so an
    // application that loads no glTF files does not retain them
    it('AppBase does not retain the glTF parser, which the glTF assets feature brings', async function () {
        const modules = ['/handlers/gltf.js', '/parsers/glb-parser.js', '/parsers/gltf-resource.js', '/features/feature-gltf-assets.js'];
        const retained = inputs => inputs.filter(path => modules.some(module => path.endsWith(module)));

        const result = await bundle(`
            import { AppBase, AppOptions } from "playcanvas";
            globalThis.__imports = { AppBase, AppOptions };
        `);
        const inputs = Object.keys(Object.values(result.metafile.outputs)[0].inputs);
        expect(retained(inputs), 'retained glTF modules').to.deep.equal([]);

        // and the feature does bring them, without the texture handler, which glTF files with
        // textures load with featureTextureAssets
        const withFeature = await bundle(`
            import { AppBase, AppOptions, featureGltfAssets } from "playcanvas";
            globalThis.__imports = { AppBase, AppOptions, featureGltfAssets };
        `);
        const featureInputs = Object.keys(Object.values(withFeature.metafile.outputs)[0].inputs);
        for (const module of modules) {
            expect(featureInputs.some(path => path.endsWith(module)), module).to.equal(true);
        }
        expect(featureInputs.some(path => path.endsWith('/handlers/texture.js')), 'texture handler').to.equal(false);
    });

    // the decoding of Draco and meshopt compressed glTF data is brought by their glTF features, so
    // the basic glTF feature alone does not retain it, and each brings only its own decoding
    [
        {
            name: 'Draco',
            feature: 'featureGltfDraco',
            modules: ['/glb/extensions/khr-draco-mesh-compression.js', '/parsers/draco-decoder.js', '/parsers/draco-worker.js']
        },
        {
            name: 'meshopt',
            feature: 'featureGltfMeshopt',
            modules: ['/glb/extensions/meshopt-compression.js', '/parsers/meshopt-decoder.js']
        }
    ].forEach(({ name, feature, modules }) => {
        it(`featureGltfBasic does not retain the ${name} decoding, which ${feature} brings`, async function () {
            const retained = inputs => inputs.filter(path => modules.some(module => path.endsWith(module)));

            const result = await bundle(`
                import { AppBase, AppOptions, featureGltfBasic } from "playcanvas";
                globalThis.__imports = { AppBase, AppOptions, featureGltfBasic };
            `);
            const inputs = Object.keys(Object.values(result.metafile.outputs)[0].inputs);
            expect(inputs.some(path => path.endsWith('/parsers/glb-parser.js')), 'glTF parser').to.equal(true);
            expect(retained(inputs), `retained ${name} modules`).to.deep.equal([]);

            // and the feature does bring them, with the glTF parser
            const withFeature = await bundle(`
                import { AppBase, AppOptions, ${feature} } from "playcanvas";
                globalThis.__imports = { AppBase, AppOptions, ${feature} };
            `);
            const featureInputs = Object.keys(Object.values(withFeature.metafile.outputs)[0].inputs);
            for (const module of [...modules, '/parsers/glb-parser.js']) {
                expect(featureInputs.some(path => path.endsWith(module)), module).to.equal(true);
            }
        });
    });

    // localization is brought by the i18n feature, so text elements and localized assets alone do
    // not retain it
    it('text elements do not retain localization, which the i18n feature brings', async function () {
        const result = await bundle(`
            import { ElementComponentSystem, LocalizedAsset } from "playcanvas";
            globalThis.__imports = { ElementComponentSystem, LocalizedAsset };
        `);
        const output = Object.values(result.metafile.outputs)[0];
        const inputs = Object.keys(output.inputs);
        const retained = inputs.filter(path => path.endsWith('/i18n/i18n.js') ||
            path.endsWith('/i18n/i18n-parser.js') ||
            path.endsWith('/features/feature-i18n.js'));
        expect(retained, 'retained localization modules').to.deep.equal([]);
    });

    it('AppBase does not retain localization, which the i18n feature brings', async function () {
        const retainedI18n = inputs => inputs.filter(path => path.endsWith('/i18n/i18n.js') ||
            path.endsWith('/i18n/i18n-parser.js') ||
            path.endsWith('/features/feature-i18n.js'));

        const result = await bundle(`
            import { AppBase, AppOptions } from "playcanvas";
            globalThis.__imports = { AppBase, AppOptions };
        `);
        const inputs = Object.keys(Object.values(result.metafile.outputs)[0].inputs);
        expect(retainedI18n(inputs), 'retained localization modules').to.deep.equal([]);

        // and the i18n feature does bring it
        const withFeature = await bundle(`
            import { AppBase, AppOptions, featureI18n } from "playcanvas";
            globalThis.__imports = { AppBase, AppOptions, featureI18n };
        `);
        const featureInputs = Object.keys(Object.values(withFeature.metafile.outputs)[0].inputs);
        expect(featureInputs.some(path => path.endsWith('/i18n/i18n.js')), 'localization').to.equal(true);
    });

    // anim components, and the animations of glTF files, are brought by the anim feature, so the
    // application and glTF loading alone do not retain them
    it('AppBase with glTF loading does not retain animation, which the anim feature brings', async function () {
        const result = await bundle(`
            import { AppBase, AppOptions, featureGltfAssets } from "playcanvas";
            globalThis.__imports = { AppBase, AppOptions, featureGltfAssets };
        `);
        const output = Object.values(result.metafile.outputs)[0];
        const inputs = Object.keys(output.inputs);
        const retained = inputs.filter(path => path.includes('/components/anim/') ||
            path.includes('/framework/anim/') ||
            path.endsWith('/parsers/glb/animations.js') ||
            path.endsWith('/parsers/glb-animation.js') ||
            path.endsWith('/handlers/animation.js') ||
            path.endsWith('/handlers/anim-clip.js') ||
            path.endsWith('/handlers/anim-state-graph.js') ||
            path.endsWith('/features/feature-anim.js'));
        expect(retained, 'retained animation modules').to.deep.equal([]);

        // and the anim feature does bring them
        const withFeature = await bundle(`
            import { AppBase, AppOptions, featureGltfAssets, featureAnim } from "playcanvas";
            globalThis.__imports = { AppBase, AppOptions, featureGltfAssets, featureAnim };
        `);
        const featureInputs = Object.keys(Object.values(withFeature.metafile.outputs)[0].inputs);
        expect(featureInputs.some(path => path.endsWith('/parsers/glb/animations.js')), 'glTF animations').to.equal(true);
        expect(featureInputs.some(path => path.endsWith('/components/anim/system.js')), 'anim component system').to.equal(true);
    });

    // lights are brought by the lights feature, so the application alone does not retain the light
    // component or the shader chunks of lights, and the feature brings them in both languages
    it('AppBase does not retain lights, which the lights feature brings', async function () {
        const retainedLights = inputs => inputs.filter(path => path.includes('/components/light/') ||
            path.includes('/light-chunks-') ||
            /\/lit\/frag\/(?:lightDiffuseLambert|lightSpecular\w*|falloff\w*|spot|lightDirPoint|clusteredLight|clusteredLightUtils|clusteredLightCookies)\.js$/.test(path) ||
            /\/lit\/frag\/lighting\/(?:lightDeclaration|lightEvaluation|lightFunctionLight|lightFunctionShadow)\.js$/.test(path) ||
            path.includes('/features/feature-lights'));

        const result = await bundle(`
            import { AppBase, AppOptions } from "playcanvas";
            globalThis.__imports = { AppBase, AppOptions };
        `);
        const inputs = Object.keys(Object.values(result.metafile.outputs)[0].inputs);
        expect(retainedLights(inputs), 'retained light modules').to.deep.equal([]);

        // and the lights feature does bring them, in both languages
        const withFeature = await bundle(`
            import { AppBase, AppOptions, featureLightsBasic } from "playcanvas";
            globalThis.__imports = { AppBase, AppOptions, featureLightsBasic };
        `);
        const featureInputs = Object.keys(Object.values(withFeature.metafile.outputs)[0].inputs);
        expect(featureInputs.some(path => path.endsWith('/components/light/system.js')), 'light component system').to.equal(true);
        expect(featureInputs.some(path => path.endsWith('/light-chunks-glsl.js')), 'GLSL light chunks').to.equal(true);
        expect(featureInputs.some(path => path.endsWith('/light-chunks-wgsl.js')), 'WGSL light chunks').to.equal(true);
    });

    // clustered lighting is brought by its own feature, so the basic lights do not retain the light
    // clusters, the atlas of clustered lights, their update pass or their shader chunks
    it('featureLightsBasic does not retain clustered lighting, which featureClusteredLights brings', async function () {
        const retainedClustered = inputs => inputs.filter(path => path.endsWith('/renderer/world-clusters-allocator.js') ||
            path.endsWith('/lighting/world-clusters.js') ||
            path.endsWith('/lighting/light-texture-atlas.js') ||
            path.endsWith('/renderer/frame-pass-update-clustered.js') ||
            path.endsWith('/renderer/render-pass-cookie-renderer.js') ||
            path.includes('/clustered-light-chunks-') ||
            path.endsWith('/features/feature-clustered-lights.js'));

        const result = await bundle(`
            import { AppBase, AppOptions, featureLightsBasic } from "playcanvas";
            globalThis.__imports = { AppBase, AppOptions, featureLightsBasic };
        `);
        const inputs = Object.keys(Object.values(result.metafile.outputs)[0].inputs);
        expect(retainedClustered(inputs), 'retained clustered lighting modules').to.deep.equal([]);

        // and the clustered lights feature does bring them
        const withFeature = await bundle(`
            import { AppBase, AppOptions, featureClusteredLights } from "playcanvas";
            globalThis.__imports = { AppBase, AppOptions, featureClusteredLights };
        `);
        const featureInputs = Object.keys(Object.values(withFeature.metafile.outputs)[0].inputs);
        expect(featureInputs.some(path => path.endsWith('/renderer/world-clusters-allocator.js')), 'light clusters').to.equal(true);
        expect(featureInputs.some(path => path.endsWith('/clustered-light-chunks-glsl.js')), 'GLSL clustered chunks').to.equal(true);
    });

    // the lightmapper is brought by its feature, so the application does not retain it, or the
    // shader chunks of baking
    it('AppBase does not retain the lightmapper, which featureLightmapper brings', async function () {
        const retainedLightmapper = inputs => inputs.filter(path => path.includes('/framework/lightmapper/') ||
            path.includes('/chunks/lightmapper/') ||
            path.includes('/lightmapper-chunks-') ||
            path.endsWith('/features/feature-lightmapper.js'));

        const result = await bundle(`
            import { AppBase, AppOptions, featureLights } from "playcanvas";
            globalThis.__imports = { AppBase, AppOptions, featureLights };
        `);
        expect(retainedLightmapper(Object.keys(Object.values(result.metafile.outputs)[0].inputs)), 'retained lightmapper modules').to.deep.equal([]);

        const withFeature = await bundle(`
            import { AppBase, AppOptions, featureLightmapper } from "playcanvas";
            globalThis.__imports = { AppBase, AppOptions, featureLightmapper };
        `);
        const featureInputs = Object.keys(Object.values(withFeature.metafile.outputs)[0].inputs);
        expect(featureInputs.some(path => path.endsWith('/framework/lightmapper/lightmapper.js')), 'lightmapper').to.equal(true);
        expect(featureInputs.some(path => path.endsWith('/lightmapper-chunks-wgsl.js')), 'WGSL lightmapper chunks').to.equal(true);
    });

    // the batch manager is brought by its feature, so the application does not retain it
    it('AppBase does not retain the batch manager, which featureBatching brings', async function () {
        const retainedBatching = inputs => inputs.filter(path => path.endsWith('/batching/batch-manager.js') ||
            path.endsWith('/features/feature-batching.js'));

        const result = await bundle(`
            import { AppBase, AppOptions, featureLights } from "playcanvas";
            globalThis.__imports = { AppBase, AppOptions, featureLights };
        `);
        expect(retainedBatching(Object.keys(Object.values(result.metafile.outputs)[0].inputs)), 'retained batching modules').to.deep.equal([]);

        const withFeature = await bundle(`
            import { AppBase, AppOptions, featureBatching } from "playcanvas";
            globalThis.__imports = { AppBase, AppOptions, featureBatching };
        `);
        const featureInputs = Object.keys(Object.values(withFeature.metafile.outputs)[0].inputs);
        expect(featureInputs.some(path => path.endsWith('/batching/batch-manager.js')), 'batch manager').to.equal(true);
    });

    // particle systems are brought by the particles feature, so the application alone does not
    // retain them, and the feature of both devices brings the shader chunks of both languages
    // XR is brought by its feature: the application does not retain the XR manager, and a device
    // does not retain its XR presentation, which the XR feature of the device brings
    it('AppBase and the devices do not retain XR, which featureXr brings', async function () {
        const xrModules = async (file, features, conditions = []) => {
            const entry = fileURLToPath(new URL(`../../build/playcanvas/src/${file}`, import.meta.url));
            const result = await bundle(`
                import { AppBase, AppOptions, createGraphicsDevice, ${features.join(', ')} } from ${JSON.stringify(entry)};
                createGraphicsDevice(document.createElement('canvas')).then((device) => {
                    const options = new AppOptions();
                    options.graphicsDevice = device;
                    options.features = [${features.join(', ')}];
                    new AppBase(document.createElement('canvas')).init(options);
                });
            `, 'esm', conditions);
            const inputs = Object.keys(Object.values(result.metafile.outputs)[0].inputs);
            const has = name => inputs.some(path => path.includes(name));
            return {
                manager: has('/framework/xr/'),
                webgl: has('/webgl-xr-bridge.js') || has('/webgl-xr-msaa-copy.js'),
                webgpu: has('/webgpu-xr-bridge.js')
            };
        };

        expect(await xrModules('index.js', ['featureLights'])).to.deep.equal({ manager: false, webgl: false, webgpu: false });
        // the XR presentation of each device follows the platform package condition
        expect(await xrModules('index.js', ['featureXr'], ['playcanvas-webgl'])).to.deep.equal({ manager: true, webgl: true, webgpu: false });
        expect(await xrModules('index.js', ['featureXr'], ['playcanvas-webgpu'])).to.deep.equal({ manager: true, webgl: false, webgpu: true });
    });

    // the GPU profiler is brought by its feature: neither device retains it, and the profiler of
    // each device follows the platform package condition through '#device/gpu-profiler'
    it('AppBase and the devices do not retain the GPU profiler, which featureGpuProfiler brings', async function () {
        const profilerModules = async (features, conditions = []) => {
            const result = await bundle(`
                import { AppBase, AppOptions, createGraphicsDevice, ${features.join(', ')} } from "playcanvas";
                createGraphicsDevice(document.createElement('canvas')).then((device) => {
                    const options = new AppOptions();
                    options.graphicsDevice = device;
                    options.features = [${features.join(', ')}];
                    new AppBase(document.createElement('canvas')).init(options);
                });
            `, 'esm', conditions);
            const inputs = Object.keys(Object.values(result.metafile.outputs)[0].inputs);
            const has = name => inputs.some(path => path.endsWith(name));
            return {
                base: has('/platform/graphics/gpu-profiler.js'),
                webgl: has('/webgl-gpu-profiler.js'),
                webgpu: has('/webgpu-gpu-profiler.js') || has('/webgpu-query-set.js')
            };
        };

        const none = await Promise.all([[], ['playcanvas-webgl'], ['playcanvas-webgpu']].map(conditions => profilerModules(['featureLights'], conditions)));
        for (const modules of none) {
            expect(modules).to.deep.equal({ base: false, webgl: false, webgpu: false });
        }
        expect(await profilerModules(['featureGpuProfiler'])).to.deep.equal({ base: true, webgl: true, webgpu: true });
        expect(await profilerModules(['featureGpuProfiler'], ['playcanvas-webgl'])).to.deep.equal({ base: true, webgl: true, webgpu: false });
        expect(await profilerModules(['featureGpuProfiler'], ['playcanvas-webgpu'])).to.deep.equal({ base: true, webgl: false, webgpu: true });
    });

    // the UI components are brought by their feature, so the application does not retain them
    it('AppBase does not retain the UI components, which featureUi brings', async function () {
        const retainedUi = inputs => inputs.filter(path => /\/components\/(?:element|screen|button|layout-group|layout-child|scroll-view|scrollbar)\//.test(path));

        const result = await bundle(`
            import { AppBase, AppOptions, featureLights } from "playcanvas";
            globalThis.__imports = { AppBase, AppOptions, featureLights };
        `);
        expect(retainedUi(Object.keys(Object.values(result.metafile.outputs)[0].inputs)), 'retained UI modules').to.deep.equal([]);

        const withFeature = await bundle(`
            import { AppBase, AppOptions, featureUi } from "playcanvas";
            globalThis.__imports = { AppBase, AppOptions, featureUi };
        `);
        const featureInputs = Object.keys(Object.values(withFeature.metafile.outputs)[0].inputs);
        expect(featureInputs.some(path => path.endsWith('/components/element/system.js')), 'element component').to.equal(true);
        expect(featureInputs.some(path => path.endsWith('/components/scroll-view/system.js')), 'scroll view component').to.equal(true);
    });

    // the physics components are brought by the physics features, and only featurePhysicsAmmo
    // brings the Ammo backend, so an application with another backend does not retain it
    it('AppBase does not retain physics, and featurePhysics does not retain the Ammo backend', async function () {
        const physicsModules = async (name) => {
            const result = await bundle(`
                import { AppBase, AppOptions, ${name} } from "playcanvas";
                globalThis.__imports = { AppBase, AppOptions, ${name} };
            `);
            const inputs = Object.keys(Object.values(result.metafile.outputs)[0].inputs);
            const has = path => inputs.some(input => input.includes(path));
            return {
                components: has('/components/rigid-body/') || has('/components/collision/') || has('/components/joint/'),
                ammo: has('/physics/ammo/ammo-physics-world.js')
            };
        };

        expect(await physicsModules('featureLights')).to.deep.equal({ components: false, ammo: false });
        expect(await physicsModules('featurePhysics')).to.deep.equal({ components: true, ammo: false });
        expect(await physicsModules('featurePhysicsAmmo')).to.deep.equal({ components: true, ammo: true });
    });

    // sound is brought by its feature: the sound manager, the audio handler and the sound components
    it('AppBase does not retain sound, which featureSound brings', async function () {
        const retainedSound = inputs => inputs.filter(path => path.includes('/platform/sound/') ||
            path.includes('/components/sound/') || path.includes('/components/audio-listener/') ||
            path.endsWith('/handlers/audio.js'));

        const result = await bundle(`
            import { AppBase, AppOptions, featureLights } from "playcanvas";
            globalThis.__imports = { AppBase, AppOptions, featureLights };
        `);
        expect(retainedSound(Object.keys(Object.values(result.metafile.outputs)[0].inputs)), 'retained sound modules').to.deep.equal([]);

        const withFeature = await bundle(`
            import { AppBase, AppOptions, featureSound } from "playcanvas";
            globalThis.__imports = { AppBase, AppOptions, featureSound };
        `);
        const featureInputs = Object.keys(Object.values(withFeature.metafile.outputs)[0].inputs);
        expect(featureInputs.some(path => path.endsWith('/platform/sound/manager.js')), 'sound manager').to.equal(true);
        expect(featureInputs.some(path => path.endsWith('/components/sound/system.js')), 'sound component').to.equal(true);
    });

    // scripts are brought by their feature: the script registry, the script handler and the script
    // component, so an application without scripts retains none of them
    it('AppBase does not retain scripts, which featureScripts brings', async function () {
        const retainedScripts = inputs => inputs.filter(path => path.includes('/framework/script/') ||
            path.includes('/components/script/') || path.endsWith('/handlers/script.js'));

        const result = await bundle(`
            import { AppBase, AppOptions, featureLights } from "playcanvas";
            globalThis.__imports = { AppBase, AppOptions, featureLights };
        `);
        expect(retainedScripts(Object.keys(Object.values(result.metafile.outputs)[0].inputs)), 'retained script modules').to.deep.equal([]);

        const withFeature = await bundle(`
            import { AppBase, AppOptions, featureScripts } from "playcanvas";
            globalThis.__imports = { AppBase, AppOptions, featureScripts };
        `);
        const featureInputs = Object.keys(Object.values(withFeature.metafile.outputs)[0].inputs);
        expect(featureInputs.some(path => path.endsWith('/script/script-registry.js')), 'script registry').to.equal(true);
        expect(featureInputs.some(path => path.endsWith('/components/script/system.js')), 'script component').to.equal(true);
    });

    // the legacy model component is brought by its feature, with the handler of model assets
    it('AppBase does not retain the model component, which featureModel brings', async function () {
        const retainedModel = inputs => inputs.filter(path => path.includes('/components/model/') ||
            path.endsWith('/handlers/model.js'));

        const result = await bundle(`
            import { AppBase, AppOptions, featureLights } from "playcanvas";
            globalThis.__imports = { AppBase, AppOptions, featureLights };
        `);
        expect(retainedModel(Object.keys(Object.values(result.metafile.outputs)[0].inputs)), 'retained model modules').to.deep.equal([]);

        const withFeature = await bundle(`
            import { AppBase, AppOptions, featureModel } from "playcanvas";
            globalThis.__imports = { AppBase, AppOptions, featureModel };
        `);
        const featureInputs = Object.keys(Object.values(withFeature.metafile.outputs)[0].inputs);
        expect(featureInputs.some(path => path.endsWith('/components/model/system.js')), 'model component').to.equal(true);
        expect(featureInputs.some(path => path.endsWith('/handlers/model.js')), 'model handler').to.equal(true);
    });

    // the model of a glTF resource is created by the handler of model assets, so loading glTF
    // without featureModel does not retain the model, which only the legacy model component uses
    it('glTF loading does not retain the model, which featureModel brings', async function () {
        const result = await bundle(`
            import { AppBase, AppOptions, featureGltfAssets } from "playcanvas";
            globalThis.__imports = { AppBase, AppOptions, featureGltfAssets };
        `);
        const inputs = Object.keys(Object.values(result.metafile.outputs)[0].inputs);
        expect(inputs.some(path => path.endsWith('/parsers/gltf-resource.js')), 'glTF resource').to.equal(true);
        expect(inputs.filter(path => path.endsWith('/scene/model.js') || path.endsWith('/parsers/glb-model-factory.js')), 'retained model modules').to.deep.equal([]);
    });

    // texture atlas and sprite assets, and the sprite component, are brought by two independent
    // features, so an application with UI that loads texture atlases does not retain the component
    it('AppBase does not retain sprites, and the two sprite features do not retain each other', async function () {
        const spriteModules = async (name) => {
            const result = await bundle(`
                import { AppBase, AppOptions, ${name} } from "playcanvas";
                globalThis.__imports = { AppBase, AppOptions, ${name} };
            `);
            const inputs = Object.keys(Object.values(result.metafile.outputs)[0].inputs);
            const has = path => inputs.some(input => input.endsWith(path));
            return {
                atlasAssets: has('/handlers/texture-atlas.js') || has('/handlers/sprite.js'),
                component: has('/components/sprite/system.js')
            };
        };

        expect(await spriteModules('featureLights')).to.deep.equal({ atlasAssets: false, component: false });
        expect(await spriteModules('featureTextureAtlasAssets')).to.deep.equal({ atlasAssets: true, component: false });
        expect(await spriteModules('featureSprites')).to.deep.equal({ atlasAssets: false, component: true });
    });

    // the render component is brought by its feature, so applications that only draw user
    // interfaces, sprites or gaussian splats do not retain it
    it('AppBase does not retain the render component, which featureRender brings', async function () {
        const retainedRender = inputs => inputs.filter(path => path.includes('/components/render/') ||
            path.endsWith('/handlers/render.js'));

        const result = await bundle(`
            import { AppBase, AppOptions, featureUi } from "playcanvas";
            globalThis.__imports = { AppBase, AppOptions, featureUi };
        `);
        expect(retainedRender(Object.keys(Object.values(result.metafile.outputs)[0].inputs)), 'retained render modules').to.deep.equal([]);

        const withFeature = await bundle(`
            import { AppBase, AppOptions, featureRender } from "playcanvas";
            globalThis.__imports = { AppBase, AppOptions, featureRender };
        `);
        const featureInputs = Object.keys(Object.values(withFeature.metafile.outputs)[0].inputs);
        expect(featureInputs.some(path => path.endsWith('/components/render/system.js')), 'render component').to.equal(true);
        expect(featureInputs.some(path => path.endsWith('/handlers/render.js')), 'render handler').to.equal(true);
    });

    // the zone component is brought by its feature
    it('AppBase does not retain the zone component, which featureZone brings', async function () {
        const retainedZone = inputs => inputs.filter(path => path.includes('/components/zone/'));

        const result = await bundle(`
            import { AppBase, AppOptions, featureRender } from "playcanvas";
            globalThis.__imports = { AppBase, AppOptions, featureRender };
        `);
        expect(retainedZone(Object.keys(Object.values(result.metafile.outputs)[0].inputs)), 'retained zone modules').to.deep.equal([]);

        const withFeature = await bundle(`
            import { AppBase, AppOptions, featureZone } from "playcanvas";
            globalThis.__imports = { AppBase, AppOptions, featureZone };
        `);
        const featureInputs = Object.keys(Object.values(withFeature.metafile.outputs)[0].inputs);
        expect(featureInputs.some(path => path.endsWith('/components/zone/system.js')), 'zone component').to.equal(true);
    });

    // the assets of a project in the formats the Editor stores are brought by their feature, so an
    // application that creates its content in code does not retain their handlers
    it('AppBase does not retain the project asset handlers, which featureProjectAssets brings', async function () {
        const retained = inputs => inputs.filter(path => /\/handlers\/(?:scene|hierarchy|template|material|folder)\.js$/.test(path));

        const result = await bundle(`
            import { AppBase, AppOptions, featureRender } from "playcanvas";
            globalThis.__imports = { AppBase, AppOptions, featureRender };
        `);
        expect(retained(Object.keys(Object.values(result.metafile.outputs)[0].inputs)), 'retained project asset handlers').to.deep.equal([]);

        const withFeature = await bundle(`
            import { AppBase, AppOptions, featureProjectAssets } from "playcanvas";
            globalThis.__imports = { AppBase, AppOptions, featureProjectAssets };
        `);
        const featureInputs = Object.keys(Object.values(withFeature.metafile.outputs)[0].inputs);
        expect(retained(featureInputs), 'project asset handlers').to.have.lengthOf(5);
    });

    // cubemap assets are brought by their feature
    it('AppBase does not retain the cubemap handler, which featureCubemapAssets brings', async function () {
        const retained = inputs => inputs.filter(path => path.endsWith('/handlers/cubemap.js'));

        const result = await bundle(`
            import { AppBase, AppOptions, featureTextureAssets } from "playcanvas";
            globalThis.__imports = { AppBase, AppOptions, featureTextureAssets };
        `);
        expect(retained(Object.keys(Object.values(result.metafile.outputs)[0].inputs)), 'retained cubemap handler').to.deep.equal([]);

        const withFeature = await bundle(`
            import { AppBase, AppOptions, featureCubemapAssets } from "playcanvas";
            globalThis.__imports = { AppBase, AppOptions, featureCubemapAssets };
        `);
        expect(retained(Object.keys(Object.values(withFeature.metafile.outputs)[0].inputs)), 'cubemap handler').to.have.lengthOf(1);
    });

    it('AppBase does not retain particle systems, which the particles feature brings', async function () {
        const retainedParticles = inputs => inputs.filter(path => path.includes('/components/particle-system/') ||
            path.includes('/scene/particle-system/') ||
            path.includes('/particle-chunks-') ||
            path.includes('/chunks/particle/') ||
            path.endsWith('/features/feature-particles.js'));

        const result = await bundle(`
            import { AppBase, AppOptions } from "playcanvas";
            globalThis.__imports = { AppBase, AppOptions };
        `);
        const inputs = Object.keys(Object.values(result.metafile.outputs)[0].inputs);
        expect(retainedParticles(inputs), 'retained particle modules').to.deep.equal([]);

        // and the particles feature does bring them, in both languages
        const withFeature = await bundle(`
            import { AppBase, AppOptions, featureParticles } from "playcanvas";
            globalThis.__imports = { AppBase, AppOptions, featureParticles };
        `);
        const featureInputs = Object.keys(Object.values(withFeature.metafile.outputs)[0].inputs);
        expect(featureInputs.some(path => path.endsWith('/components/particle-system/system.js')), 'particle system component system').to.equal(true);
        expect(featureInputs.some(path => path.endsWith('/particle-chunks-glsl.js')), 'GLSL particle chunks').to.equal(true);
        expect(featureInputs.some(path => path.endsWith('/particle-chunks-wgsl.js')), 'WGSL particle chunks').to.equal(true);
    });

    // featureParticles is one feature for both devices: the package condition of the shader language
    // picks the particle chunks it brings, through '#chunks/particle'
    [
        { condition: 'playcanvas-webgl', glsl: true, wgsl: false },
        { condition: 'playcanvas-webgpu', glsl: false, wgsl: true }
    ].forEach(({ condition, glsl, wgsl }) => {
        it(`the ${condition} condition gives featureParticles the particle chunks of its language only`, async function () {
            const result = await bundle(`
                import { featureParticles } from "playcanvas";
                globalThis.__imports = { featureParticles };
            `, 'esm', [condition]);
            const output = Object.values(result.metafile.outputs)[0].inputs;
            const kept = Object.keys(output).filter(path => output[path].bytesInOutput > 0);
            expect(kept.some(path => path.includes('/glsl/chunks/particle/')), 'GLSL particle chunks').to.equal(glsl);
            expect(kept.some(path => path.includes('/wgsl/chunks/particle/')), 'WGSL particle chunks').to.equal(wgsl);
        });
    });

    it('AppBase with glTF loading does not retain the gsplat implementation', async function () {
        const result = await bundle(`
            import { AppBase, featureGltfAssets } from "playcanvas";
            globalThis.__appBaseImports = { AppBase, featureGltfAssets };
        `);

        const output = Object.values(result.metafile.outputs)[0];
        const inputs = Object.keys(output.inputs);
        const retained = inputs.filter(path => path.includes('/scene/gsplat/') ||
            path.includes('/scene/gsplat-unified/') ||
            path.includes('/chunks/gsplat/') ||
            path.includes('/gsplat-chunks-') ||
            path.endsWith('/khr-gaussian-splatting.js') ||
            path.endsWith('/handlers/gsplat.js') ||
            path.endsWith('/features/feature-gsplat.js'));

        expect(retained, 'retained gsplat implementation modules').to.deep.equal([]);

        // and the gsplat feature does bring them, with the gsplat handler
        const withFeature = await bundle(`
            import { AppBase, featureGltfAssets, featureGsplat } from "playcanvas";
            globalThis.__appBaseImports = { AppBase, featureGltfAssets, featureGsplat };
        `);
        const featureInputs = Object.keys(Object.values(withFeature.metafile.outputs)[0].inputs);
        expect(featureInputs.some(path => path.endsWith('/components/gsplat/system.js')), 'gsplat component system').to.equal(true);
        expect(featureInputs.some(path => path.endsWith('/handlers/gsplat.js')), 'gsplat handler').to.equal(true);
        expect(featureInputs.some(path => path.endsWith('/khr-gaussian-splatting.js')), 'glTF splats').to.equal(true);
    });

    // GPU-side sorting of Gaussian splats runs on WebGPU only, so the gsplat feature does not bring
    // it under the WebGL condition, through '#features/gsplat', and does under the WebGPU one and
    // without a condition
    it('the gsplat feature does not retain GPU-side sorting under the WebGL condition', async function () {
        const featureModule = fileURLToPath(new URL('../../build/playcanvas/src/framework/features/feature-gsplat.js', import.meta.url));
        const gpuSortModules = [
            'gsplat-gpu-sort.js', 'gsplat-hybrid-renderer.js', 'gsplat-hybrid-renderer-scratch.js',
            'gsplat-shadow-renderer.js', 'gsplat-projector.js', 'gsplat-interval-compaction.js',
            'compute-radix-sort.js', 'compute-radix-sort-onesweep.js', 'compute-radix-sort-multipass.js',
            'prefix-sum-kernel.js'
        ];
        const retainedGpuSort = async (conditions) => {
            const result = await bundle(`
                import { featureGsplat } from ${JSON.stringify(featureModule)};
                globalThis.__feature = featureGsplat;
            `, 'esm', conditions);
            const inputs = Object.keys(Object.values(result.metafile.outputs)[0].inputs);
            return gpuSortModules.filter(module => inputs.some(path => path.endsWith(`/${module}`)));
        };

        expect(await retainedGpuSort(['playcanvas-webgl']), 'GPU sort modules under playcanvas-webgl').to.deep.equal([]);
        expect(await retainedGpuSort(['playcanvas-webgpu']), 'GPU sort modules under playcanvas-webgpu').to.deep.equal(gpuSortModules);
        expect(await retainedGpuSort([]), 'GPU sort modules without a condition').to.deep.equal(gpuSortModules);
    });

    it('GltfHandler does not retain the gsplat resource implementation', async function () {
        const result = await bundle(`
            import { GltfHandler } from "playcanvas";
            globalThis.__gltfHandler = GltfHandler;
        `);

        const output = Object.values(result.metafile.outputs)[0];
        const inputs = Object.keys(output.inputs);
        const retained = inputs.filter((path) => {
            return path.includes('/scene/gsplat/') ||
                path.includes('/scene/gsplat-unified/') ||
                path.includes('/chunks/gsplat/') ||
                path.endsWith('/khr-gaussian-splatting.js');
        });

        expect(retained, 'retained gsplat resource modules').to.deep.equal([]);
    });

    // the shaders of the effects and render passes are imported through '#glsl/*' and '#wgsl/*',
    // so the platform condition of one device leaves the shaders of the other language out of
    // CameraFrame and its effects
    it('the platform condition of one device leaves the shaders of the other language out of CameraFrame and its effects', async function () {
        const effects = [
            'AutoExposureEffect', 'BloomEffect', 'CasEffect', 'ColorEnhanceEffect', 'ColorLutEffect', 'DofEffect',
            'DynamicSkyEffect', 'FringingEffect', 'GradingEffect', 'LensFlareEffect', 'SmaaEffect', 'SsaoEffect',
            'TaaEffect', 'VignetteEffect', 'VolumetricFogEffect'
        ];
        const extrasShaders = async (conditions) => {
            const result = await bundle(`
                import { CameraFrame, ${effects.join(', ')} } from "playcanvas";
                globalThis.__extras = [CameraFrame, ${effects.join(', ')}];
            `, 'esm', conditions);
            const output = Object.values(result.metafile.outputs)[0].inputs;
            const kept = Object.keys(output).filter(path => output[path].bytesInOutput > 0);
            return {
                glsl: kept.filter(path => (path.includes('/extras/') && path.includes('/glsl/')) || path.endsWith('/compose-chunks-glsl.js')).length,
                wgsl: kept.filter(path => (path.includes('/extras/') && path.includes('/wgsl/')) || path.endsWith('/compose-chunks-wgsl.js')).length
            };
        };
        const webgl = await extrasShaders(['playcanvas-webgl']);
        expect(webgl.glsl, 'GLSL shaders under playcanvas-webgl').to.be.greaterThan(0);
        expect(webgl.wgsl, 'retained WGSL shaders under playcanvas-webgl').to.equal(0);

        const webgpu = await extrasShaders(['playcanvas-webgpu']);
        expect(webgpu.wgsl, 'WGSL shaders under playcanvas-webgpu').to.be.greaterThan(0);
        expect(webgpu.glsl, 'retained GLSL shaders under playcanvas-webgpu').to.equal(0);

        const both = await extrasShaders([]);
        expect(both, 'the shaders of both languages without a condition').to.deep.equal({ glsl: webgl.glsl, wgsl: webgpu.wgsl });
    });

    // the scene depth reader imports its shader through '#glsl/*' and '#wgsl/*'
    it('the platform condition of one device leaves the shader of the other language out of SceneDepthReader', async function () {
        const depthReadShaders = async (conditions) => {
            const result = await bundle(`
                import { SceneDepthReader } from "playcanvas";
                globalThis.__reader = SceneDepthReader;
            `, 'esm', conditions);
            const output = Object.values(result.metafile.outputs)[0].inputs;
            const kept = Object.keys(output).filter(path => output[path].bytesInOutput > 0);
            return {
                glsl: kept.some(path => path.endsWith('/glsl/chunks/render-pass/frag/scene-depth-read.js')),
                wgsl: kept.some(path => path.endsWith('/wgsl/chunks/render-pass/frag/scene-depth-read.js'))
            };
        };
        expect(await depthReadShaders(['playcanvas-webgl'])).to.deep.equal({ glsl: true, wgsl: false });
        expect(await depthReadShaders(['playcanvas-webgpu'])).to.deep.equal({ glsl: false, wgsl: true });
        expect(await depthReadShaders([])).to.deep.equal({ glsl: true, wgsl: true });
    });

    it('CameraFrame does not retain the SMAA effect, which is only bundled when imported', async function () {
        const smaaModules = async (contents) => {
            const result = await bundle(contents);
            const output = Object.values(result.metafile.outputs)[0];
            return Object.keys(output.inputs).filter(path => path.includes('/effects/smaa/'));
        };

        const withoutSmaa = await smaaModules(`
            import { CameraFrame } from "playcanvas";
            globalThis.__cameraFrame = CameraFrame;
        `);
        expect(withoutSmaa, 'retained SMAA modules').to.deep.equal([]);

        const withSmaa = await smaaModules(`
            import { CameraFrame, SmaaEffect } from "playcanvas";
            globalThis.__cameraFrame = [CameraFrame, SmaaEffect];
        `);
        expect(withSmaa.some(path => path.endsWith('/effects/smaa/smaa-effect.js')), 'bundled SMAA effect').to.equal(true);
    });

    it('CameraFrame does not retain the auto exposure effect, which is only bundled when imported', async function () {
        const autoExposureModules = async (contents) => {
            const result = await bundle(contents);
            const output = Object.values(result.metafile.outputs)[0];
            return Object.keys(output.inputs).filter(path => path.includes('/effects/auto-exposure/'));
        };

        const withoutAutoExposure = await autoExposureModules(`
            import { CameraFrame } from "playcanvas";
            globalThis.__cameraFrame = CameraFrame;
        `);
        expect(withoutAutoExposure, 'retained auto exposure modules').to.deep.equal([]);

        const withAutoExposure = await autoExposureModules(`
            import { CameraFrame, AutoExposureEffect } from "playcanvas";
            globalThis.__cameraFrame = [CameraFrame, AutoExposureEffect];
        `);
        expect(withAutoExposure.some(path => path.endsWith('/effects/auto-exposure/auto-exposure-effect.js')), 'bundled auto exposure effect').to.equal(true);
    });

    // createGraphicsDevice creates WebGPU and WebGL 2 devices only, so the null device is bundled
    // only when the application imports it
    it('createGraphicsDevice does not retain the null device, which is only bundled when imported', async function () {
        const nullDeviceModules = async (contents) => {
            const result = await bundle(contents);
            const output = Object.values(result.metafile.outputs)[0];
            return Object.keys(output.inputs).filter(path => path.includes('/platform/graphics/null/'));
        };

        const withoutNull = await nullDeviceModules(`
            import { createGraphicsDevice } from "playcanvas";
            globalThis.__createGraphicsDevice = createGraphicsDevice;
        `);
        expect(withoutNull, 'retained null device modules').to.deep.equal([]);

        const withNull = await nullDeviceModules(`
            import { createGraphicsDevice, NullGraphicsDevice } from "playcanvas";
            globalThis.__devices = [createGraphicsDevice, NullGraphicsDevice];
        `);
        expect(withNull.some(path => path.endsWith('/null/null-graphics-device.js')), 'bundled null device').to.equal(true);
    });

    it('createGraphicsDevice for the device of the platform condition does not retain the other device', async function () {
        const deviceModules = async (module, conditions = []) => {
            const createModule = fileURLToPath(new URL(`../../build/playcanvas/src/platform/graphics/${module}`, import.meta.url));
            const result = await bundle(`
                import { createGraphicsDevice } from ${JSON.stringify(createModule)};
                globalThis.__createGraphicsDevice = createGraphicsDevice;
            `, 'esm', conditions);
            const output = Object.values(result.metafile.outputs)[0];
            const inputs = Object.keys(output.inputs);
            return {
                webgl: inputs.filter(path => path.includes('/platform/graphics/webgl/')),
                webgpu: inputs.filter(path => path.includes('/platform/graphics/webgpu/'))
            };
        };

        const root = await deviceModules('graphics-device-create.js');
        expect(root.webgl, 'WebGL device modules of the root').to.not.be.empty;
        expect(root.webgpu, 'WebGPU device modules of the root').to.not.be.empty;

        // the root picks its device types by the platform condition, through '#device/config'
        const rootWebgl = await deviceModules('graphics-device-create.js', ['playcanvas-webgl']);
        expect(rootWebgl.webgl, 'WebGL device modules of the root under playcanvas-webgl').to.not.be.empty;
        expect(rootWebgl.webgpu, 'retained WebGPU device modules of the root under playcanvas-webgl').to.deep.equal([]);

        const rootWebgpu = await deviceModules('graphics-device-create.js', ['playcanvas-webgpu']);
        expect(rootWebgpu.webgpu, 'WebGPU device modules of the root under playcanvas-webgpu').to.not.be.empty;
        expect(rootWebgpu.webgl, 'retained WebGL device modules of the root under playcanvas-webgpu').to.deep.equal([]);
    });

    // an application built from the root entry point, with a platform condition: createGraphicsDevice
    // creates the device of the condition only, through '#device/config', and AppOptions bring the
    // core chunks of its language only, through '#chunks/shader'
    [
        { condition: 'playcanvas-webgl', webgl: true, webgpu: false },
        { condition: 'playcanvas-webgpu', webgl: false, webgpu: true }
    ].forEach(({ condition, webgl, webgpu }) => {
        it(`an application built from the root entry point with the ${condition} condition does not retain the other device`, async function () {
            const result = await bundle(`
                import { AppBase, AppOptions, createGraphicsDevice, featureParticles } from "playcanvas";
                createGraphicsDevice(document.createElement('canvas')).then((device) => {
                    const options = new AppOptions();
                    options.graphicsDevice = device;
                    options.features = [featureParticles];
                    new AppBase(document.createElement('canvas')).init(options);
                });
            `, 'esm', [condition]);
            const output = Object.values(result.metafile.outputs)[0].inputs;
            const kept = Object.keys(output).filter(path => output[path].bytesInOutput > 0);
            const has = name => kept.some(path => path.includes(name));
            expect({
                webglDevice: has('/platform/graphics/webgl/'),
                webgpuDevice: has('/platform/graphics/webgpu/'),
                coreGlsl: has('/glsl/collections/shader-chunks-glsl.js'),
                coreWgsl: has('/wgsl/collections/shader-chunks-wgsl.js'),
                glsl: has('/shader-lib/glsl/'),
                wgsl: has('/shader-lib/wgsl/')
            }).to.deep.equal({
                webglDevice: webgl, webgpuDevice: webgpu, coreGlsl: webgl, coreWgsl: webgpu, glsl: webgl, wgsl: webgpu
            });
        });
    });

    // the modules an application built from an ESM tree retains
    const appModules = async (tree = 'playcanvas', conditions = []) => {
        const entry = fileURLToPath(new URL(`../../build/${tree}/src/index.js`, import.meta.url));
        const result = await bundle(`
            import { AppBase, AppOptions, createGraphicsDevice, featureGsplat, featureLights, featureParticles } from ${JSON.stringify(entry)};
            createGraphicsDevice(document.createElement('canvas')).then((device) => {
                const options = new AppOptions();
                options.graphicsDevice = device;
                options.features = [featureParticles, featureGsplat, featureLights];
                new AppBase(document.createElement('canvas')).init(options);
            });
        `, 'esm', conditions);
        const output = Object.values(result.metafile.outputs)[0];
        const inputs = Object.keys(output.inputs);
        const has = name => inputs.some(path => path.includes(name));
        return {
            webglDevice: has('/platform/graphics/webgl/'),
            webgpuDevice: has('/platform/graphics/webgpu/'),
            coreGlsl: has('/shader-chunks-glsl.js'),
            coreWgsl: has('/shader-chunks-wgsl.js'),
            glsl: has('/shader-lib/glsl/'),
            wgsl: has('/shader-lib/wgsl/')
        };
    };

    // an application built with the platform condition of one device, which picks its device and
    // the shader chunks of its language, and without a condition, which brings both
    it('an application built with the condition of one device does not retain the other device', async function () {
        expect(await appModules('playcanvas', ['playcanvas-webgl'])).to.deep.equal({
            webglDevice: true, webgpuDevice: false, coreGlsl: true, coreWgsl: false, glsl: true, wgsl: false
        });
        expect(await appModules('playcanvas', ['playcanvas-webgpu'])).to.deep.equal({
            webglDevice: false, webgpuDevice: true, coreGlsl: false, coreWgsl: true, glsl: false, wgsl: true
        });
        expect(await appModules()).to.deep.equal({
            webglDevice: true, webgpuDevice: true, coreGlsl: true, coreWgsl: true, glsl: true, wgsl: true
        });
    });

    // the names of features are part of their definitions, in debug only blocks, rather than set by
    // a statement after them, which would keep every feature of a module in a debug bundle, with
    // the shader chunks of the other device
    it('an application built from the debug build with the condition of one device does not retain the other device', async function () {
        if (!fs.existsSync(fileURLToPath(new URL('../../build/playcanvas.dbg/src/index.js', import.meta.url)))) {
            this.skip();
        }
        const webgl = await appModules('playcanvas.dbg', ['playcanvas-webgl']);
        expect({ webgpuDevice: webgl.webgpuDevice, wgsl: webgl.wgsl }).to.deep.equal({ webgpuDevice: false, wgsl: false });
        const webgpu = await appModules('playcanvas.dbg', ['playcanvas-webgpu']);
        expect({ webglDevice: webgpu.webglDevice, glsl: webgpu.glsl }).to.deep.equal({ webglDevice: false, glsl: false });
    });

    // the null device never compiles shaders, so it brings no shader chunks, neither its own nor
    // those of the engine
    it('the null device does not retain shader chunks', async function () {
        const result = await bundle(`
            import { NullGraphicsDevice } from "playcanvas";
            globalThis.__device = new NullGraphicsDevice();
        `);
        const inputs = Object.keys(Object.values(result.metafile.outputs)[0].inputs);
        expect(inputs.filter(path => path.includes('/shader-chunks/') || path.includes('/shader-lib/glsl/') || path.includes('/shader-lib/wgsl/')), 'retained shader chunks').to.deep.equal([]);
    });

    it('deprecated shims survive tree-shaking and still apply', async function () {
        // representative shims of each kind: the alias loop (aoUvSet) and a deprecated method of a
        // class (AppBase#loadScene). The gloss API ships with featureLegacyMaterials, which is
        // installed here directly, as its install only patches globals. The stubs of removed APIs
        // only exist in debug builds, so the release build has none of them (diffuseTint,
        // fresnelModel).
        const result = await bundle(`
            import { AppBase, StandardMaterial, featureLegacyMaterials } from "playcanvas";
            featureLegacyMaterials.install();
            const m = new StandardMaterial();
            m.shininess = 50;
            m.sheenGlossiness = 0.25;
            m.aoUvSet = 1;
            globalThis.__shims = {
                roughness: m.roughness,
                sheenRoughness: m.sheenRoughness,
                diffuseTint: 'diffuseTint' in StandardMaterial.prototype,
                fresnelModel: 'fresnelModel' in StandardMaterial.prototype,
                aoMapUv: m.aoMapUv,
                loadScene: typeof AppBase.prototype.loadScene
            };
        `, 'cjs');

        setupDom();
        try {
            vm.runInThisContext(result.outputFiles[0].text, { filename: 'treeshake-shims.js' });
        } finally {
            teardownDom();
        }

        const shims = globalThis.__shims;
        delete globalThis.__shims;
        expect(shims.roughness, 'StandardMaterial#shininess').to.equal(0.5);
        expect(shims.sheenRoughness, 'StandardMaterial#sheenGlossiness').to.equal(0.75);
        expect(shims.diffuseTint, 'StandardMaterial#diffuseTint stub').to.equal(false);
        expect(shims.fresnelModel, 'StandardMaterial#fresnelModel stub').to.equal(false);
        expect(shims.aoMapUv, 'StandardMaterial#aoUvSet').to.equal(1);
        expect(shims.loadScene, 'AppBase#loadScene').to.equal('function');
    });

    it('the gloss and environment APIs of the material are dropped without featureLegacyMaterials', async function () {
        // featureAll does not bring the deprecated APIs either
        const result = await bundle(`
            import { StandardMaterial, LitMaterial, JsonStandardMaterialParser, MaterialHandler, featureAll } from "playcanvas";
            globalThis.__legacy = [new StandardMaterial(), new LitMaterial(), new JsonStandardMaterialParser(), MaterialHandler, featureAll];
        `);
        const inputs = Object.keys(Object.values(result.metafile.outputs)[0].inputs);
        expect(inputs.filter(path => /standard-material-legacy|legacy-gloss-migration|material-environment-legacy|material-cubemap-legacy|legacy-image-sky/.test(path)), 'retained APIs').to.deep.equal([]);
    });

    it('the sky API of engine V2 is dropped without featureLegacySky', async function () {
        const retained = result => Object.keys(Object.values(result.metafile.outputs)[0].inputs)
        .filter(path => /scene-legacy|env-lighting-legacy|sky-settings/.test(path));

        // featureAll does not bring it either
        const result = await bundle(`
            import { AppBase, ImageSky, featureAll } from "playcanvas";
            globalThis.__sky = [AppBase, ImageSky, featureAll];
        `);
        expect(retained(result), 'retained sky API').to.deep.equal([]);

        const withFeature = await bundle(`
            import { AppBase, featureLegacySky } from "playcanvas";
            globalThis.__sky = [AppBase, featureLegacySky];
        `);
        expect(retained(withFeature), 'sky API').to.include.members([
            'build/playcanvas/src/scene/scene-legacy.js', 'build/playcanvas/src/scene/skybox/sky-settings.js'
        ]);
    });

    it('AppBase does not retain the image sky, which an application or a feature using one brings', async function () {
        const retained = result => Object.keys(Object.values(result.metafile.outputs)[0].inputs)
        .filter(path => /image-sky|skybox-sky|skybox-follower/.test(path));

        const result = await bundle(`
            import { AppBase, AppOptions } from "playcanvas";
            globalThis.__sky = { AppBase, AppOptions };
        `);
        expect(retained(result), 'retained image sky').to.deep.equal([]);

        const withFeature = await bundle(`
            import { AppBase, AppOptions, featureCubemapAssets } from "playcanvas";
            globalThis.__sky = { AppBase, AppOptions, featureCubemapAssets };
        `);
        expect(retained(withFeature), 'image sky').to.have.lengthOf(3);
    });
});
