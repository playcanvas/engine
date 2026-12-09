import { expect } from 'chai';
import sinon from 'sinon';

import { Debug } from '../../../src/core/debug.js';
import { ZoneComponentSystem } from '../../../src/framework/components/zone/system.js';
import { Entity } from '../../../src/framework/entity.js';
import { FEATURE_ZONE } from '../../../src/framework/features/constants.js';
import { featureZone } from '../../../src/framework/features/feature-zone.js';
import { hasFeature } from '../../../src/scene/features/constants.js';
import { createApp } from '../../app.mjs';
import { jsdomSetup, jsdomTeardown } from '../../jsdom.mjs';

describe('Zone feature', function () {

    let app;

    // an application with the given options only
    const recreateApp = (appOptions) => {
        app.destroy();
        app = createApp({ appOptions: { features: [], ...appOptions } });
    };

    beforeEach(function () {
        jsdomSetup();
        app = createApp();
    });

    afterEach(function () {
        sinon.restore();
        app.destroy();
        jsdomTeardown();
    });

    it('brings the zone component system', function () {
        recreateApp({ features: [featureZone] });

        expect(hasFeature(app.graphicsDevice, FEATURE_ZONE)).to.equal(true);
        expect(app.systems.zone).to.be.an.instanceof(ZoneComponentSystem);

        const entity = new Entity('Zone', app);
        entity.addComponent('zone', { size: [2, 3, 4] });
        expect(entity.zone.size.toString()).to.equal('[2, 3, 4]');
    });

    it('is not installed when not listed', function () {
        recreateApp({});

        expect(hasFeature(app.graphicsDevice, FEATURE_ZONE)).to.equal(false);
        expect(app.systems.zone).to.equal(undefined);
    });

    it('names the feature when a zone component is added without it', function () {
        recreateApp({});
        const error = sinon.stub(Debug, 'error');

        new Entity('Zone').addComponent('zone');

        expect(error.calledWithMatch('Add featureZone to AppOptions#features')).to.equal(true);
    });

    it('asserts when the zone system is listed instead', function () {
        app.destroy();
        const assert = sinon.stub(Debug, 'assert');

        app = createApp({ appOptions: { features: [], componentSystems: [ZoneComponentSystem] } });

        const failed = assert.getCalls().filter(call => !call.args[0]).map(call => call.args[1]);
        expect(failed).to.include('The zone component system is installed by featureZone. Add it to AppOptions#features instead of listing the system in AppOptions#componentSystems.');
    });
});
