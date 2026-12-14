import { readFileSync } from 'node:fs';

import { expect } from 'chai';

import { CameraFrameEffect } from '../../src/extras/render-passes/camera-frame-effect.js';
import { Entity } from '../../src/framework/entity.js';
import { Script } from '../../src/framework/script/script.js';
import { createApp } from '../app.mjs';
import { jsdomSetup, jsdomTeardown } from '../jsdom.mjs';

/**
 * Loads a script from `scripts/esm` with some of its imports replaced, as a data URL.
 *
 * @param {string} path - The path of the script in `scripts/esm`.
 * @param {Object<string, string>} imports - The URL to import in place of each module specifier.
 * @returns {string} The data URL of the script.
 */
const scriptUrl = (path, imports) => {
    let source = readFileSync(new URL(`../../scripts/esm/${path}`, import.meta.url), 'utf8');
    for (const [specifier, url] of Object.entries(imports)) {
        source = source.replaceAll(`from '${specifier}'`, `from '${url}'`);
    }

    // base64 has no quotes, so the URL can be quoted in the source of another script
    return `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`;
};

// the scripts import the engine as 'playcanvas', so load them against the engine's source. A data
// URL cannot resolve the relative import of the cameraFrame script, so the effect script imports
// the copy of it the tests use
const engineUrl = new URL('../../src/index.js', import.meta.url).href;
const cameraFrameUrl = scriptUrl('camera-frame.mjs', { 'playcanvas': engineUrl });
const { CameraFrame: CameraFrameScript } = await import(cameraFrameUrl);
const { CameraFrameEffectScript } = await import(scriptUrl('camera-frame-effect.mjs', {
    'playcanvas': engineUrl,
    './camera-frame.mjs': cameraFrameUrl
}));

/**
 * An effect recording its intensity each time the camera frame applies it.
 */
class ProbeEffect extends CameraFrameEffect {
    intensity = 0;

    /** @type {number[]} */
    applied = [];

    constructor(device) {
        super(device, 'probe');
    }

    update() {
        this.applied.push(this.intensity);
    }
}

class ProbeEffectScript extends CameraFrameEffectScript {
    static scriptName = 'probeEffect';

    intensity = 0.5;

    createEffect(device) {
        return new ProbeEffect(device);
    }

    updateEffect(effect) {
        effect.intensity = this.intensity;
    }
}

describe('CameraFrameEffectScript', function () {

    /** @type {import('../../src/framework/application.js').Application} */
    let app;

    /** @type {Entity} */
    let camera;

    beforeEach(function () {
        jsdomSetup();
        app = createApp();
        camera = new Entity('Camera', app);
        camera.addComponent('camera');
        camera.addComponent('script');
        app.root.addChild(camera);
    });

    afterEach(function () {
        app.destroy();
        jsdomTeardown();
    });

    // creates the scripts the way the scene creates them as it loads: they initialize together, as
    // the application starts
    function load(...scriptTypes) {
        const scripts = scriptTypes.map(scriptType => camera.script.create(scriptType, { preloading: true }));
        app.systems.fire('initialize', app.root);
        app.systems.fire('postInitialize', app.root);
        return scripts;
    }

    // runs the update of a frame as the application does: the scripts update, then the cameraFrame
    // script applies the camera frame on framerender, which applies the effects to the frame
    // rendered next
    function frame() {
        app.systems.fire('update', 1 / 60);
        app.systems.fire('postUpdate', 1 / 60);
        app.fire('framerender');
    }

    it('applies the effect to the first frame when the scene lists it after the cameraFrame script', function () {
        const [cameraFrame, script] = load(CameraFrameScript, ProbeEffectScript);

        frame();
        expect(script.effect.cameraFrame).to.equal(cameraFrame.engineCameraFrame);
        expect(script.effect.applied).to.deep.equal([0.5]);
    });

    it('applies the effect to the first frame when the scene lists it before the cameraFrame script', function () {
        const [script, cameraFrame] = load(ProbeEffectScript, CameraFrameScript);

        frame();
        expect(script.effect.cameraFrame).to.equal(cameraFrame.engineCameraFrame);
        expect(script.effect.applied).to.deep.equal([0.5]);
    });

    it('applies the effect to the next frame when created on a camera with a camera frame', function () {
        const [cameraFrame] = load(CameraFrameScript);
        frame();

        const script = camera.script.create(ProbeEffectScript);

        frame();
        expect(script.effect.cameraFrame).to.equal(cameraFrame.engineCameraFrame);
        expect(script.effect.applied).to.deep.equal([0.5]);
    });

    it('applies the effect to the next frame when the cameraFrame script is created after it', function () {
        const [script] = load(ProbeEffectScript);
        frame();
        expect(script.effect.cameraFrame).to.equal(null);

        const cameraFrame = camera.script.create(CameraFrameScript);

        frame();
        expect(script.effect.cameraFrame).to.equal(cameraFrame.engineCameraFrame);
        expect(script.effect.applied).to.deep.equal([0.5]);
    });

    it('applies the effect to the next frame when a cameraFrame script listed before it is enabled after it', function () {
        const cameraFrame = camera.script.create(CameraFrameScript, { enabled: false, preloading: true });
        const [script] = load(ProbeEffectScript);
        frame();

        cameraFrame.enabled = true;

        frame();
        expect(script.effect.cameraFrame).to.equal(cameraFrame.engineCameraFrame);
        expect(script.effect.applied).to.deep.equal([0.5]);
    });

    // a script of another entity changes the attribute of the effect script in its update, as
    // scripts animating the effect do
    function animate(script) {
        const animator = new Entity('Animator', app);
        animator.addComponent('script');
        app.root.addChild(animator);
        animator.script.create(class Animator extends Script {
            static scriptName = 'animator';

            update() {
                script.intensity = 0.75;
            }
        });
    }

    it('applies a change made in the update of another script to the same frame when listed after the cameraFrame script', function () {
        const [, script] = load(CameraFrameScript, ProbeEffectScript);
        frame();

        animate(script);
        frame();
        expect(script.effect.applied).to.deep.equal([0.5, 0.75]);
    });

    it('applies a change made in the update of another script to the same frame when listed before the cameraFrame script', function () {
        const [script] = load(ProbeEffectScript, CameraFrameScript);
        frame();

        animate(script);
        frame();
        expect(script.effect.applied).to.deep.equal([0.5, 0.75]);
    });

    it('does not apply the effects while the cameraFrame script is disabled', function () {
        const [cameraFrame, script] = load(CameraFrameScript, ProbeEffectScript);
        frame();

        cameraFrame.enabled = false;
        frame();
        expect(script.effect.applied).to.deep.equal([0.5]);
    });

    it('stops listening for framerender when the cameraFrame script is destroyed', function () {
        const [cameraFrame] = load(CameraFrameScript);
        frame();

        const listeners = () => app._callbacks.get('framerender')?.length ?? 0;
        const count = listeners();
        let applied = false;
        cameraFrame._applyFrame = () => {
            applied = true;
        };

        camera.script.destroy(CameraFrameScript.scriptName);
        frame();
        expect(listeners()).to.equal(count - 1);
        expect(applied).to.equal(false);
    });
});
