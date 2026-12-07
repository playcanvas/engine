import { expect } from 'chai';
import { spy } from 'sinon';

import { featureClusteredLightsWebgl } from '../../../src/framework/features/feature-clustered-lights.js';
import { featureDirectionalShadowsWebgl } from '../../../src/framework/features/feature-directional-shadows.js';
import { featureLocalShadowsWebgl } from '../../../src/framework/features/feature-local-shadows.js';
import { installFeatures } from '../../../src/scene/features/install-features.js';
import { Renderer } from '../../../src/scene/renderer/renderer.js';
import { Scene } from '../../../src/scene/scene.js';
import { createGraphicsDevice } from '../../device.mjs';

describe('Renderer destruction', function () {
    let device;
    let scene;
    let renderer;

    beforeEach(function () {
        device = createGraphicsDevice({ width: 1, height: 1 });
        scene = new Scene(device);
        renderer = new Renderer(device, scene);

        // the clustered lighting the tests destroy
        installFeatures({ graphicsDevice: device, renderer }, [featureClusteredLightsWebgl]);
    });

    afterEach(function () {
        renderer?.destroy();
        scene.destroy();
        device.destroy();
    });

    it('creates no clustered lighting without featureClusteredLights, and destroys without it', function () {
        const plainScene = new Scene(device);
        const plainRenderer = new Renderer(device, plainScene);

        expect(plainScene.clusteredLightingEnabled).to.equal(false);
        expect(plainRenderer.worldClustersAllocator).to.be.null;
        expect(plainRenderer.lightTextureAtlas).to.be.null;
        expect(plainRenderer._renderPassUpdateClustered).to.be.null;

        plainRenderer.destroy();
        plainScene.destroy();
    });

    it('is the renderer of its scene until it is destroyed', function () {
        expect(scene.renderer).to.equal(renderer);

        renderer.destroy();
        renderer = null;
        expect(scene.renderer).to.be.null;
    });

    it('releases the empty and shared layer cluster textures before device destruction', function () {
        const allocator = renderer.worldClustersAllocator;
        const empty = allocator.empty;
        const layer = {
            hasClusteredLights: true,
            meshInstances: [{}],
            getLightIdHash: () => 1,
            clusteredLightsSet: new Set()
        };
        const steps = [{ layer }, { layer }];

        // mirror a frame: recycle, request a cluster per step (deduped by light hash), then upload
        allocator.reset();
        allocator.request(steps[0]);
        allocator.request(steps[1]);
        allocator.upload(scene.lighting);

        expect(steps[0].lightClusters).to.equal(steps[1].lightClusters);
        expect(allocator.count).to.equal(1);

        const textures = [empty, steps[0].lightClusters].flatMap(cluster => [
            cluster.lightsBuffer.lightsTexture, cluster.clusterTexture
        ]);
        const destroys = textures.map(texture => spy(texture.impl, 'destroy'));

        const destroyedRenderer = renderer;
        renderer.destroy();
        renderer = null;

        for (let i = 0; i < textures.length; i++) {
            expect(destroys[i].calledOnceWithExactly(device)).to.be.true;
            expect(textures[i].device).to.be.null;
        }
        expect(destroyedRenderer.worldClustersAllocator).to.be.null;
        expect(allocator._empty).to.be.null;
        expect(allocator.count).to.equal(0);
        expect(allocator._clusters.size).to.equal(0);
        expect(device._destroyed).not.to.be.true;
    });

    it('keeps a cluster owned by the allocator across reset, so destroying after reset does not leak it', function () {
        const allocator = renderer.worldClustersAllocator;
        const layer = {
            hasClusteredLights: true,
            meshInstances: [{}],
            getLightIdHash: () => 1,
            clusteredLightsSet: new Set()
        };

        // a frame: request a cluster and upload it
        allocator.reset();
        allocator.request({ layer });
        allocator.upload(scene.lighting);
        expect(allocator.count).to.equal(1);

        const cluster = allocator._allocated[0];
        const textures = [cluster.lightsBuffer.lightsTexture, cluster.clusterTexture];
        const destroys = textures.map(texture => spy(texture.impl, 'destroy'));

        // the next frame begins (reset) but is torn down before it uploads; the previous frame's
        // cluster must still be owned by the allocator and released on destroy
        allocator.reset();
        renderer.destroy();
        renderer = null;

        for (let i = 0; i < textures.length; i++) {
            expect(destroys[i].calledOnceWithExactly(device)).to.be.true;
            expect(textures[i].device).to.be.null;
        }
    });

    it('destroys both passes of the clustered lighting update', function () {
        // the shadow pass is created on the first update once shadows are installed
        installFeatures({ graphicsDevice: device, renderer }, [featureDirectionalShadowsWebgl, featureLocalShadowsWebgl]);
        const updatePass = renderer._renderPassUpdateClustered;
        expect(updatePass).to.exist;
        updatePass.update(true, false, [], []);
        const { cookiesRenderPass, shadowRenderPass } = updatePass;
        expect(shadowRenderPass).to.exist;
        const destroys = [cookiesRenderPass, shadowRenderPass].map(pass => spy(pass, 'destroy'));

        renderer.destroy();
        renderer = null;

        destroys.forEach(destroy => expect(destroy.calledOnce).to.be.true);
        expect(updatePass.beforePasses).to.have.length(0);
    });

    it('can destroy a renderer before any clusters are allocated', function () {
        const destroyedRenderer = renderer;
        renderer.destroy();
        renderer = null;
        expect(destroyedRenderer.worldClustersAllocator).to.be.null;
    });
});
