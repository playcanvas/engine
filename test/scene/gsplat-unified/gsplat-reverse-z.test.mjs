import { expect } from 'chai';
import { restore, spy } from 'sinon';

import { Debug } from '../../../src/core/debug.js';
import { Mat4 } from '../../../src/core/math/mat4.js';
import { Vec4 } from '../../../src/core/math/vec4.js';
import { Entity } from '../../../src/framework/entity.js';
import { Camera } from '../../../src/scene/camera.js';
import { PROJECTION_ORTHOGRAPHIC } from '../../../src/scene/constants.js';
import { GSplatDirector } from '../../../src/scene/gsplat-unified/gsplat-director.js';
import { GSplatHybridRenderer } from '../../../src/scene/gsplat-unified/gsplat-hybrid-renderer.js';
import { GSplatProjector } from '../../../src/scene/gsplat-unified/gsplat-projector.js';
import { Layer } from '../../../src/scene/layer.js';
import gsplatCenterGLSL from '../../../src/scene/shader-lib/glsl/chunks/gsplat/vert/gsplatCenter.js';
import { computeGsplatProjectorSource } from '../../../src/scene/shader-lib/wgsl/chunks/gsplat/compute-gsplat-projector.js';
import gsplatCenterWGSL from '../../../src/scene/shader-lib/wgsl/chunks/gsplat/vert/gsplatCenter.js';
import { createApp } from '../../app.mjs';
import { jsdomSetup, jsdomTeardown } from '../../jsdom.mjs';

/**
 * @import { Application } from '../../../src/framework/application.js'
 */

