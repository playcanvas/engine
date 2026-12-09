import { expect } from 'chai';

import { AppBase } from '../../src/framework/app-base.js';
import { AppOptions } from '../../src/framework/app-options.js';
import { BinaryHandler } from '../../src/framework/handlers/binary.js';
import { CssHandler } from '../../src/framework/handlers/css.js';
import { ResourceHandler } from '../../src/framework/handlers/handler.js';
import { HtmlHandler } from '../../src/framework/handlers/html.js';
import { JsonHandler } from '../../src/framework/handlers/json.js';
import { ShaderHandler } from '../../src/framework/handlers/shader.js';
import { TextHandler } from '../../src/framework/handlers/text.js';
import { createGraphicsDevice } from '../device.mjs';
import { jsdomSetup, jsdomTeardown } from '../jsdom.mjs';

describe('Core resource handlers', function () {

    let app;

    // an application with only the given options
    const createMinimalApp = (options = {}) => {
        const canvas = document.createElement('canvas');
        const appOptions = new AppOptions();
        appOptions.graphicsDevice = createGraphicsDevice(canvas);
        Object.assign(appOptions, options);

        const minimal = new AppBase(canvas);
        minimal.init(appOptions);
        return minimal;
    };

    beforeEach(function () {
        jsdomSetup();
    });

    afterEach(function () {
        app?.destroy();
        app = null;
        jsdomTeardown();
    });

    it('every application has the handlers of plain data assets', function () {
        app = createMinimalApp();

        expect(app.loader.getHandler('json')).to.be.an.instanceof(JsonHandler);
        expect(app.loader.getHandler('text')).to.be.an.instanceof(TextHandler);
        expect(app.loader.getHandler('binary')).to.be.an.instanceof(BinaryHandler);
        expect(app.loader.getHandler('html')).to.be.an.instanceof(HtmlHandler);
        expect(app.loader.getHandler('css')).to.be.an.instanceof(CssHandler);
        expect(app.loader.getHandler('shader')).to.be.an.instanceof(ShaderHandler);
    });

    it('a listed handler of the same asset type replaces the core one', function () {
        class MyJsonHandler extends ResourceHandler {
            constructor(appBase) {
                super(appBase, 'json');
            }
        }
        app = createMinimalApp({ resourceHandlers: [MyJsonHandler] });

        expect(app.loader.getHandler('json')).to.be.an.instanceof(MyJsonHandler);
        expect(app.loader.getHandler('text')).to.be.an.instanceof(TextHandler);
    });
});
