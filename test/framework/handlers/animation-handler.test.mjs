import { expect } from 'chai';
import { restore, stub } from 'sinon';

import { Debug } from '../../../src/core/debug.js';
import { Asset } from '../../../src/framework/asset/asset.js';
import { glbAnimations } from '../../../src/framework/parsers/glb/animations.js';
import { khrDracoMeshCompression } from '../../../src/framework/parsers/glb/extensions/khr-draco-mesh-compression.js';
import { meshoptCompression } from '../../../src/framework/parsers/glb/extensions/meshopt-compression.js';
import { GlbAnimationParser } from '../../../src/framework/parsers/glb-animation.js';
import { GlbParser } from '../../../src/framework/parsers/glb-parser.js';
import { Texture } from '../../../src/platform/graphics/texture.js';
import { createApp } from '../../app.mjs';
import { jsdomSetup, jsdomTeardown } from '../../jsdom.mjs';

describe('AnimationHandler (parser selection)', function () {

    let app;

    beforeEach(function () {
        jsdomSetup();
        app = createApp();
    });

    afterEach(function () {
        restore();
        app?.destroy();
        app = null;
        jsdomTeardown();
    });

    const select = (handler, url) => handler._selectParser(handler._makeContext({ load: url, original: url }));

    const removedMessages = errorStub => errorStub.args
    .map(args => String(args[0]))
    .filter(m => m.startsWith('REMOVED:') && m.includes('JSON animation format'));

    it('routes .glb to the glb animation parser', function () {
        const handler = app.loader.getHandler('animation');
        expect(select(handler, 'walk.glb')).to.be.an.instanceof(GlbAnimationParser);
    });

    it('has no parser for non-glb resources (the legacy JSON format was removed)', function () {
        const handler = app.loader.getHandler('animation');
        expect(select(handler, 'walk.json')).to.equal(null);
        expect(select(handler, 'walk.anim')).to.equal(null);
    });

    it('loads a glb animation through the glb parser', function (done) {
        const asset = new Asset('cube.animation.glb', 'animation', {
            url: '/test/assets/cube/cube.animation.glb'
        });
        asset.once('load', () => {
            // the glb parsed into a playable animation resource
            expect(asset.resource).to.exist;
            done();
        });
        asset.once('error', err => done(new Error(err)));
        app.assets.add(asset);
        app.assets.load(asset);
    });

    it('fails to load a json animation and reports the removed format', function (done) {
        Debug._loggedMessages.clear();
        const errorStub = stub(console, 'error');
        const asset = new Asset('walk.json', 'animation', {
            url: '/test/assets/walk.json'
        });
        asset.once('load', () => done(new Error('a json animation should not load')));
        asset.once('error', () => {
            expect(removedMessages(errorStub)).to.have.lengthOf(1);
            done();
        });
        app.assets.add(asset);
        app.assets.load(asset);
    });

    it('uses a user-registered parser for non-glb resources, without reporting the removed format', function (done) {
        Debug._loggedMessages.clear();
        const errorStub = stub(console, 'error');
        const resource = {};
        app.loader.getHandler('animation').addParser({
            canParse: context => context.ext === 'json',
            load: (url, callback) => callback(null, resource)
        });

        const asset = new Asset('walk.json', 'animation', {
            url: '/test/assets/walk.json'
        });
        asset.once('load', () => {
            expect(asset.resource).to.equal(resource);
            expect(removedMessages(errorStub)).to.have.lengthOf(0);
            done();
        });
        asset.once('error', err => done(new Error(err)));
        app.assets.add(asset);
        app.assets.load(asset);
    });

    it('parses a glb animation without creating its meshes, keeping the options of the asset', function (done) {
        // the glb data is handed over as asset contents, so nothing is fetched
        stub(GlbParser, 'parse').callsFake((filename, urlBase, data, device, registry, options, extensions) => {
            expect(options.skipMeshes).to.equal(true);
            expect(options.morphPreserveData).to.equal(true);
            // with the glTF animations, and the meshopt extension, which decodes compressed
            // animation data, but not the Draco one, as the meshes are not created
            expect(extensions).to.include(glbAnimations);
            expect(extensions).to.include(meshoptCompression);
            expect(extensions).to.not.include(khrDracoMeshCompression);
            done();
        });

        const asset = new Asset('walk.glb', 'animation', { url: 'walk.glb', contents: new ArrayBuffer(8) }, null, { morphPreserveData: true });
        app.loader.getHandler('animation').load({ load: 'walk.glb', original: 'walk.glb' }, () => {}, asset);
    });

    it('loads the animation of a glb with a skinned mesh, whose meshes are not created', function (done) {
        // the textures of the glb are supplied as ready texture assets, as the test environment
        // cannot decode its images
        const textureAsset = new Asset('texture', 'texture', { url: 'texture.png' });
        textureAsset.resource = new Texture(app.graphicsDevice, { width: 4, height: 4 });
        textureAsset.loaded = true;

        const asset = new Asset('idle.glb', 'animation', {
            url: '/examples/assets/animations/bitmoji/idle.glb'
        }, null, {
            image: {
                processAsync: (gltfImage, callback) => callback(null, textureAsset)
            }
        });
        asset.once('load', () => {
            expect(asset.resource.curves.length).to.be.greaterThan(0);
            done();
        });
        asset.once('error', err => done(new Error(err)));
        app.assets.add(asset);
        app.assets.load(asset);
    });
});
