import { expect } from 'chai';
import { restore, spy } from 'sinon';

import { Mat4 } from '../../../src/core/math/mat4.js';
import { Quat } from '../../../src/core/math/quat.js';
import { Vec3 } from '../../../src/core/math/vec3.js';
import { Entity } from '../../../src/framework/entity.js';
import {
    XRDEPTHSENSINGFORMAT_F32, XRDEPTHSENSINGFORMAT_L8A8, XRDEPTHSENSINGFORMAT_R16U
} from '../../../src/framework/xr/constants.js';
import { XrView } from '../../../src/framework/xr/xr-view.js';
import { FILTER_LINEAR, FILTER_NEAREST, PIXELFORMAT_R32F } from '../../../src/platform/graphics/constants.js';
import { createApp } from '../../app.mjs';
import { jsdomSetup, jsdomTeardown } from '../../jsdom.mjs';

/**
 * The projection matrix of the depth Quest Browser gives, with its near plane 0.1 m away and no
 * far plane.
 */
const QUEST_DEPTH_PROJECTION = [
    0.9027, 0, 0, 0,
    0, 0.8355, 0, 0,
    -0.2425, -0.1932, -1, -1,
    0, 0, -0.2, 0
];

/**
 * Creates a stand-in for an XRRigidTransform.
 *
 * @param {Vec3} position - The position.
 * @param {Quat} [rotation] - The rotation. Defaults to the identity.
 * @returns {object} The transform.
 */
const createTransform = (position, rotation = Quat.IDENTITY) => {
    const matrix = new Mat4().setTRS(position, rotation, Vec3.ONE);
    return {
        matrix: matrix.data,
        inverse: { matrix: matrix.clone().invert().data }
    };
};

/**
 * Creates a stand-in for an XRView, with a 90 degree field of view.
 *
 * @param {Vec3} position - The position of the view.
 * @returns {object} The view.
 */
const createXRView = position => ({
    eye: 'none',
    projectionMatrix: new Mat4().setPerspective(90, 1, 0.1, 1000).data,
    transform: createTransform(position)
});

/**
 * Creates a stand-in for depth information.
 *
 * @param {object} [overrides] - Members to add or replace, such as the view the depth was sensed
 * from, or the planes its values are relative to.
 * @returns {object} The depth information.
 */
const createDepthInformation = (overrides = {}) => ({
    width: 4,
    height: 4,
    normDepthBufferFromNormView: createTransform(Vec3.ZERO),
    rawValueToMeters: 1,
    texture: {},
    textureType: 'texture',
    imageIndex: null,
    data: new ArrayBuffer(32),
    ...overrides
});

