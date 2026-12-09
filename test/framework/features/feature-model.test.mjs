import { expect } from 'chai';
import sinon from 'sinon';

import { Debug } from '../../../src/core/debug.js';
import { ModelComponentSystem } from '../../../src/framework/components/model/system.js';
import { Entity } from '../../../src/framework/entity.js';
import { FEATURE_MODEL } from '../../../src/framework/features/constants.js';
import { featureModel } from '../../../src/framework/features/feature-model.js';
import { ModelHandler } from '../../../src/framework/handlers/model.js';
import { hasFeature } from '../../../src/scene/features/constants.js';
import { createApp } from '../../app.mjs';
import { jsdomSetup, jsdomTeardown } from '../../jsdom.mjs';

describe('Model feature', function () {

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

    it('brings the model component system and the model handler', function () {
        recreateApp({ features: [featureModel] });

        expect(hasFeature(app.graphicsDevice, FEATURE_MODEL)).to.equal(true);
        expect(app.systems.model).to.be.an.instanceof(ModelComponentSystem);
        expect(app.loader.getHandler('model')).to.be.an.instanceof(ModelHandler);
    });

    it('creates model components with the feature', function () {
        recreateApp({ features: [featureModel] });

        const entity = new Entity('Box', app);
        entity.addComponent('model', { type: 'box' });
        app.root.addChild(entity);

        expect(entity.model.meshInstances.length).to.equal(1);
    });

    it('is not installed when not listed', function () {
        recreateApp({});

        expect(hasFeature(app.graphicsDevice, FEATURE_MODEL)).to.equal(false);
        expect(app.systems.model).to.equal(undefined);
        expect(app.loader.getHandler('model')).to.equal(undefined);
    });

    it('names the feature when a model component is added without it', function () {
        recreateApp({});
        const error = sinon.stub(Debug, 'error');

        new Entity('Box').addComponent('model');

        expect(error.calledWithMatch('Add featureModel to AppOptions#features')).to.equal(true);
    });

    it('asserts when the model system or handler is listed instead', function () {
        app.destroy();
        const assert = sinon.stub(Debug, 'assert');

        app = createApp({ appOptions: { features: [], componentSystems: [ModelComponentSystem], resourceHandlers: [ModelHandler] } });

        const failed = failedAsserts(assert);
        expect(failed).to.include('The model component system is installed by featureModel. Add it to AppOptions#features instead of listing the system in AppOptions#componentSystems.');
        expect(failed).to.include('The model handler is installed by featureModel. Add it to AppOptions#features instead of listing the handler in AppOptions#resourceHandlers.');
    });
});
