import { expect } from 'chai';

import { AppBase } from '../../../src/framework/app-base.js';
import { AppOptions } from '../../../src/framework/app-options.js';
import { featureGltfBasic } from '../../../src/framework/features/feature-gltf-basic.js';
import { featureGsplat } from '../../../src/framework/features/feature-gsplat.js';
import { GltfHandler } from '../../../src/framework/handlers/gltf.js';
import {
    getGlbResourceExtensions,
    registerGlbResourceExtension,
    unregisterGlbResourceExtension
} from '../../../src/framework/parsers/glb-resource-extension.js';
import { createApp } from '../../app.mjs';
import { createGraphicsDevice } from '../../device.mjs';
import { jsdomSetup, jsdomTeardown } from '../../jsdom.mjs';

describe('GltfHandler', function () {

    let app;

    beforeEach(function () {
        jsdomSetup();
        app = createApp();
    });

    afterEach(function () {
        app?.destroy();
        app = null;
        jsdomTeardown();
    });

    it('is registered for the gltf type, and the container type, its older name', function () {
        const handler = app.loader.getHandler('gltf');
        expect(handler).to.be.an.instanceof(GltfHandler);
        expect(handler.handlerType).to.equal('gltf');
        expect(app.loader.getHandler('container')).to.equal(handler);
    });

    it('loads glTF files itself, without parsers', function () {
        expect(app.loader.getHandler('gltf').parsers).to.have.lengthOf(0);
    });

    it('registers and unregisters glTF resource extensions with the resource loader', function () {
        const initialExtensions = getGlbResourceExtensions(app.loader);
        const extension = {
            name: 'TEST_extension',
            resourceName: 'testResources',
            createResources: () => []
        };

        registerGlbResourceExtension(app.loader, extension);
        expect(getGlbResourceExtensions(app.loader)).to.deep.equal([...initialExtensions, extension]);

        unregisterGlbResourceExtension(app.loader, extension.name);
        expect(getGlbResourceExtensions(app.loader)).to.deep.equal(initialExtensions);
    });

    it('returns no glTF resource extensions for a handler not added to a loader', function () {
        expect(getGlbResourceExtensions(undefined)).to.deep.equal([]);
    });

    it('registers the Gaussian splatting extension when AppBase installs the gsplat feature', function () {
        const canvas = document.createElement('canvas');
        const options = new AppOptions();
        options.graphicsDevice = createGraphicsDevice(canvas);
        options.features = [featureGltfBasic, featureGsplat];

        const appBase = new AppBase(canvas);
        appBase.init(options);

        const loader = appBase.loader;
        try {
            expect(getGlbResourceExtensions(loader).map(extension => extension.name)).to.include('KHR_gaussian_splatting');
        } finally {
            appBase.destroy();
        }
        expect(getGlbResourceExtensions(loader)).to.be.empty;
    });

    it('registers glTF resource extensions without the glTF handler, for one added later', function () {
        const canvas = document.createElement('canvas');
        const options = new AppOptions();
        options.graphicsDevice = createGraphicsDevice(canvas);
        options.features = [featureGsplat];

        const appBase = new AppBase(canvas);
        appBase.init(options);

        try {
            const handler = new GltfHandler(appBase);
            appBase.loader.addHandler('gltf', handler);

            expect(getGlbResourceExtensions(handler._loader).map(extension => extension.name)).to.include('KHR_gaussian_splatting');
        } finally {
            appBase.destroy();
        }
    });
});