describe('XrView', function () {

    let app;

    beforeEach(function () {
        jsdomSetup();
        app = createApp();
    });

    afterEach(function () {
        restore();
        app.destroy();
        app = null;
        jsdomTeardown();
    });

    /**
     * Creates a view of a session with depth sensing, whose frames give the depth information that
     * the test sets.
     *
     * @param {object} [options] - Options.
     * @param {boolean} [options.gpu] - Whether the depth is GPU optimized, as on Quest, rather than
     * CPU optimized. Defaults to true.
     * @param {boolean} [options.depth] - Whether the session senses depth. Defaults to true.
     * @param {string} [options.format] - The format the browser gives the depth in. Defaults to
     * XRDEPTHSENSINGFORMAT_L8A8, as phones do.
     * @returns {{ manager: object, view: XrView, xrView: object, frame: object, setDepth: Function }}
     * The view, the manager it belongs to, the XRView it starts with, a frame to update it with,
     * and a function that sets the depth information the frames give.
     */
    const createDepthView = ({ gpu = true, depth = true, format = XRDEPTHSENSINGFORMAT_L8A8 } = {}) => {
        let depthInfo = null;
        const getDepthInformation = () => depthInfo;

        const manager = {
            app,
            camera: null,
            graphicsBinding: { getDepthInformation },
            xrBridge: {
                getViewport: () => ({ x: 0, y: 0, width: 4, height: 4 }),
                syncCameraColorTexture: () => {},
                syncCameraDepthTexture: () => {}
            },
            views: {
                supportedColor: false,
                availableColor: false,
                supportedDepth: depth,
                availableDepth: depth,
                depthGpuOptimized: gpu,
                depthFormat: format,
                depthPixelFormat: PIXELFORMAT_R32F
            }
        };

        const xrView = createXRView(new Vec3(0, 1.6, 0));
        const view = new XrView(manager, xrView, 1);
        const frame = { getDepthInformation };
        const setDepth = (info) => {
            depthInfo = info;
        };

        return { manager, view, xrView, frame, setDepth };
    };

    describe('#destroy', function () {

        it('stops listening for the loss of the graphics device', function () {
            const onDeviceLost = spy(XrView.prototype, '_onDeviceLost');

            // a view with a camera image texture listens for the loss of the graphics device
            const manager = {
                app,
                views: {
                    supportedColor: true,
                    availableColor: true,
                    supportedDepth: false
                }
            };
            const view = new XrView(manager, { ...createXRView(Vec3.ZERO), camera: { width: 4, height: 4 } }, 1);

            app.graphicsDevice.fire('devicelost');
            expect(onDeviceLost.callCount).to.equal(1);

            view.destroy();
            app.graphicsDevice.fire('devicelost');
            expect(onDeviceLost.callCount).to.equal(1);
        });

    });

    describe('#textureDepth', function () {

        it('is reallocated at the size of depth on the CPU', function () {
            const { view, xrView, frame, setDepth } = createDepthView({ gpu: false });
            const texture = view.textureDepth;
            const impl = texture.impl;

            // a phone gives depth on the CPU at a size of its own, two bytes a pixel
            setDepth(createDepthInformation({ width: 160, height: 90, data: new ArrayBuffer(160 * 90 * 2) }));
            view.update(frame, xrView);

            expect(view.textureDepth).to.equal(texture);
            expect(texture.width).to.equal(160);
            expect(texture.height).to.equal(90);

            // the depth goes into a new texture on the GPU, of its size, rather than the first,
            // which is 4x4
            expect(texture.impl).to.not.equal(impl);
        });

        [
            [XRDEPTHSENSINGFORMAT_L8A8, Uint16Array],
            [XRDEPTHSENSINGFORMAT_R16U, Uint16Array],
            [XRDEPTHSENSINGFORMAT_F32, Float32Array]
        ].forEach(([format, ArrayType]) => {
            it(`holds ${format} depth on the CPU as floats`, function () {
                const { view, xrView, frame, setDepth } = createDepthView({ gpu: false, format });
                const texture = view.textureDepth;
                expect(texture.format).to.equal(PIXELFORMAT_R32F);

                const write = spy(texture, 'write');

                // values which use one byte, both bytes, and the whole range, over two frames
                [[0, 255, 256, 65535], [1, 1000, 8191, 40000]].forEach((values) => {
                    setDepth(createDepthInformation({ width: 2, height: 2, data: new ArrayType(values).buffer }));
                    view.update(frame, xrView);

                    const data = write.lastCall.args[0];
                    expect(data).to.be.an.instanceof(Float32Array);
                    expect(Array.from(data)).to.deep.equal(values);
                });
            });
        });

        [
            [false, true, FILTER_LINEAR],
            [false, false, FILTER_NEAREST],
            [true, true, FILTER_NEAREST]
        ].forEach(([gpu, filterable, filter]) => {
            it(`is ${filter === FILTER_LINEAR ? 'filtered' : 'not filtered'} for depth on the ${gpu ? 'GPU' : 'CPU'} when floats ${filterable ? 'are' : 'are not'} filterable`, function () {
                app.graphicsDevice.textureFloatFilterable = filterable;
                const { view } = createDepthView({ gpu });
                expect(view.textureDepth.minFilter).to.equal(filter);
                expect(view.textureDepth.magFilter).to.equal(filter);
            });
        });

        it('keeps the texture that stands for the browser\'s own as depth on the GPU changes size', function () {
            const { view, xrView, frame, setDepth } = createDepthView();
            const texture = view.textureDepth;
            const impl = texture.impl;

            setDepth(createDepthInformation({ width: 320, height: 320 }));
            view.update(frame, xrView);

            expect(texture.width).to.equal(320);
            expect(texture.height).to.equal(320);
            expect(texture.impl).to.equal(impl);
        });

    });

    describe('#depthNear', function () {

        it('is null until depth information comes', function () {
            const { view } = createDepthView();

            expect(view.depthNear).to.equal(null);
            expect(view.depthFar).to.equal(null);
        });

        it('is null for linear depth values', function () {
            const { view, xrView, frame, setDepth } = createDepthView({ gpu: false });

            setDepth(createDepthInformation({ rawValueToMeters: 0.001 }));
            view.update(frame, xrView);

            expect(view.depthNear).to.equal(null);
            expect(view.depthFar).to.equal(null);
            expect(view.depthValueToMeters).to.equal(0.001);
        });

        it('gives the planes that depth values stored as in a depth buffer are relative to', function () {
            const { view, xrView, frame, setDepth } = createDepthView();

            setDepth(createDepthInformation({ depthNear: 0.25, depthFar: 20 }));
            view.update(frame, xrView);

            expect(view.depthNear).to.equal(0.25);
            expect(view.depthFar).to.equal(20);
        });

        it('has an infinite far plane when the browser gives none, as Quest Browser does', function () {
            const { view, xrView, frame, setDepth } = createDepthView();

            setDepth(createDepthInformation({ depthNear: 0.1, depthFar: null }));
            view.update(frame, xrView);

            expect(view.depthNear).to.equal(0.1);
            expect(view.depthFar).to.equal(Infinity);
        });

        it('keeps its planes through a frame without depth information', function () {
            const { view, xrView, frame, setDepth } = createDepthView();

            setDepth(createDepthInformation({ depthNear: 0.1, depthFar: null }));
            view.update(frame, xrView);
            setDepth(null);
            view.update(frame, xrView);

            expect(view.depthNear).to.equal(0.1);
            expect(view.depthFar).to.equal(Infinity);
        });

    });

    describe('#depthProjectionMatrix', function () {

        it('is the projection matrix of the view until depth information comes', function () {
            const { view, xrView } = createDepthView();

            expect(Array.from(view.depthProjectionMatrix.data)).to.deep.equal(Array.from(xrView.projectionMatrix));
        });

        it('is the projection matrix of the view the depth information was sensed from', function () {
            const { view, xrView, frame, setDepth } = createDepthView();

            setDepth(createDepthInformation({
                projectionMatrix: new Float32Array(QUEST_DEPTH_PROJECTION),
                transform: createTransform(new Vec3(0, 1.5, 0))
            }));
            view.update(frame, xrView);

            expect(Array.from(view.depthProjectionMatrix.data)).to.deep.equal(Array.from(new Float32Array(QUEST_DEPTH_PROJECTION)));
        });

        it('is the projection matrix of the view when the depth information has no view of its own', function () {
            const { view, xrView, frame, setDepth } = createDepthView({ gpu: false });

            setDepth(createDepthInformation());
            view.update(frame, xrView);

            expect(Array.from(view.depthProjectionMatrix.data)).to.deep.equal(Array.from(xrView.projectionMatrix));
        });

        it('is the projection matrix of the view without depth sensing', function () {
            const { view, frame } = createDepthView({ depth: false });

            const xrView = createXRView(new Vec3(0, 1.6, 0));
            xrView.projectionMatrix = new Mat4().setPerspective(60, 1.5, 0.1, 100).data;
            view.update(frame, xrView);

            expect(Array.from(view.depthProjectionMatrix.data)).to.deep.equal(Array.from(xrView.projectionMatrix));
        });

    });

    describe('#depthWorldTransform', function () {

        it('is the transform of the view until depth information comes', function () {
            const { view } = createDepthView();

            expect(view.depthWorldTransform.getTranslation().equalsApprox(new Vec3(0, 1.6, 0))).to.equal(true);
        });

        it('follows the view until depth information comes', function () {
            const { view, frame } = createDepthView();

            view.update(frame, createXRView(new Vec3(1, 1.6, 0)));

            expect(view.depthWorldTransform.getTranslation().equalsApprox(new Vec3(1, 1.6, 0))).to.equal(true);
        });

        it('follows the view without depth sensing', function () {
            const { view, frame } = createDepthView({ depth: false });

            view.update(frame, createXRView(new Vec3(1, 1.6, 0)));

            expect(view.depthWorldTransform.getTranslation().equalsApprox(new Vec3(1, 1.6, 0))).to.equal(true);
        });

        it('stays the view the last depth was sensed from through a frame without depth information', function () {
            const { view, xrView, frame, setDepth } = createDepthView();

            setDepth(createDepthInformation({
                projectionMatrix: new Float32Array(QUEST_DEPTH_PROJECTION),
                transform: createTransform(new Vec3(0, 1.5, -1))
            }));
            view.update(frame, xrView);

            setDepth(null);
            view.update(frame, createXRView(new Vec3(1, 1.6, 0)));

            expect(view.depthWorldTransform.getTranslation().equalsApprox(new Vec3(0, 1.5, -1))).to.equal(true);
        });

        it('is the transform of the view the depth was sensed from', function () {
            const { view, xrView, frame, setDepth } = createDepthView();

            const rotation = new Quat().setFromEulerAngles(0, 30, 0);
            setDepth(createDepthInformation({
                projectionMatrix: new Float32Array(QUEST_DEPTH_PROJECTION),
                transform: createTransform(new Vec3(0.1, 1.5, -0.2), rotation)
            }));
            view.update(frame, xrView);

            const expected = new Mat4().setTRS(new Vec3(0.1, 1.5, -0.2), rotation, Vec3.ONE);
            expect(view.depthWorldTransform.equals(expected)).to.equal(true);
        });

        it('follows the view when the depth information has no view of its own', function () {
            const { view, frame, setDepth } = createDepthView({ gpu: false });

            setDepth(createDepthInformation());
            view.update(frame, createXRView(new Vec3(1, 1.6, 0)));

            expect(view.depthWorldTransform.getTranslation().equalsApprox(new Vec3(1, 1.6, 0))).to.equal(true);
        });

        it('includes the transform of the parent of the XR camera', function () {
            const { manager, view, xrView, frame, setDepth } = createDepthView();

            const rig = new Entity();
            rig.setLocalPosition(2, 0, -3);
            rig.setLocalEulerAngles(0, 90, 0);
            const camera = new Entity();
            rig.addChild(camera);
            app.root.addChild(rig);
            manager.camera = camera;

            setDepth(createDepthInformation({
                projectionMatrix: new Float32Array(QUEST_DEPTH_PROJECTION),
                transform: createTransform(new Vec3(0, 1.5, -1))
            }));
            view.update(frame, xrView);

            // a meter in front of the rig, which faces -x, at the height of the depth view
            expect(view.depthWorldTransform.getTranslation().equalsApprox(new Vec3(1, 1.5, -3))).to.equal(true);

            // and it follows the rig as it moves
            rig.setLocalPosition(0, 0, 0);
            expect(view.depthWorldTransform.getTranslation().equalsApprox(new Vec3(-1, 1.5, 0))).to.equal(true);
        });

    });

});
