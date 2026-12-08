import { expect } from 'chai';
import sinon from 'sinon';

import { Debug } from '../../../src/core/debug.js';
import { ButtonComponentSystem } from '../../../src/framework/components/button/system.js';
import { ElementComponentSystem } from '../../../src/framework/components/element/system.js';
import { LayoutChildComponentSystem } from '../../../src/framework/components/layout-child/system.js';
import { LayoutGroupComponentSystem } from '../../../src/framework/components/layout-group/system.js';
import { ScreenComponentSystem } from '../../../src/framework/components/screen/system.js';
import { ScrollViewComponentSystem } from '../../../src/framework/components/scroll-view/system.js';
import { ScrollbarComponentSystem } from '../../../src/framework/components/scrollbar/system.js';
import { Entity } from '../../../src/framework/entity.js';
import { FEATURE_UI } from '../../../src/framework/features/constants.js';
import { featureUi } from '../../../src/framework/features/feature-ui.js';
import { hasFeature } from '../../../src/scene/features/constants.js';
import { createApp } from '../../app.mjs';
import { jsdomSetup, jsdomTeardown } from '../../jsdom.mjs';

describe('UI feature', function () {

    let app;

    // the UI component systems, by the type of their components
    const uiSystems = {
        element: ElementComponentSystem,
        screen: ScreenComponentSystem,
        button: ButtonComponentSystem,
        layoutgroup: LayoutGroupComponentSystem,
        layoutchild: LayoutChildComponentSystem,
        scrollview: ScrollViewComponentSystem,
        scrollbar: ScrollbarComponentSystem
    };

    // an application with the given features only
    const recreateApp = (features) => {
        app.destroy();
        app = createApp({ appOptions: { features } });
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

    it('brings the UI component systems', function () {
        recreateApp([featureUi]);

        expect(hasFeature(app.graphicsDevice, FEATURE_UI)).to.equal(true);
        for (const [type, system] of Object.entries(uiSystems)) {
            expect(app.systems[type], type).to.be.an.instanceof(system);
        }
    });

    it('creates UI components with the feature', function () {
        recreateApp([featureUi]);

        const screen = new Entity('Screen');
        screen.addComponent('screen');
        const button = new Entity('Button');
        button.addComponent('element', { type: 'image' });
        button.addComponent('button');
        screen.addChild(button);
        app.root.addChild(screen);

        expect(button.element.screen).to.equal(screen);
        expect(button.button).to.not.equal(undefined);
    });

    it('is not installed when not listed', function () {
        recreateApp([]);

        expect(hasFeature(app.graphicsDevice, FEATURE_UI)).to.equal(false);
        for (const type of Object.keys(uiSystems)) {
            expect(app.systems[type], type).to.equal(undefined);
        }
    });

    it('names the feature when a UI component is added without it', function () {
        recreateApp([]);
        const error = sinon.stub(Debug, 'error');

        new Entity('Element').addComponent('element');

        expect(error.calledWithMatch('Add featureUi to AppOptions#features')).to.equal(true);
    });

    it('asserts when a UI component system is listed instead of the feature', function () {
        app.destroy();
        const assert = sinon.stub(Debug, 'assert');

        app = createApp({ appOptions: { features: [], componentSystems: [ElementComponentSystem] } });

        expect(failedAsserts(assert)).to.include('The element component system is installed by featureUi. Add it to AppOptions#features instead of listing the system in AppOptions#componentSystems.');
    });
});