// Gaussian splats rendered by a camera with reverse-z (see CameraComponent#reverseZ): the clip
// positions the splats compute on their own match the depth of the camera's shader projection.
describe('Gaussian splats with reverse-z', function () {

    /** @type {Application} */
    let app;

    beforeEach(function () {
        jsdomSetup();
        app = createApp();
    });

    afterEach(function () {
        restore();
        app.destroy();
        jsdomTeardown();
    });

    // reverse-z is applied only on a device supporting it (WebGPU), so these tests run under
    // `npm run test:webgpu`
    const requireReverseZ = (test) => {
        const device = app.graphicsDevice;
        if (device.isWebGPU) {
            // a WebGPU device losing the support would otherwise skip these tests silently
            expect(device.supportsReverseZ).to.equal(true);
        }
        if (!device.supportsReverseZ) {
            test.skip();
        }
    };

    const createCamera = (options = {}) => {
        const entity = new Entity('camera');
        entity.addComponent('camera', { nearClip: 0.1, farClip: 1000, ...options });
        entity.setPosition(1, 2, 5);
        entity.setEulerAngles(10, 20, 0);
        app.root.addChild(entity);
        return entity;
    };

    const CALCULATED_NEAR = 0.2;
    const CALCULATED_FAR = 500;

    // the clip planes the projection of a camera uses
    const clipPlanes = (cam, options) => (options.calculateProjection ? [CALCULATED_NEAR, CALCULATED_FAR] : [cam.nearClip, cam.farClip]);

    const CAMERAS = {
        perspective: {},
        orthographic: { projection: PROJECTION_ORTHOGRAPHIC, orthoHeight: 4 },
        'calculated projection': {
            calculateProjection: (mat) => {
                // clip planes of its own, so that the depth is reversed from its terms
                mat.setPerspective(50, 1.5, CALCULATED_NEAR, CALCULATED_FAR);
            }
        }
    };

    // the clip position of a view space point at the distance d in front of the camera
    const clipOfDistance = (proj, d) => proj.transformVec4(new Vec4(0, 0, -d, 1), new Vec4());

    describe('Camera#_applyReverseZDepth', function () {

        for (const [name, options] of Object.entries(CAMERAS)) {
            it(`reverses the depth of the shader projection of a ${name} camera`, function () {
                requireReverseZ(this);
                const cam = createCamera({ ...options, reverseZ: true }).camera.camera;
                const standard = Camera.applyShaderProjectionTransform(cam._centerProjection(), new Mat4(), false, true);
                const proj = cam._applyReverseZDepth(new Mat4().copy(standard));

                // the depth of the near plane is 1 and of the far plane 0, from the standard 0 and 1
                const [nearClip, farClip] = clipPlanes(cam, options);
                const near = clipOfDistance(proj, nearClip);
                const far = clipOfDistance(proj, farClip);
                expect(near.z / near.w).to.be.closeTo(1, 1e-5);
                expect(far.z / far.w).to.be.closeTo(0, 1e-5);
                for (const d of [1, 50]) {
                    const r = clipOfDistance(proj, d);
                    const s = clipOfDistance(standard, d);
                    expect(r.z / r.w).to.be.closeTo(1 - s.z / s.w, 1e-5);
                }

                // the rows of x, y and w are kept
                for (const i of [0, 1, 3]) {
                    for (let j = 0; j < 4; j++) {
                        expect(proj.data[j * 4 + i]).to.equal(standard.data[j * 4 + i]);
                    }
                }
            });
        }

        it('keeps the projection of a camera without reverse-z', function () {
            const cam = createCamera().camera.camera;
            const proj = Camera.applyShaderProjectionTransform(cam.projectionMatrix, new Mat4(), false, true);
            const before = Array.from(proj.data);
            expect(cam._applyReverseZDepth(proj)).to.equal(proj);
            expect(Array.from(proj.data)).to.deep.equal(before);
        });
    });

    describe('GSplatProjector#dispatch', function () {

        // a projector which records the parameters of its compute, without GPU work
        const dispatch = (cameraEntity, fisheyeProj) => {
            const params = {};
            const compute = {
                setParameter(name, value) {
                    params[name] = value instanceof Float32Array ? value.slice() : value;
                },
                setupDispatchThreads() {}
            };
            const projector = Object.create(GSplatProjector.prototype);
            Object.assign(projector, {
                device: { isWebGPU: true, computeDispatch() {} },
                renderCounter: { clear() {} },
                binWeightsUtil: { compute: () => new Float32Array(64) },
                binWeightsBuffer: { write() {} },
                cameraPositionData: new Float32Array(3),
                cameraDirectionData: new Float32Array(3),
                _updateMaterial() {},
                _ensureCapacity() {},
                _getProjectorCompute: () => compute
            });
            projector.dispatch({
                workBuffer: { format: { resourceStreams: [] }, getTexture: () => null, textureSize: 1 },
                cameraNode: cameraEntity,
                totalCapacity: 1,
                radialSort: false,
                numBits: 16,
                minDist: 0,
                maxDist: 10,
                alphaClip: 0.01,
                minPixelSize: 0,
                minContribution: 0,
                viewportWidth: 640,
                viewportHeight: 480,
                fisheyeProj
            });
            return params;
        };

        for (const [name, options] of Object.entries(CAMERAS)) {
            it(`projects with the shader projection of a ${name} camera with reverse-z`, function () {
                requireReverseZ(this);
                const entity = createCamera({ ...options, reverseZ: true });
                const cam = entity.camera.camera;

                // the renderer evaluates the projection of the camera, calculated by its callback
                // for one of them, before the splats are projected. Its reverse-z depth is computed
                // from the clip planes for a built-in projection, and reversed from the terms of a
                // calculated one.
                const shaderProj = Camera.applyShaderProjectionTransform(cam._centerProjection(), new Mat4(), false, true);
                if (options.calculateProjection) {
                    Camera.reverseClipDepth(shaderProj, shaderProj);
                } else {
                    Camera.setReverseZDepth(shaderProj, cam.projection !== PROJECTION_ORTHOGRAPHIC, cam.nearClip, cam.farClip);
                }
                const expected = new Mat4().mul2(shaderProj, cam.viewMatrix);
                const viewProj = new Mat4().set(Array.from(dispatch(entity).viewProj));
                for (let i = 0; i < 16; i++) {
                    expect(viewProj.data[i]).to.be.closeTo(expected.data[i], 1e-6 * Math.abs(expected.data[i]) + 1e-12);
                }

                // the near plane at depth 1, the far plane at 0
                const view = cam.viewMatrix;
                const proj = new Mat4().mul2(viewProj, new Mat4().copy(view).invert());
                const [nearClip, farClip] = clipPlanes(cam, options);
                const near = clipOfDistance(proj, nearClip);
                const far = clipOfDistance(proj, farClip);
                expect(near.z / near.w).to.be.closeTo(1, 1e-5);
                expect(far.z / far.w).to.be.closeTo(0, 1e-5);
            });
        }

        it('projects with the standard depth for a camera without reverse-z', function () {
            const entity = createCamera();
            const cam = entity.camera.camera;
            const expected = new Mat4().mul2(Camera.applyShaderProjectionTransform(cam.projectionMatrix, new Mat4(), false, true), cam.viewMatrix);
            expect(Array.from(dispatch(entity).viewProj)).to.deep.equal(Array.from(expected.data));
        });

        it('reverses the fisheye depth of a camera with reverse-z', function () {
            const fisheyeProj = { enabled: true, k: 2, invK: 0.5, projMat00: 1, projMat11: 1 };
            expect(dispatch(createCamera(), fisheyeProj).fisheye_reverseZ).to.equal(0);

            requireReverseZ(this);
            expect(dispatch(createCamera({ reverseZ: true }), fisheyeProj).fisheye_reverseZ).to.equal(1);
        });

        it('reverses the stored fisheye depth in the projector shader', function () {
            expect(computeGsplatProjectorSource).to.match(/fisheye_reverseZ: u32/);
            expect(computeGsplatProjectorSource).to.match(/select\(depthLinear, 1\.0 - depthLinear, uniforms\.fisheye_reverseZ != 0u\)/);
        });
    });

    describe('GSplatHybridRenderer#_computeClipToViewZ', function () {

        const clipToViewZ = (entity, fisheye) => {
            const renderer = Object.create(GSplatHybridRenderer.prototype);
            renderer.device = app.graphicsDevice;
            renderer.fisheyeProj = { enabled: fisheye };
            const dst = new Float32Array(4);
            renderer._computeClipToViewZ(entity, dst);
            return new Vec4(dst[0], dst[1], dst[2], dst[3]);
        };

        for (const [name, options] of Object.entries(CAMERAS)) {
            it(`recovers the linear depth from the reversed clip position of a ${name} camera`, function () {
                requireReverseZ(this);
                const entity = createCamera({ ...options, reverseZ: true });
                const cam = entity.camera.camera;
                const proj = cam._centerShaderProjection(false, new Mat4());
                const dst = clipToViewZ(entity, false);
                const [nearClip, farClip] = clipPlanes(cam, options);
                for (const d of [nearClip, 1, 50, farClip]) {
                    expect(dst.dot(clipOfDistance(proj, d))).to.be.closeTo(d, 1e-3 * d);
                }
            });
        }

        it('recovers the linear depth from the reversed fisheye depth', function () {
            requireReverseZ(this);
            const entity = createCamera({ reverseZ: true });
            const { nearClip: near, farClip: far } = entity.camera;
            const dst = clipToViewZ(entity, true);
            for (const d of [near, 1, 50, far]) {
                // the projector stores 1 - (d - near) / (far - near) with w = 1
                const clip = new Vec4(0, 0, 1 - (d - near) / (far - near), 1);
                expect(dst.dot(clip)).to.be.closeTo(d, 1e-3 * d);
            }
        });

        it('recovers the linear depth from the standard fisheye depth', function () {
            const entity = createCamera();
            const { nearClip: near, farClip: far } = entity.camera;
            const dst = clipToViewZ(entity, true);
            for (const d of [near, 1, 50, far]) {
                const clip = new Vec4(0, 0, (d - near) / (far - near), 1);
                expect(dst.dot(clip)).to.be.closeTo(d, 1e-3 * d);
            }
        });
    });

    describe('the quad renderer', function () {

        it('reverses the fisheye depth under the REVERSE_Z define', function () {
            expect(gsplatCenterWGSL).to.match(/#ifdef REVERSE_Z\s+\/\/[^\n]*\n\s+let depthNdc: f32 = 1\.0 - clamp/);
            expect(gsplatCenterGLSL).to.match(/#ifdef REVERSE_Z\s+\/\/[^\n]*\n\s+depthNdc = 1\.0 - depthNdc;/);
        });
    });

    describe('GSplatDirector#update', function () {

        it('does not warn for a camera rendering with reverse-z', function () {
            const director = new GSplatDirector(null, {}, null, null, { frameEnd() {} });
            const layer = new Layer({ name: 'World' });
            const camera = { layers: [layer.id], layersSet: new Set([layer.id]), reverseZActive: true, node: { name: 'reversed' } };
            const manager = {
                updates: 0,
                bufferCopyUploaded: 0,
                bufferCopyTotal: 0,
                reconcile() {},
                update() {
                    this.updates++;
                    return 0;
                }
            };
            const layerData = { gsplatManager: manager, gsplatManagerShadow: null, updateConfiguration() {}, destroy() {} };
            director.camerasMap.set(camera, {
                layersMap: new Map([[layer, layerData]]),
                getLayerData: () => layerData,
                removeLayerData() {},
                destroy() {}
            });
            const warn = spy(Debug, 'warnOnce');

            director.update({
                cameras: [{ camera }],
                camerasSet: new Set([camera]),
                layerList: [layer],
                getLayerById: id => (id === layer.id ? layer : null)
            });

            expect(manager.updates).to.equal(1);
            expect(warn.args.some(args => String(args[0]).includes('reverseZ'))).to.equal(false);
        });
    });
});
