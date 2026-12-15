import { expect } from 'chai';
import sinon from 'sinon';

import { Debug } from '../../../src/core/debug.js';
import { featureAreaLights } from '../../../src/framework/features/feature-area-lights.js';
import { featureDirectionalShadows } from '../../../src/framework/features/feature-directional-shadows.js';
import { featureFontAssets } from '../../../src/framework/features/feature-font-assets.js';
import { featureGsplat } from '../../../src/framework/features/feature-gsplat.js';
import { featureLightmapper } from '../../../src/framework/features/feature-lightmapper.js';
import { featureLights } from '../../../src/framework/features/feature-lights.js';
import { featureLocalShadows } from '../../../src/framework/features/feature-local-shadows.js';
import { featureParticles } from '../../../src/framework/features/feature-particles.js';
import { SHADERLANGUAGE_GLSL, SHADERLANGUAGE_WGSL } from '../../../src/platform/graphics/constants.js';
import { NullGraphicsDevice } from '../../../src/platform/graphics/null/null-graphics-device.js';
import { hasFeature } from '../../../src/scene/features/constants.js';
import { featureCoreChunks } from '../../../src/scene/features/feature-core-chunks.js';
import { Feature } from '../../../src/scene/features/feature.js';
import { installFeatures } from '../../../src/scene/features/install-features.js';
import { Renderer } from '../../../src/scene/renderer/renderer.js';
import { Scene } from '../../../src/scene/scene.js';
import { shaderChunksGLSL } from '../../../src/scene/shader-lib/glsl/collections/shader-chunks-glsl.js';
import { shadowChunksGLSL } from '../../../src/scene/shader-lib/glsl/collections/shadow-chunks-glsl.js';
import { ShaderChunks } from '../../../src/scene/shader-lib/shader-chunks.js';
import { shaderChunksWGSL } from '../../../src/scene/shader-lib/wgsl/collections/shader-chunks-wgsl.js';
import { shadowChunksWGSL } from '../../../src/scene/shader-lib/wgsl/collections/shadow-chunks-wgsl.js';
import { createApp } from '../../app.mjs';
import { jsdomSetup, jsdomTeardown } from '../../jsdom.mjs';

// creates a feature named for the debug checks, by the name of its definition, as the engine's
// features are
const named = (name, definition = {}) => new Feature({ name, ...definition });

