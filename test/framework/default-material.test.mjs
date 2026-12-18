import { expect } from 'chai';
import sinon from 'sinon';

import { Debug } from '../../src/core/debug.js';
import { AppBase } from '../../src/framework/app-base.js';
import { AppOptions } from '../../src/framework/app-options.js';
import { Entity } from '../../src/framework/entity.js';
import { featureAll } from '../../src/framework/features/feature-all.js';
import { featureDefaultMaterial } from '../../src/framework/features/feature-default-material.js';
import { featureLights } from '../../src/framework/features/feature-lights.js';
import { featureRender } from '../../src/framework/features/feature-render.js';
import { SHADERLANGUAGE_GLSL, SHADERLANGUAGE_WGSL } from '../../src/platform/graphics/constants.js';
import { BoxGeometry } from '../../src/scene/geometry/box-geometry.js';
import { getDefaultMaterial } from '../../src/scene/materials/default-material.js';
import { LitMaterial } from '../../src/scene/materials/lit-material.js';
import { StandardMaterial } from '../../src/scene/materials/standard-material.js';
import { MeshInstance } from '../../src/scene/mesh-instance.js';
import { Mesh } from '../../src/scene/mesh.js';
import { litChunksGLSL } from '../../src/scene/shader-lib/glsl/collections/lit-chunks-glsl.js';
import { shaderChunksGLSL } from '../../src/scene/shader-lib/glsl/collections/shader-chunks-glsl.js';
import { standardChunksGLSL } from '../../src/scene/shader-lib/glsl/collections/standard-chunks-glsl.js';
import { ShaderChunks } from '../../src/scene/shader-lib/shader-chunks.js';
import { litChunksWGSL } from '../../src/scene/shader-lib/wgsl/collections/lit-chunks-wgsl.js';
import { shaderChunksWGSL } from '../../src/scene/shader-lib/wgsl/collections/shader-chunks-wgsl.js';
import { standardChunksWGSL } from '../../src/scene/shader-lib/wgsl/collections/standard-chunks-wgsl.js';
import { createGraphicsDevice } from '../device.mjs';
import { jsdomSetup, jsdomTeardown } from '../jsdom.mjs';

const NO_MATERIAL_WARNING = 'A mesh without a material is not rendered';

