import { expect } from 'chai';

import { Entity } from '../../../src/framework/entity.js';
import { Texture } from '../../../src/platform/graphics/texture.js';
import { SphereGeometry } from '../../../src/scene/geometry/sphere-geometry.js';
import { StandardMaterial } from '../../../src/scene/materials/standard-material.js';
import { MeshInstance } from '../../../src/scene/mesh-instance.js';
import { Mesh } from '../../../src/scene/mesh.js';
import { createApp } from '../../app.mjs';
import { jsdomSetup, jsdomTeardown } from '../../jsdom.mjs';

// A tangent is a direction along the surface, which the lit vertex shader transforms by the model
// matrix, as the normal matrix would tilt it off the surface under a non-uniform scale. A model
// matrix which mirrors the mesh flips the handedness of the tangent frame. Under
// `npm run test:webgpu` the WGSL of each shader is compiled by Dawn, and an error fails the test.
describe('Lit shader tangent frame', function () {

    let app;

    beforeEach(function () {
        jsdomSetup();
        app = createApp();

        const camera = new Entity('camera');
        camera.addComponent('camera');
        camera.setPosition(0, 0, 5);
        app.root.addChild(camera);
    });

    afterEach(function () {
        app.destroy();
        jsdomTeardown();
    });

    it('transforms the tangent by the model matrix, and its handedness by the sign of its determinant', function () {
        const device = app.graphicsDevice;
        const material = new StandardMaterial();
        material.normalMap = new Texture(device, { name: 'normal', width: 4, height: 4 });
        material.update();

        const mesh = Mesh.fromGeometry(device, new SphereGeometry({ calculateTangents: true }));
        const entity = new Entity('sphere');
        entity.addComponent('render', { meshInstances: [new MeshInstance(mesh, material)] });
        entity.setLocalScale(-1, 2, 3);
        app.root.addChild(entity);
        app.render();

        const shaders = Array.from(entity.render.meshInstances[0]._shaderCache.values()).map(instance => instance.shader);
        const forward = shaders.find(shader => shader.label.includes('forward'));
        expect(forward, 'forward shader').to.exist;
        expect(forward.failed, forward.label).to.equal(false);

        const { vshader } = forward.definition;
        expect(vshader).to.contain('vTangentW');
        expect(vshader).to.not.match(/dNormalMatrix \* (input\.)?vertex_tangent/);
        expect(vshader).to.contain(device.isWebGPU ? 'mat3x3f(dModelMatrix[0].xyz' : 'mat3(dModelMatrix)');
        expect(vshader).to.contain('determinant(tangentMatrix)');
    });
});
