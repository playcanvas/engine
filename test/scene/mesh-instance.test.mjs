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

    describe('#updateKey', function () {

        // sorts mesh instances as SORTMODE_MATERIALMESH and the shadow casters do
        const sortMaterialMesh = (meshInstances) => {
            new MeshInstanceSorter().sortMaterialMesh(meshInstances);
            return meshInstances;
        };

        it('sorts alpha tested and alpha to coverage materials after opaque ones', function () {
            const alphaTest = new StandardMaterial();
            alphaTest.alphaTest = 0.5;
            const alphaToCoverage = new StandardMaterial();
            alphaToCoverage.alphaToCoverage = true;

            const mesh = new Mesh(device);
            const tested = new MeshInstance(mesh, alphaTest);
            const covered = new MeshInstance(mesh, alphaToCoverage);

            expect(sortMaterialMesh([tested, covered, meshInstance]).at(0)).to.equal(meshInstance);
            expect(sortMaterialMesh([meshInstance, tested, covered]).at(0)).to.equal(meshInstance);

            tested.destroy();
            covered.destroy();
            alphaTest.destroy();
            alphaToCoverage.destroy();
        });

        it('sorts higher draw buckets first, before the alpha test', function () {
            const alphaTest = new StandardMaterial();
            alphaTest.alphaTest = 0.5;
            const tested = new MeshInstance(new Mesh(device), alphaTest);
            tested.drawBucket = 200;

            expect(sortMaterialMesh([meshInstance, tested])).to.deep.equal([tested, meshInstance]);

            tested.destroy();
            alphaTest.destroy();
        });

    });

});
