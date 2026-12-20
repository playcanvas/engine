import { expect } from 'chai';

import { Mat4 } from '../../../src/core/math/mat4.js';
import { setNodeVisible } from '../../../src/framework/anim/binder/node-visibility.js';
import { Entity } from '../../../src/framework/entity.js';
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

    describe('KHR_node_visibility', function () {

        // a glb with a root and its children 'hidden', which is hidden and has a child 'child', and
        // 'shown' - each of them with a mesh. The hidden node also has a light, which is disabled
        // as the lights of a glb are.
        const createContainer = () => {
            const device = app.graphicsDevice;
            const root = new GraphNode('root');
            const hidden = new GraphNode('hidden');
            const child = new GraphNode('child');
            const shown = new GraphNode('shown');
            root.addChild(hidden);
            hidden.addChild(child);
            root.addChild(shown);

            const renders = [0, 1, 2].map(() => {
                const render = new Render();
                render.meshes = [Mesh.fromGeometry(device, new BoxGeometry())];
                return render;
            });

            const gltfNodes = [
                { children: [1, 3] },
                { mesh: 0, children: [2], extensions: { KHR_node_visibility: { visible: false } } },
                { mesh: 1 },
                { mesh: 2, extensions: { KHR_node_visibility: { visible: true } } }
            ];

            const light = new Entity('light', app);
            light.addComponent('light', { enabled: false });

            const data = {
                scenes: [root],
                nodes: [root, hidden, child, shown],
                gltf: { nodes: gltfNodes },
                renders: renders,
                materials: [],
                meshDefaultMaterials: [],
                animations: [],
                textures: [],
                skins: [],
                lights: new Map([[gltfNodes[1], light]]),
                nodeInstancingMap: new Map()
            };
            return new GlbContainerResource(data, { name: 'visibility.glb' }, app.assets, new StandardMaterial());
        };

        it('disables the render components of hidden nodes and their descendants, not the entities', function () {
            const entity = createContainer().instantiateRenderEntity();
            app.root.addChild(entity);

            const hidden = entity.findByName('hidden');
            const child = entity.findByName('child');
            const shown = entity.findByName('shown');

            expect(hidden.render.enabled).to.equal(false);
            expect(child.render.enabled).to.equal(false);
            expect(shown.render.enabled).to.equal(true);

            expect(hidden.enabled).to.equal(true);
            expect(child.enabled).to.equal(true);
        });

        it('shows the hidden nodes, and keeps their lights disabled', function () {
            const entity = createContainer().instantiateRenderEntity();
            app.root.addChild(entity);

            const hidden = entity.findByName('hidden');
            setNodeVisible(hidden, true);

            expect(hidden.render.enabled).to.equal(true);
            expect(entity.findByName('child').render.enabled).to.equal(true);
            expect(hidden.findComponent('light').enabled).to.equal(false);
        });
    });
});