describe('installFeatures', function () {

    let device;
    let host;

    beforeEach(function () {
        device = new NullGraphicsDevice();
        host = { graphicsDevice: device };
    });

    afterEach(function () {
        device.destroy();
    });

    it('installs the features a feature requires before it', function () {
        const order = [];
        const base = named('base', { install: () => order.push('base') });
        const top = named('top', { requires: [base], install: () => order.push('top') });

        installFeatures(host, [top]);

        expect(order).to.deep.equal(['base', 'top']);
    });

    it('installs a feature once, however many times it is listed or required', function () {
        let count = 0;
        const shared = named('shared', { install: () => count++ });
        const a = named('a', { requires: [shared] });
        const b = named('b', { requires: [shared] });
        installFeatures(host, [a, b, shared]);
        installFeatures(host, [a]);

        expect(count).to.equal(1);
        expect([...device.features]).to.have.members([a, b, shared]);
        expect([...device.featureNames]).to.have.members(['a', 'b', 'shared']);
    });

    it('returns the component systems of the newly installed features, those required first', function () {
        // stand-ins for component system classes, which the host creates, not the features
        const BaseSystem = class {};
        const TopSystem = class {};
        const base = named('base', { componentSystems: [BaseSystem] });
        const top = named('top', { requires: [base], componentSystems: [TopSystem] });

        expect(installFeatures(host, [top, base])).to.deep.equal([BaseSystem, TopSystem]);

        // already installed features bring nothing new
        expect(installFeatures(host, [top])).to.deep.equal([]);
    });

    it('asserts in debug builds when two different features share a name', function () {
        const assert = sinon.stub(Debug, 'assert');

        installFeatures(host, [named('same'), named('same')]);

        expect(assert.calledWithMatch(false, 'Two different features are named same')).to.equal(true);
        assert.restore();
    });

    it('identifies features by object, so that unnamed features install as in release builds', function () {
        const assert = sinon.stub(Debug, 'assert');
        let count = 0;
        const first = new Feature({ install: () => count++ });
        const second = new Feature({ install: () => count++ });

        installFeatures(host, [first, second, first]);
        assert.restore();

        expect(count).to.equal(2);
        expect([...device.features]).to.have.members([first, second]);
        expect(device.featureNames.size).to.equal(0);
    });

    it('registers the chunks of a feature in the language of its collection', function () {
        const feature = named('test', {
            chunks: { language: SHADERLANGUAGE_WGSL, chunks: { testChunkPS: 'fn test() {}' } }
        });

        installFeatures(host, [feature]);

        expect(ShaderChunks.get(device, SHADERLANGUAGE_WGSL).get('testChunkPS')).to.equal('fn test() {}');
        expect(ShaderChunks.get(device, SHADERLANGUAGE_GLSL).has('testChunkPS')).to.equal(false);
    });

    // two engine features registering a chunk of the same name would replace each other's chunk,
    // depending on the order they are installed in
    it('the engine features do not share chunk names', function () {
        const features = [
            featureCoreChunks,
            featureLights, featureAreaLights, featureLightmapper, featureFontAssets,
            featureParticles,
            featureGsplat
        ];

        // every feature with chunks, including the features they require, each once
        const withChunks = new Set();
        const collect = (feature) => {
            if (feature.chunks) withChunks.add(feature);
            feature.requires.forEach(collect);
        };
        features.forEach(collect);

        const owners = { [SHADERLANGUAGE_GLSL]: new Map(), [SHADERLANGUAGE_WGSL]: new Map() };
        for (const feature of withChunks) {
            for (const collection of [feature.chunks].flat()) {
                const byName = owners[collection.language];
                for (const name of Object.keys(collection.chunks)) {
                    expect(byName.get(name), `${name} in ${feature.name}`).to.equal(undefined);
                    byName.set(name, feature.name);
                }
            }
        }
    });

    it('installs the shadow code shared by the light types once', function () {
        const scene = new Scene(device);
        const renderer = new Renderer(device, scene);

        installFeatures({ graphicsDevice: device, renderer }, [featureDirectionalShadows, featureLocalShadows]);
        renderer.destroy();
        scene.destroy();

        // the lights and the shadow code the light types share, recorded once, and the platform
        // part of local shadows, of WebGL without a package condition
        expect([...device.featureNames]).to.have.members([
            'lights', 'shadows', 'directionalShadows', 'directionalPcf-all', 'directionalPcss', 'vsm',
            'directionalVsm', 'directionalShadows-all', 'localShadows', 'localShadows-webgl'
        ]);
    });

    it('installs a feature into every host sharing a device, and registers its chunks once', function () {
        // a stand-in for a component system class, which each host creates
        const System = class {};
        const installedInto = [];
        const feature = named('perHost', {
            chunks: { language: SHADERLANGUAGE_WGSL, chunks: { perHostPS: 'fn engine() {}' } },
            componentSystems: [System],
            install: h => installedInto.push(h)
        });
        const other = { graphicsDevice: device };

        expect(installFeatures(host, [feature])).to.deep.equal([System]);

        // a chunk the application overrides, which a second host must not replace
        ShaderChunks.get(device, SHADERLANGUAGE_WGSL).set('perHostPS', 'fn custom() {}');

        expect(installFeatures(other, [feature])).to.deep.equal([System]);
        expect(installFeatures(other, [feature])).to.deep.equal([]);

        expect(installedInto).to.deep.equal([host, other]);
        expect(ShaderChunks.get(device, SHADERLANGUAGE_WGSL).get('perHostPS')).to.equal('fn custom() {}');
    });

    it('records the feature names of each host, and of the device for all of its hosts', function () {
        const other = { graphicsDevice: device };

        installFeatures(host, [named('onlyFirst')]);
        installFeatures(other, [named('onlySecond')]);

        // debug checks with the host see only its own features
        expect(hasFeature(host, 'onlyFirst')).to.equal(true);
        expect(hasFeature(host, 'onlySecond')).to.equal(false);
        expect(hasFeature(other, 'onlyFirst')).to.equal(false);
        expect(hasFeature(other, 'onlySecond')).to.equal(true);

        // scene level debug checks, which only have the device, see the features of every host
        expect(hasFeature(device, 'onlyFirst')).to.equal(true);
        expect(hasFeature(device, 'onlySecond')).to.equal(true);
    });

    it('creates the shadow renderers of every renderer sharing a device', function () {
        const scenes = [new Scene(device), new Scene(device)];
        const renderers = scenes.map(scene => new Renderer(device, scene));

        for (const renderer of renderers) {
            installFeatures({ graphicsDevice: device, renderer }, [featureDirectionalShadows, featureLocalShadows]);
        }

        for (const renderer of renderers) {
            expect(renderer.shadowRenderer).to.be.ok;
            expect(renderer._shadowRendererDirectional).to.be.ok;
            expect(renderer._shadowRendererLocal).to.be.ok;
        }
        expect(renderers[1].shadowRenderer).to.not.equal(renderers[0].shadowRenderer);

        renderers.forEach(renderer => renderer.destroy());
        scenes.forEach(scene => scene.destroy());
    });
});

describe('AppBase features', function () {

    let app;

    beforeEach(function () {
        jsdomSetup();
        app = createApp();
    });

    afterEach(function () {
        app.destroy();
        jsdomTeardown();
    });

    it('registers the shadow chunks of both languages', function () {
        const glsl = ShaderChunks.get(app.graphicsDevice, SHADERLANGUAGE_GLSL);
        const wgsl = ShaderChunks.get(app.graphicsDevice, SHADERLANGUAGE_WGSL);

        for (const [name, code] of Object.entries(shadowChunksGLSL.chunks)) {
            expect(glsl.get(name), name).to.equal(code);
        }
        for (const [name, code] of Object.entries(shadowChunksWGSL.chunks)) {
            expect(wgsl.get(name), name).to.equal(code);
        }
    });

    it('registers the core chunks of both languages', function () {
        const glsl = ShaderChunks.get(app.graphicsDevice, SHADERLANGUAGE_GLSL);
        const wgsl = ShaderChunks.get(app.graphicsDevice, SHADERLANGUAGE_WGSL);

        for (const [name, code] of Object.entries(shaderChunksGLSL)) {
            expect(glsl.get(name), name).to.equal(code);
        }
        for (const [name, code] of Object.entries(shaderChunksWGSL)) {
            expect(wgsl.get(name), name).to.equal(code);
        }
        expect(app.graphicsDevice.features.has(featureCoreChunks)).to.equal(true);
    });

    it('keeps the shadow chunks out of the core collections', function () {
        for (const name of Object.keys(shadowChunksGLSL.chunks)) {
            expect(shaderChunksGLSL, name).to.not.have.property(name);
        }
        for (const name of Object.keys(shadowChunksWGSL.chunks)) {
            expect(shaderChunksWGSL, name).to.not.have.property(name);
        }
    });
});
