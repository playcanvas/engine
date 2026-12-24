import { expect } from 'chai';
import { restore, stub } from 'sinon';

import { CameraFrame } from '../../../src/extras/render-passes/camera-frame.js';
import { SSAOTYPE_COMBINE, SSAOTYPE_LIGHTING } from '../../../src/extras/render-passes/constants.js';
import { RenderPassPrepass } from '../../../src/extras/render-passes/render-pass-prepass.js';
import { Entity } from '../../../src/framework/entity.js';
import { createApp } from '../../app.mjs';
import { jsdomSetup, jsdomTeardown } from '../../jsdom.mjs';

describe('CameraFrame reverse-Z SSAO', function () {
    for (const samples of [1, 4]) {
        for (const type of [SSAOTYPE_COMBINE, SSAOTYPE_LIGHTING]) {
            it(`uses the camera depth convention for ${type} SSAO with ${samples} sample(s)`, function () {
                jsdomSetup();
                const app = createApp();
                let frame;
                try {
                    if (!app.graphicsDevice.supportsReverseZ) {
                        this.skip();
                    }

                    const entity = new Entity('Camera');
                    entity.addComponent('camera');
                    app.root.addChild(entity);

                    frame = new CameraFrame(app, entity.camera);
                    frame.rendering.samples = samples;
                    frame.ssao.type = type;
                    frame.update();

                    // Check the device state during the depth draw, not only the camera setting.
                    const actual = [];
                    const execute = RenderPassPrepass.prototype.execute;
                    stub(RenderPassPrepass.prototype, 'execute').callsFake(function () {
                        actual.push(this.device.reverseZ);
                        execute.call(this);
                    });

                    for (const reverseZ of [false, true, false]) {
                        entity.camera.reverseZ = reverseZ;
                        app.render();
                    }

                    // Single-sampled combine reads depth from the main pass (MRT).
                    const expected = samples === 1 && type === SSAOTYPE_COMBINE ? [] : [false, true, false];
                    expect(actual).to.deep.equal(expected);
                } finally {
                    restore();
                    frame?.destroy();
                    app.destroy();
                    jsdomTeardown();
                }
            });
        }
    }
});
