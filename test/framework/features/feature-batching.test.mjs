import { expect } from 'chai';
import sinon from 'sinon';

import { Debug } from '../../../src/core/debug.js';
import { FEATURE_BATCHING } from '../../../src/framework/features/constants.js';
import { featureBatching } from '../../../src/framework/features/feature-batching.js';
import { BatchManager } from '../../../src/scene/batching/batch-manager.js';
import { hasFeature } from '../../../src/scene/features/constants.js';
import { createApp } from '../../app.mjs';
import { jsdomSetup, jsdomTeardown } from '../../jsdom.mjs';

describe('Batching feature', function () {

    let app;

    // an application without the batching feature
    const createAppWithoutBatching = () => {
        app.destroy();
        app = createApp({ appOptions: { features: [] } });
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

    it('creates the batch manager when listed in the features of the application', function () {
        expect(hasFeature(app.graphicsDevice, FEATURE_BATCHING)).to.equal(true);
        expect(app.batcher).to.be.an.instanceof(BatchManager);
    });

    it('creates the batch manager with only this feature listed', function () {
        app.destroy();
        app = createApp({ appOptions: { features: [featureBatching] } });

        expect(app.batcher).to.be.an.instanceof(BatchManager);
    });

    it('generates the batches on the first frame', function () {
        const generate = sinon.spy(app.batcher, 'generate');

        app.fire('prerender');
        app.fire('prerender');

        expect(generate.calledOnce).to.equal(true);
    });

    it('is not installed when not listed', function () {
        createAppWithoutBatching();

        expect(hasFeature(app.graphicsDevice, FEATURE_BATCHING)).to.equal(false);
        expect(app._batcher).to.equal(null);
    });

    it('asserts when the batch manager is used without the feature', function () {
        createAppWithoutBatching();
        const assert = sinon.stub(Debug, 'assert');

        expect(app.batcher).to.equal(null);
        expect(failedAsserts(assert)).to.include('AppBase#batcher needs featureBatching, listed in AppOptions#features.');
    });

    it('accepts application properties without batch groups when the feature is not installed', function () {
        createAppWithoutBatching();
        const assert = sinon.stub(Debug, 'assert');

        app._parseApplicationProperties({ batchGroups: [], libraries: [] }, () => {});

        expect(failedAsserts(assert)).to.not.include('AppBase#batcher needs featureBatching, listed in AppOptions#features.');
    });

    it('asserts when the application properties list batch groups without the feature', function () {
        createAppWithoutBatching();
        const assert = sinon.stub(Debug, 'assert');

        app._parseApplicationProperties({ batchGroups: [{ id: 1, name: 'Group', dynamic: false, maxAabbSize: 100 }], libraries: [] }, () => {});

        expect(failedAsserts(assert)).to.include('AppBase#batcher needs featureBatching, listed in AppOptions#features.');
    });

    it('the batchManager option is removed', function () {
        app.destroy();
        const removed = sinon.stub(Debug, 'removed');

        app = createApp({ appOptions: { features: [], batchManager: BatchManager } });

        expect(app._batcher).to.equal(null);
        expect(removed.calledWithMatch('AppOptions#batchManager is removed')).to.equal(true);
    });
});
