import { readFileSync } from 'node:fs';

import { expect } from 'chai';
import sinon from 'sinon';

import { Debug } from '../../../src/core/debug.js';
import { FEATURE_PROJECT_ASSETS } from '../../../src/framework/features/constants.js';
import { featureLights } from '../../../src/framework/features/feature-lights.js';
import { featureModel } from '../../../src/framework/features/feature-model.js';
import { featureProjectAssets } from '../../../src/framework/features/feature-project-assets.js';
import { FolderHandler } from '../../../src/framework/handlers/folder.js';
import { HierarchyHandler } from '../../../src/framework/handlers/hierarchy.js';
import { MaterialHandler } from '../../../src/framework/handlers/material.js';
import { SceneHandler } from '../../../src/framework/handlers/scene.js';
import { TemplateHandler } from '../../../src/framework/handlers/template.js';
import { hasFeature } from '../../../src/scene/features/constants.js';
import { createApp } from '../../app.mjs';
import { jsdomSetup, jsdomTeardown } from '../../jsdom.mjs';

describe('Project assets feature', function () {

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

    it('brings the handlers of scenes, templates, materials and folders', function () {
        recreateApp({ features: [featureProjectAssets] });

        expect(hasFeature(app.graphicsDevice, FEATURE_PROJECT_ASSETS)).to.equal(true);
        expect(app.loader.getHandler('scene')).to.be.an.instanceof(SceneHandler);
        expect(app.loader.getHandler('hierarchy')).to.be.an.instanceof(HierarchyHandler);
        expect(app.loader.getHandler('template')).to.be.an.instanceof(TemplateHandler);
        expect(app.loader.getHandler('material')).to.be.an.instanceof(MaterialHandler);
        expect(app.loader.getHandler('folder')).to.be.an.instanceof(FolderHandler);
    });

    it('opens a scene hierarchy without featureScripts', function () {
        recreateApp({ features: [featureProjectAssets, featureLights, featureModel] });
        const data = JSON.parse(readFileSync('test/assets/scene.json', 'utf8'));

        const root = app.loader.getHandler('hierarchy').open('scene.json', data);

        expect(root.name).to.equal('Root');
        expect(app.systems.script).to.equal(undefined);
        root.destroy();
    });

    it('is not installed when not listed', function () {
        recreateApp({});

        expect(hasFeature(app.graphicsDevice, FEATURE_PROJECT_ASSETS)).to.equal(false);
        for (const type of ['scene', 'hierarchy', 'template', 'material', 'folder']) {
            expect(app.loader.getHandler(type), type).to.equal(undefined);
        }
    });

    it('names the feature when a project asset or a scene is loaded without it', function () {
        recreateApp({});
        const errorOnce = sinon.stub(Debug, 'errorOnce');
        const assert = sinon.stub(Debug, 'assert');

        app.loader.load('material.json', 'material', () => {});
        expect(() => app.scenes.loadScene('scene.json', () => {})).to.throw();

        expect(errorOnce.calledWithMatch('Add featureProjectAssets to AppOptions#features')).to.equal(true);
        expect(failedAsserts(assert)).to.include('Loading scenes needs featureProjectAssets, listed in AppOptions#features.');
    });

    it('asserts when a project asset handler is listed instead', function () {
        app.destroy();
        const assert = sinon.stub(Debug, 'assert');

        app = createApp({ appOptions: { features: [], resourceHandlers: [MaterialHandler] } });

        expect(failedAsserts(assert)).to.include('The material handler is installed by featureProjectAssets. Add it to AppOptions#features instead of listing the handler in AppOptions#resourceHandlers.');
    });
});
