import { expect } from 'chai';

import { Mat4 } from '../../../src/core/math/mat4.js';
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

    // a glb with one skinned node whose mesh has the given number of primitives, all bound to one skin
    const createSkinnedContainer = (primitiveCount) => {
        const device = app.graphicsDevice;
        const skin = new Skin(device, [new Mat4()], ['bone']);

        const meshes = [];
        for (let i = 0; i < primitiveCount; i++) {
            const mesh = Mesh.fromGeometry(device, new BoxGeometry());
            mesh.skin = skin;
            meshes.push(mesh);
        }
        const render = new Render();
        render.meshes = meshes;

        const root = new GraphNode('root');
        const bone = new GraphNode('bone');
        const body = new GraphNode('body');
        root.addChild(bone);
        root.addChild(body);

        const data = {
            scenes: [root],
            nodes: [root, bone, body],
            gltf: { nodes: [{}, {}, { mesh: 0, skin: 0 }] },
            renders: [render],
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

    describe('#instantiateRenderEntity', function () {

        [1, 2, 3].forEach((primitiveCount) => {

            it(`shares one skin instance between ${primitiveCount} skinned primitive(s) and releases it on destroy`, function () {
                const container = createSkinnedContainer(primitiveCount);
                const entitiesBefore = cacheEntries();

                const entity = container.instantiateRenderEntity();
                app.root.addChild(entity);

                const body = entity.findByName('body');
                const meshInstances = body.render.meshInstances;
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
                expect(cacheEntries()).to.equal(entitiesBefore);
            });
        });

        it('releases the skin instances of every copy', function () {
            const container = createSkinnedContainer(2);
            const entitiesBefore = cacheEntries();

            const copies = [];
            for (let i = 0; i < 4; i++) {
                const entity = container.instantiateRenderEntity();
                app.root.addChild(entity);
                copies.push(entity);
            }
            expect(cacheEntries()).to.equal(entitiesBefore + 4);

            copies.forEach(entity => entity.destroy());
            expect(cacheEntries()).to.equal(entitiesBefore);
        });
    });
});
