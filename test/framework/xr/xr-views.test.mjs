import { expect } from 'chai';
import { restore, stub } from 'sinon';

import { EventHandler } from '../../../src/core/event-handler.js';
import {
    XRDEPTHSENSINGFORMAT_F32, XRDEPTHSENSINGFORMAT_L8A8, XRDEPTHSENSINGFORMAT_R16U, XRDEPTHSENSINGUSAGE_CPU,
    XRDEPTHSENSINGUSAGE_GPU, XRTYPE_AR
} from '../../../src/framework/xr/constants.js';
import { XrViews } from '../../../src/framework/xr/xr-views.js';
import { PIXELFORMAT_DEPTH, PIXELFORMAT_R32F } from '../../../src/platform/graphics/constants.js';

describe('XrViews', function () {

    /**
     * Creates the views of an AR session which senses depth.
     *
     * @param {string} depthUsage - The depth usage of the session.
     * @param {string} depthDataFormat - The depth format of the session.
     * @returns {{ manager: EventHandler, views: XrViews }} The views, and their manager.
     */
    const startSession = (depthUsage, depthDataFormat) => {
        const manager = new EventHandler();
        manager.type = XRTYPE_AR;
        manager.session = { enabledFeatures: ['depth-sensing'], depthUsage, depthDataFormat };
        const views = new XrViews(manager);
        expect(views.depthPixelFormat).to.equal(null);
        manager.fire('start');
        return { manager, views };
    };

    afterEach(function () {
        restore();
    });

    describe('#depthPixelFormat', function () {

        [
            [XRDEPTHSENSINGUSAGE_CPU, XRDEPTHSENSINGFORMAT_L8A8, PIXELFORMAT_R32F],
            [XRDEPTHSENSINGUSAGE_CPU, XRDEPTHSENSINGFORMAT_R16U, PIXELFORMAT_R32F],
            [XRDEPTHSENSINGUSAGE_CPU, XRDEPTHSENSINGFORMAT_F32, PIXELFORMAT_R32F],
            [XRDEPTHSENSINGUSAGE_GPU, XRDEPTHSENSINGFORMAT_R16U, PIXELFORMAT_DEPTH],
            [XRDEPTHSENSINGUSAGE_GPU, XRDEPTHSENSINGFORMAT_F32, PIXELFORMAT_R32F]
        ].forEach(([usage, format, pixelFormat]) => {
            it(`is ${pixelFormat === PIXELFORMAT_DEPTH ? 'PIXELFORMAT_DEPTH' : 'PIXELFORMAT_R32F'} for ${usage} ${format} depth`, function () {
                const { manager, views } = startSession(usage, format);
                expect(views.availableDepth).to.equal(true);
                expect(views.depthPixelFormat).to.equal(pixelFormat);

                manager.fire('end');
                expect(views.depthPixelFormat).to.equal(null);
            });
        });

    });

    describe('#availableDepth', function () {

        it('is false for gpu-optimized luminance-alpha depth, which is not supported', function () {
            const warn = stub(console, 'warn');
            const { views } = startSession(XRDEPTHSENSINGUSAGE_GPU, XRDEPTHSENSINGFORMAT_L8A8);
            expect(views.availableDepth).to.equal(false);
            expect(views.depthPixelFormat).to.equal(null);
            expect(warn.calledOnce).to.equal(true);
        });

    });

});
