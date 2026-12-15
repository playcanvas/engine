import { expect } from 'chai';
import sinon from 'sinon';

import { Debug } from '../../../src/core/debug.js';
import { Mat4 } from '../../../src/core/math/mat4.js';
import { featureAll } from '../../../src/framework/features/feature-all.js';
import { featureLegacyLightDirection } from '../../../src/framework/features/feature-legacy-light-direction.js';
import { createLights } from '../../../src/framework/parsers/glb/extensions/khr-lights-punctual.js';
import { GlbContainerResource } from '../../../src/framework/parsers/glb-container-resource.js';
import { BoxGeometry } from '../../../src/scene/geometry/box-geometry.js';
import { GraphNode } from '../../../src/scene/graph-node.js';
import { StandardMaterial } from '../../../src/scene/materials/standard-material.js';
import { Mesh } from '../../../src/scene/mesh.js';
import { Render } from '../../../src/scene/render.js';
import { SkinInstanceCache } from '../../../src/scene/skin-instance-cache.js';
import { Skin } from '../../../src/scene/skin.js';
import { createApp } from '../../app.mjs';
import { jsdomSetup, jsdomTeardown } from '../../jsdom.mjs';

describe('GlbContainerResource', function () {

    let app;

    beforeEach(function () {
        jsdomSetup();
        app = createApp();
    });

    afterEach(function () {
        sinon.restore();
        app?.destroy();
        app = null;
        jsdomTeardown();
    });

    // a glb with a root, a bone and one skinned node per argument, named part0, part1, ..., whose mesh has
    // the given number of primitives - all of them bound to one skin
    const createSkinnedContainer = (...primitiveCounts) => {
        const device = app.graphicsDevice;
        const skin = new Skin(device, [new Mat4()], ['bone']);

        const root = new GraphNode('root');
        const bone = new GraphNode('bone');
        root.addChild(bone);

        const nodes = [root, bone];
        const gltfNodes = [{}, {}];
        const renders = [];
        primitiveCounts.forEach((primitiveCount, m) => {
            const meshes = [];
            for (let i = 0; i < primitiveCount; i++) {
                const mesh = Mesh.fromGeometry(device, new BoxGeometry());
                mesh.skin = skin;
                meshes.push(mesh);
            }
            const render = new Render();
            render.meshes = meshes;
            renders.push(render);

            const part = new GraphNode(`part${m}`);
            root.addChild(part);
            nodes.push(part);
            gltfNodes.push({ mesh: m, skin: 0 });
        });

        const data = {
            scenes: [root],
            nodes: nodes,
            gltf: { nodes: gltfNodes },
            renders: renders,
            materials: [],
            meshDefaultMaterials: [],
            animations: [],
            textures: [],
            skins: [skin],
            nodeInstancingMap: new Map()
        };
        const asset = { name: 'skinned.glb' };
        return new GlbContainerResource(data, asset, app.assets, new StandardMaterial());
    };

    const cacheEntries = () => {
        let count = 0;
        SkinInstanceCache._skinInstanceCache.forEach((array) => {
            count += array.length;
        });
        return count;
    };

    // the references held on the skin instances cached for the root bone
    const refCount = (rootBone) => {
        const cached = SkinInstanceCache._skinInstanceCache.get(rootBone);
        return cached ? cached.reduce((sum, cachedObj) => sum + cachedObj.refCount, 0) : 0;
    };

    const meshInstancesOf = entity => entity.findComponents('render').flatMap(render => render.meshInstances);

    describe('#instantiateModelEntity', function () {

        it('instantiates an entity with a model component, with featureModel', function () {
            const container = createSkinnedContainer(2);

            const entity = container.instantiateModelEntity();
            app.root.addChild(entity);

            expect(entity.model).to.exist;
            expect(entity.model.meshInstances).to.have.lengthOf(2);
            expect(container.model.resource.meshInstances).to.have.lengthOf(2);
        });

        it('asserts and returns null without featureModel', function () {
            app.destroy();
            app = createApp({ appOptions: { features: [] } });
            const assert = sinon.stub(Debug, 'assert');
            const container = createSkinnedContainer(1);

            expect(container.instantiateModelEntity()).to.equal(null);
            expect(container.model).to.equal(null);
            const failed = assert.getCalls().filter(call => !call.args[0]).map(call => call.args[1]);
            expect(failed).to.include('The model of a container needs featureModel, listed in AppOptions#features.');
        });
    });

    describe('#instantiateRenderEntity', function () {

        [1, 2, 3].forEach((primitiveCount) => {

            it(`shares one skin instance between ${primitiveCount} skinned primitive(s) and releases it on destroy`, function () {
                const container = createSkinnedContainer(primitiveCount);
                const entriesBefore = cacheEntries();

                const entity = container.instantiateRenderEntity();
                app.root.addChild(entity);

                const part = entity.findByName('part0');
                const meshInstances = part.render.meshInstances;
                expect(meshInstances).to.have.lengthOf(primitiveCount);

                const skinInstance = meshInstances[0].skinInstance;
                expect(skinInstance).to.exist;
                for (const meshInstance of meshInstances) {
                    expect(meshInstance.skinInstance).to.equal(skinInstance);
                }

                // one reference per mesh instance
                const cached = SkinInstanceCache._skinInstanceCache.get(entity);
                expect(cached).to.have.lengthOf(1);
                expect(cached[0].refCount).to.equal(primitiveCount);

                entity.destroy();

                expect(SkinInstanceCache._skinInstanceCache.has(entity)).to.equal(false);
                expect(cacheEntries()).to.equal(entriesBefore);
            });
        });

        it('releases the skin instances of every copy', function () {
            const container = createSkinnedContainer(2);
            const entriesBefore = cacheEntries();

            const copies = [];
            for (let i = 0; i < 4; i++) {
                const entity = container.instantiateRenderEntity();
                app.root.addChild(entity);
                copies.push(entity);
            }
            expect(cacheEntries()).to.equal(entriesBefore + 4);

            copies.forEach(entity => entity.destroy());
            expect(cacheEntries()).to.equal(entriesBefore);
        });

        it('releases the skin instance of a copy that was never added to the scene', function () {
            const container = createSkinnedContainer(2);
            const entriesBefore = cacheEntries();

            const entity = container.instantiateRenderEntity();
            expect(refCount(entity)).to.equal(2);

            entity.destroy();
            expect(cacheEntries()).to.equal(entriesBefore);
        });

        it('shares one skin instance between several skinned nodes bound to the same skin', function () {
            // for example the body, head and eyes of a character
            const container = createSkinnedContainer(2, 1, 3);
            const entriesBefore = cacheEntries();

            const entity = container.instantiateRenderEntity();
            app.root.addChild(entity);

            const meshInstances = meshInstancesOf(entity);
            expect(meshInstances).to.have.lengthOf(6);
            const skinInstance = meshInstances[0].skinInstance;
            expect(skinInstance).to.exist;
            for (const meshInstance of meshInstances) {
                expect(meshInstance.skinInstance).to.equal(skinInstance);
            }

            // one reference per mesh instance, over all the render components
            expect(SkinInstanceCache._skinInstanceCache.get(entity)).to.have.lengthOf(1);
            expect(refCount(entity)).to.equal(6);

            // destroying one of the nodes gives back only its own references
            entity.findByName('part0').destroy();
            expect(refCount(entity)).to.equal(4);
            expect(skinInstance.boneTexture).to.exist;

            entity.destroy();
            expect(cacheEntries()).to.equal(entriesBefore);
        });

        it('keeps one reference per mesh instance when the entity is disabled and enabled', function () {
            const container = createSkinnedContainer(2);
            const entriesBefore = cacheEntries();

            const entity = container.instantiateRenderEntity();
            app.root.addChild(entity);

            for (let i = 0; i < 3; i++) {
                entity.enabled = false;
                expect(refCount(entity)).to.equal(0);
                entity.enabled = true;
                expect(refCount(entity)).to.equal(2);
            }

            // the mesh instances share the new skin instance, resolved to the bones of the copy
            const meshInstances = meshInstancesOf(entity);
            expect(meshInstances[1].skinInstance).to.equal(meshInstances[0].skinInstance);
            expect(meshInstances[0].skinInstance.bones[0]).to.equal(entity.findByName('bone'));

            entity.destroy();
            expect(cacheEntries()).to.equal(entriesBefore);
        });

        it('keeps one reference per mesh instance when the render component is disabled and enabled', function () {
            const container = createSkinnedContainer(3);
            const entriesBefore = cacheEntries();

            const entity = container.instantiateRenderEntity();
            app.root.addChild(entity);
            const render = entity.findByName('part0').render;

            for (let i = 0; i < 3; i++) {
                render.enabled = false;
                expect(refCount(entity)).to.equal(0);
                render.enabled = true;
                expect(refCount(entity)).to.equal(3);
            }

            entity.destroy();
            expect(cacheEntries()).to.equal(entriesBefore);
        });

        it('releases the skin instance of a copy destroyed while disabled', function () {
            const container = createSkinnedContainer(2);
            const entriesBefore = cacheEntries();

            const entity = container.instantiateRenderEntity();
            app.root.addChild(entity);
            entity.enabled = false;

            entity.destroy();
            expect(cacheEntries()).to.equal(entriesBefore);
        });

        it('gives a clone its own skin instance, resolved to its own bones', function () {
            const container = createSkinnedContainer(2, 1);
            const entriesBefore = cacheEntries();

            const entity = container.instantiateRenderEntity();
            app.root.addChild(entity);

            const clone = entity.clone();
            app.root.addChild(clone);

            expect(refCount(entity)).to.equal(3);
            expect(refCount(clone)).to.equal(3);

            const skinInstance = meshInstancesOf(entity)[0].skinInstance;
            const cloneMeshInstances = meshInstancesOf(clone);
            expect(cloneMeshInstances).to.have.lengthOf(3);
            const cloneSkinInstance = cloneMeshInstances[0].skinInstance;
            expect(cloneSkinInstance).to.exist;
            expect(cloneSkinInstance).to.not.equal(skinInstance);
            for (const meshInstance of cloneMeshInstances) {
                expect(meshInstance.skinInstance).to.equal(cloneSkinInstance);
            }
            expect(cloneSkinInstance.rootBone).to.equal(clone);
            expect(cloneSkinInstance.bones[0]).to.equal(clone.findByName('bone'));

            // the copies release their references independently
            clone.destroy();
            expect(SkinInstanceCache._skinInstanceCache.has(clone)).to.equal(false);
            expect(refCount(entity)).to.equal(3);

            entity.destroy();
            expect(cacheEntries()).to.equal(entriesBefore);
        });

        it('releases the skin instances of clones, and of a clone of a clone', function () {
            const container = createSkinnedContainer(2);
            const entriesBefore = cacheEntries();

            const entity = container.instantiateRenderEntity();
            const cloneBeforeAdded = entity.clone();
            app.root.addChild(entity);
            app.root.addChild(cloneBeforeAdded);
            const clone = entity.clone();
            app.root.addChild(clone);
            const cloneOfClone = clone.clone();
            app.root.addChild(cloneOfClone);

            expect(refCount(cloneBeforeAdded)).to.equal(2);
            expect(refCount(clone)).to.equal(2);
            expect(refCount(cloneOfClone)).to.equal(2);

            // destroying the source first leaves the clones intact
            entity.destroy();
            expect(refCount(clone)).to.equal(2);
            expect(meshInstancesOf(clone)[0].skinInstance.boneTexture).to.exist;

            cloneBeforeAdded.destroy();
            clone.destroy();
            cloneOfClone.destroy();
            expect(cacheEntries()).to.equal(entriesBefore);
        });
    });

    describe('KHR_lights_punctual', function () {

        // a glb with a rotated node holding a spot light
        const createLightContainer = () => {
            const gltf = {
                nodes: [{ name: 'Lamp', extensions: { KHR_lights_punctual: { light: 0 } } }],
                extensions: { KHR_lights_punctual: { lights: [{ type: 'spot' }] } }
            };
            const node = new GraphNode('Lamp');
            node.setLocalEulerAngles(-30, 45, 0);
            const data = {
                scenes: [node],
                nodes: [node],
                gltf: gltf,
                renders: [],
                materials: [],
                meshDefaultMaterials: [],
                animations: [],
                textures: [],
                skins: [],
                lights: createLights(gltf, [node], {}, app),
                nodeInstancingMap: new Map()
            };
            return new GlbContainerResource(data, { name: 'lights.glb' }, app.assets, new StandardMaterial());
        };

        const expectForward = (light, entity) => {
            const forward = entity.forward;
            const direction = light.direction;
            expect(direction.x).to.be.closeTo(forward.x, 1e-5);
            expect(direction.y).to.be.closeTo(forward.y, 1e-5);
            expect(direction.z).to.be.closeTo(forward.z, 1e-5);
        };

        it('adds the light to the entity of its node, shining down its negative z-axis', function () {
            const entity = createLightContainer().instantiateRenderEntity();
            expect(entity.light).to.exist;
            expect(entity.children.length).to.equal(0);
            expectForward(entity.light, entity);
            entity.destroy();
        });

        it('adds the light to a turned child entity with featureLegacyLightDirection', function () {
            app.destroy();
            app = createApp({ appOptions: { features: [featureAll, featureLegacyLightDirection] } });

            const entity = createLightContainer().instantiateRenderEntity();
            expect(entity.light).to.not.exist;
            expect(entity.children.length).to.equal(1);
            const child = entity.children[0];
            expect(child.name).to.equal('Lamp');
            expectForward(child.light, entity);
            entity.destroy();
        });
    });
});