describe('Default material', function () {

    let app;

    // an application with the listed features, and optionally a default material
    const createApp = (features, defaultMaterial) => {
        const canvas = document.createElement('canvas');
        const options = new AppOptions();
        options.graphicsDevice = createGraphicsDevice(canvas);
        options.features = features;
        options.defaultMaterial = defaultMaterial;
        app = new AppBase(canvas);
        app.init(options);
        return app;
    };

    // adds a camera, a box without a material and optionally a light, and renders a frame
    const renderBox = (withLight = false) => {
        const camera = new Entity();
        camera.addComponent('camera');
        app.root.addChild(camera);
        if (withLight) {
            const light = new Entity();
            light.addComponent('light', { type: 'directional' });
            app.root.addChild(light);
        }
        const box = new Entity();
        box.addComponent('render', { type: 'box' });
        app.root.addChild(box);
        app.start();
        app.tick(16);
        return box;
    };

    // the messages of the debug warnings issued once while calling a function
    const warnings = (fn) => {
        const warnOnce = sinon.stub(Debug, 'warnOnce');
        try {
            fn();
        } finally {
            warnOnce.restore();
        }
        return warnOnce.getCalls().map(call => call.args[0]);
    };

    beforeEach(function () {
        jsdomSetup();
    });

    afterEach(function () {
        sinon.restore();
        app?.destroy();
        app = null;
        jsdomTeardown();
    });

    it('keeps the lit and standard chunks out of the core collections, the same in both languages', function () {
        expect(Object.keys(litChunksWGSL.chunks)).to.have.members(Object.keys(litChunksGLSL.chunks));
        expect(Object.keys(standardChunksWGSL.chunks)).to.have.members(Object.keys(standardChunksGLSL.chunks));
        for (const [lit, standard, core] of [[litChunksGLSL, standardChunksGLSL, shaderChunksGLSL], [litChunksWGSL, standardChunksWGSL, shaderChunksWGSL]]) {
            for (const name of Object.keys(lit.chunks)) {
                expect(core, name).to.not.have.property(name);
                expect(standard.chunks, name).to.not.have.property(name);
            }
            for (const name of Object.keys(standard.chunks)) {
                expect(core, name).to.not.have.property(name);
            }
        }

        // the dithering of gaussian splats stays in the core
        expect(shaderChunksGLSL).to.have.property('opacityDitherPS');
    });

    it('does not render meshes without a material without a default material, and warns naming the node', function () {
        createApp([featureRender, featureLights]);

        expect(getDefaultMaterial(app.graphicsDevice)).to.equal(null);
        expect(app.systems.render.defaultMaterial).to.equal(null);

        let box;
        const messages = warnings(() => {
            box = renderBox(true);
        }).filter(message => message.startsWith(NO_MATERIAL_WARNING));
        expect(messages).to.have.lengthOf.at.least(1);
        expect(messages[0]).to.include(`"${box.name}"`);
        expect(box.render.meshInstances[0].material).to.equal(null);
        expect(ShaderChunks.get(app.graphicsDevice, SHADERLANGUAGE_WGSL).has('litMainPS')).to.equal(false);
    });

    it('warns for a mesh instance without a node, without naming one', function () {
        createApp([featureRender, featureLights]);

        const meshInstance = new MeshInstance(Mesh.fromGeometry(app.graphicsDevice, new BoxGeometry()), null);
        let rendered;
        const messages = warnings(() => {
            rendered = meshInstance.ensureMaterial(app.graphicsDevice);
        }).filter(message => message.startsWith(NO_MATERIAL_WARNING));
        expect(rendered).to.equal(false);
        expect(messages).to.have.lengthOf(1);
        expect(messages[0]).to.include('which has no node');
        expect(messages[0]).to.not.include('undefined');
        meshInstance.destroy();
    });

    it('is part of featureAll', function () {
        expect(featureAll.requires).to.include(featureDefaultMaterial);
    });

    it('draws meshes without a material with a StandardMaterial with featureDefaultMaterial', function () {
        createApp([featureRender, featureLights, featureDefaultMaterial]);

        const material = getDefaultMaterial(app.graphicsDevice);
        expect(material).to.be.an.instanceof(StandardMaterial);
        expect(material.name).to.equal('Default Material');
        expect(app.systems.render.defaultMaterial).to.equal(material);

        let box;
        expect(warnings(() => {
            box = renderBox(true);
        }).some(message => message.startsWith(NO_MATERIAL_WARNING))).to.equal(false);
        expect(box.render.meshInstances[0].material).to.equal(material);
        for (const language of [SHADERLANGUAGE_GLSL, SHADERLANGUAGE_WGSL]) {
            expect(ShaderChunks.get(app.graphicsDevice, language).has('litMainPS')).to.equal(true);
        }
    });

    it('draws meshes without a material with AppOptions#defaultMaterial, which takes precedence over the feature', function () {
        const material = new StandardMaterial();
        createApp([featureRender, featureLights, featureDefaultMaterial], material);

        expect(getDefaultMaterial(app.graphicsDevice)).to.equal(material);
        expect(app.systems.render.defaultMaterial).to.equal(material);

        const box = renderBox(true);
        expect(box.render.meshInstances[0].material).to.equal(material);
    });

    it('lets a StandardMaterial add its chunks when first rendered, keeping chunks the application overrides', function () {
        createApp([featureRender]);
        const chunks = ShaderChunks.get(app.graphicsDevice, SHADERLANGUAGE_WGSL);
        const custom = `${standardChunksWGSL.chunks.diffusePS}\n// overridden by the application\n`;
        chunks.set('diffusePS', custom);

        const box = renderBox();
        box.render.material = new StandardMaterial();
        app.tick(16);

        expect(chunks.has('litMainPS')).to.equal(true);
        expect(chunks.has('stdFrontEndPS')).to.equal(true);
        expect(chunks.get('diffusePS')).to.equal(custom);
    });

    it('lets a LitMaterial add the lit chunks only', function () {
        createApp([featureRender]);
        const chunks = ShaderChunks.get(app.graphicsDevice, SHADERLANGUAGE_WGSL);

        // a minimal front end, as a LitMaterial needs one
        const material = new LitMaterial();
        material.shaderChunkGLSL = `
            #include "litShaderCorePS"
            void evaluateFrontend() {
                litArgs_albedo = vec3(0.5);
                litArgs_opacity = 1.0;
                litArgs_worldNormal = dVertexNormalW;
            }`;
        material.shaderChunkWGSL = `
            #include "litShaderCorePS"
            fn evaluateFrontend() {
                litArgs_albedo = vec3f(0.5);
                litArgs_opacity = 1.0;
                litArgs_worldNormal = dVertexNormalW;
            }`;

        const box = renderBox();
        box.render.material = material;
        app.tick(16);

        expect(chunks.has('litMainPS')).to.equal(true);
        expect(chunks.has('stdFrontEndPS')).to.equal(false);
    });
});
