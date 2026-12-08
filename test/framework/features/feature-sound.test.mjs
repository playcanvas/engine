import { expect } from 'chai';
import sinon from 'sinon';

import { Debug } from '../../../src/core/debug.js';
import { AudioListenerComponentSystem } from '../../../src/framework/components/audio-listener/system.js';
import { SoundComponentSystem } from '../../../src/framework/components/sound/system.js';
import { Entity } from '../../../src/framework/entity.js';
import { FEATURE_SOUND } from '../../../src/framework/features/constants.js';
import { featureSound } from '../../../src/framework/features/feature-sound.js';
import { AudioHandler } from '../../../src/framework/handlers/audio.js';
import { SoundManager } from '../../../src/platform/sound/manager.js';
import { hasFeature } from '../../../src/scene/features/constants.js';
import { createApp } from '../../app.mjs';
import { jsdomSetup, jsdomTeardown } from '../../jsdom.mjs';

describe('Sound feature', function () {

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

    it('creates the sound manager, the audio handler and the sound component systems', function () {
        recreateApp({ features: [featureSound] });

        expect(hasFeature(app.graphicsDevice, FEATURE_SOUND)).to.equal(true);
        expect(app.soundManager).to.be.an.instanceof(SoundManager);
        expect(app.loader.getHandler('audio')).to.be.an.instanceof(AudioHandler);
        expect(app.systems.sound).to.be.an.instanceof(SoundComponentSystem);
        expect(app.systems.audiolistener).to.be.an.instanceof(AudioListenerComponentSystem);
        expect(app.systems.sound.manager).to.equal(app.soundManager);
        expect(app.loader.getHandler('audio').manager).to.equal(app.soundManager);
    });

    it('is not installed when not listed', function () {
        recreateApp({});

        expect(hasFeature(app.graphicsDevice, FEATURE_SOUND)).to.equal(false);
        expect(app.soundManager).to.equal(null);
        expect(app.loader.getHandler('audio')).to.equal(undefined);
        expect(app.systems.sound).to.equal(undefined);
    });

    it('names the feature when a sound component is added without it', function () {
        recreateApp({});
        const error = sinon.stub(Debug, 'error');

        new Entity('Sound').addComponent('sound');

        expect(error.calledWithMatch('Add featureSound to AppOptions#features')).to.equal(true);
    });

    it('asserts when a sound component system or the audio handler is listed instead', function () {
        app.destroy();
        const assert = sinon.stub(Debug, 'assert');

        app = createApp({ appOptions: { features: [], componentSystems: [SoundComponentSystem], resourceHandlers: [AudioHandler] } });

        const failed = failedAsserts(assert);
        expect(failed).to.include('The sound component system is installed by featureSound. Add it to AppOptions#features instead of listing the system in AppOptions#componentSystems.');
        expect(failed).to.include('The audio handler is installed by featureSound. Add it to AppOptions#features instead of listing the handler in AppOptions#resourceHandlers.');
    });

    it('the soundManager option is removed', function () {
        app.destroy();
        const removed = sinon.stub(Debug, 'removed');
        const manager = new SoundManager();

        app = createApp({ appOptions: { features: [], soundManager: manager } });

        expect(app.soundManager).to.equal(null);
        expect(removed.calledWithMatch('AppOptions#soundManager is removed')).to.equal(true);
        manager.destroy();
    });
});
