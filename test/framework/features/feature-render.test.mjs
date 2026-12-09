import { expect } from 'chai';
import sinon from 'sinon';

import { Debug } from '../../../src/core/debug.js';
import { RenderComponentSystem } from '../../../src/framework/components/render/system.js';
import { Entity } from '../../../src/framework/entity.js';
import { FEATURE_RENDER } from '../../../src/framework/features/constants.js';
import { featureRender } from '../../../src/framework/features/feature-render.js';
import { RenderHandler } from '../../../src/framework/handlers/render.js';
import { hasFeature } from '../../../src/scene/features/constants.js';
import { createApp } from '../../app.mjs';
import { jsdomSetup, jsdomTeardown } from '../../jsdom.mjs';

describe('Render feature', function () {

    let app;

    // an application with the given options only
    const recreateApp = (appOptions) => {
        app.destroy();
        app = createApp({ appOptions: { features: [], ...appOptions } });
    };

    // the messages of the failed asserts
    const failedAsserts = assert => assert.getCalls().filter(call => !call.args[0]).map(call => call.args[1]);

    beforeEach(function () {
        jsdomSetup();
        app = createApp();
    });

    afterEach(function () {
        sinon.restore();
        app.destroy();
        jsdomTeardown();
    });

    it('brings the render component system and the render handler', function () {
        recreateApp({ features: [featureRender] });

        expect(hasFeature(app.graphicsDevice, FEATURE_RENDER)).to.equal(true);
        expect(app.systems.render).to.be.an.instanceof(RenderComponentSystem);
        expect(app.loader.getHandler('render')).to.be.an.instanceof(RenderHandler);
    });

    it('renders primitive shapes with the feature', function () {
        recreateApp({ features: [featureRender] });

        const entity = new Entity('Box', app);
        entity.addComponent('render', { type: 'box' });
        app.root.addChild(entity);

        expect(entity.render.meshInstances).to.have.lengthOf(1);
    });

    it('is not installed when not listed', function () {
        recreateApp({});

        expect(hasFeature(app.graphicsDevice, FEATURE_RENDER)).to.equal(false);
        expect(app.systems.render).to.equal(undefined);
        expect(app.loader.getHandler('render')).to.equal(undefined);
    });

    it('names the feature when a render component is added or a render asset loaded without it', function () {
        recreateApp({});
        const error = sinon.stub(Debug, 'error');
        const errorOnce = sinon.stub(Debug, 'errorOnce');

        new Entity('Box').addComponent('render');
        app.loader.load('mesh.json', 'render', () => {});

        expect(error.calledWithMatch('Add featureRender to AppOptions#features')).to.equal(true);
        expect(errorOnce.calledWithMatch('Add featureRender to AppOptions#features')).to.equal(true);
    });

    it('asserts when the render system or handler is listed instead', function () {
        app.destroy();
        const assert = sinon.stub(Debug, 'assert');

        app = createApp({ appOptions: { features: [], componentSystems: [RenderComponentSystem], resourceHandlers: [RenderHandler] } });

        const failed = failedAsserts(assert);
        expect(failed).to.include('The render component system is installed by featureRender. Add it to AppOptions#features instead of listing the system in AppOptions#componentSystems.');
        expect(failed).to.include('The render handler is installed by featureRender. Add it to AppOptions#features instead of listing the handler in AppOptions#resourceHandlers.');
    });
});
