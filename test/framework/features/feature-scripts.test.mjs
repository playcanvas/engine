import { expect } from 'chai';
import sinon from 'sinon';

import { Debug } from '../../../src/core/debug.js';
import { ScriptComponentSystem } from '../../../src/framework/components/script/system.js';
import { Entity } from '../../../src/framework/entity.js';
import { FEATURE_SCRIPTS } from '../../../src/framework/features/constants.js';
import { featureScripts } from '../../../src/framework/features/feature-scripts.js';
import { ScriptHandler } from '../../../src/framework/handlers/script.js';
import { createScript } from '../../../src/framework/script/script-create.js';
import { ScriptRegistry } from '../../../src/framework/script/script-registry.js';
import { hasFeature } from '../../../src/scene/features/constants.js';
import { createApp } from '../../app.mjs';
import { jsdomSetup, jsdomTeardown } from '../../jsdom.mjs';

describe('Scripts feature', function () {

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

    it('creates the script registry, the script handler and the script component system', function () {
        recreateApp({ features: [featureScripts] });

        expect(hasFeature(app.graphicsDevice, FEATURE_SCRIPTS)).to.equal(true);
        expect(app.scripts).to.be.an.instanceof(ScriptRegistry);
        expect(app.loader.getHandler('script')).to.be.an.instanceof(ScriptHandler);
        expect(app.systems.script).to.be.an.instanceof(ScriptComponentSystem);
    });

    it('runs scripts with the feature', function () {
        recreateApp({ features: [featureScripts] });
        const Rotator = createScript('rotator', app);
        const initialize = sinon.spy();
        Rotator.prototype.initialize = initialize;

        const entity = new Entity('Entity', app);
        entity.addComponent('script');
        entity.script.create('rotator');
        app.root.addChild(entity);
        app.start();

        expect(app.scripts.get('rotator')).to.equal(Rotator);
        expect(initialize.calledOnce).to.equal(true);
    });

    it('is not installed when not listed', function () {
        recreateApp({});

        expect(hasFeature(app.graphicsDevice, FEATURE_SCRIPTS)).to.equal(false);
        expect(app._scripts).to.equal(null);
        expect(app.loader.getHandler('script')).to.equal(undefined);
        expect(app.systems.script).to.equal(undefined);
    });

    it('asserts when the script registry is used without the feature', function () {
        recreateApp({});
        const assert = sinon.stub(Debug, 'assert');

        expect(app.scripts).to.equal(null);
        expect(failedAsserts(assert)).to.include('AppBase#scripts needs featureScripts, listed in AppOptions#features.');
    });

    it('asserts when a script is created without the feature', function () {
        recreateApp({});
        const assert = sinon.stub(Debug, 'assert');

        createScript('lonely', app);

        expect(failedAsserts(assert)).to.include('Script \'lonely\' cannot be registered, as scripts need featureScripts, listed in AppOptions#features.');
    });

    it('names the feature when a script component is added without it', function () {
        recreateApp({});
        const error = sinon.stub(Debug, 'error');

        new Entity('Entity').addComponent('script');

        expect(error.calledWithMatch('Add featureScripts to AppOptions#features')).to.equal(true);
    });

    it('asserts when the script system or handler is listed instead', function () {
        app.destroy();
        const assert = sinon.stub(Debug, 'assert');

        app = createApp({ appOptions: { features: [], componentSystems: [ScriptComponentSystem], resourceHandlers: [ScriptHandler] } });

        const failed = failedAsserts(assert);
        expect(failed).to.include('The script component system is installed by featureScripts. Add it to AppOptions#features instead of listing the system in AppOptions#componentSystems.');
        expect(failed).to.include('The script handler is installed by featureScripts. Add it to AppOptions#features instead of listing the handler in AppOptions#resourceHandlers.');
    });

    it('asserts when code libraries are loaded without the feature', function () {
        recreateApp({});
        const assert = sinon.stub(Debug, 'assert');
        sinon.stub(app.loader, 'load');

        app._loadLibraries(['library.js'], () => {});

        expect(failedAsserts(assert)).to.include('The code libraries of the application load as scripts, which needs featureScripts, listed in AppOptions#features.');
    });
});
