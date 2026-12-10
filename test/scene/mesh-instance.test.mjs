import { expect } from 'chai';

import { SHADERDEF_NOSHADOW } from '../../src/scene/constants.js';
import { StandardMaterial } from '../../src/scene/materials/standard-material.js';
import { MeshInstance } from '../../src/scene/mesh-instance.js';
import { Mesh } from '../../src/scene/mesh.js';
import { MeshInstanceSorter } from '../../src/scene/renderer/mesh-instance-sorter.js';
import { createGraphicsDevice } from '../device.mjs';

describe('MeshInstance', function () {
    let device;
    let material;
    let meshInstance;

    beforeEach(function () {
        device = createGraphicsDevice({ id: 'mesh-instance-test' });
        material = new StandardMaterial();
        meshInstance = new MeshInstance(new Mesh(device), material);
    });

    afterEach(function () {
        meshInstance.destroy();
        material.destroy();
        device.destroy();
    });

    describe('sort key', function () {

        const sortedMaterialMesh = (materials) => {
            const instances = materials.map(m => new MeshInstance(new Mesh(device), m));
            new MeshInstanceSorter().sortMaterialMesh(instances);
            return instances;
        };

        for (const [name, setup] of [
            ['alphaTest', (m) => {
                m.alphaTest = 0.5;
            }],
            ['alphaToCoverage', (m) => {
                m.alphaToCoverage = true;
            }]
        ]) {
            it(`renders materials with ${name} after opaque ones in the same draw bucket`, function () {
                const masked = new StandardMaterial();
                setup(masked);
                const opaque = new StandardMaterial();
                // either material creation order, since the material id breaks ties
                for (const materials of [[masked, opaque], [opaque, masked]]) {
                    const sorted = sortedMaterialMesh(materials);
                    expect(sorted.map(mi => mi.material)).to.deep.equal([opaque, masked]);
                    sorted.forEach(mi => mi.destroy());
                }
                masked.destroy();
                opaque.destroy();
            });
        }

        it('keeps the draw bucket ahead of alpha test', function () {
            const masked = new StandardMaterial();
            masked.alphaTest = 0.5;
            const opaque = new StandardMaterial();
            const [a, b] = [new MeshInstance(new Mesh(device), masked), new MeshInstance(new Mesh(device), opaque)];
            a.drawBucket = 200;
            b.drawBucket = 100;
            const sorted = [b, a];
            new MeshInstanceSorter().sortMaterialMesh(sorted);
            expect(sorted).to.deep.equal([a, b]);
            a.destroy();
            b.destroy();
            masked.destroy();
            opaque.destroy();
        });

    });

    describe('#castShadows', function () {

        it('defaults to false', function () {
            expect(meshInstance.castShadows).to.be.false;
        });

        it('forwards the deprecated castShadow to castShadows', function () {
            meshInstance.castShadow = true;
            expect(meshInstance.castShadows).to.be.true;
            expect(meshInstance.castShadow).to.be.true;
        });

    });

    describe('#receiveShadows', function () {

        it('defaults to true', function () {
            expect(meshInstance.receiveShadows).to.be.true;
        });

        it('toggles the no-shadow shader define', function () {
            meshInstance.receiveShadows = false;
            expect(meshInstance._shaderDefs & SHADERDEF_NOSHADOW).to.not.equal(0);

            meshInstance.receiveShadows = true;
            expect(meshInstance._shaderDefs & SHADERDEF_NOSHADOW).to.equal(0);
        });

        it('forwards the deprecated receiveShadow to receiveShadows', function () {
            meshInstance.receiveShadow = false;
            expect(meshInstance.receiveShadows).to.be.false;
            expect(meshInstance.receiveShadow).to.be.false;
            expect(meshInstance._shaderDefs & SHADERDEF_NOSHADOW).to.not.equal(0);
        });

    });

});
