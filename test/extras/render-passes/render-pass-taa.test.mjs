import { expect } from 'chai';
import { restore, spy, stub } from 'sinon';

import { Mat4 } from '../../../src/core/math/mat4.js';
import { Quat } from '../../../src/core/math/quat.js';
import { Vec3 } from '../../../src/core/math/vec3.js';
import { RenderPassTAA } from '../../../src/extras/effects/taa/passes/render-pass-taa.js';
import { PIXELFORMAT_RG11B10F, PIXELFORMAT_RGBA16F } from '../../../src/platform/graphics/constants.js';
import { Texture } from '../../../src/platform/graphics/texture.js';
import { CameraShaderParams } from '../../../src/scene/camera-shader-params.js';
import { Camera } from '../../../src/scene/camera.js';
import { createGraphicsDevice, setupShaderLibrary } from '../../device.mjs';

describe('RenderPassTAA', function () {

    /** @type {import('../../../src/platform/graphics/graphics-device.js').GraphicsDevice} */
    let device;

    /** @type {RenderPassTAA} */
    let pass;

    /** @type {Texture[]} */
    let textures;

    // a scene texture of the given size and format
    const createTexture = (width, height, format = PIXELFORMAT_RGBA16F) => {
        const texture = new Texture(device, { name: 'Scene', width, height, format, mipmaps: false });
        textures.push(texture);
        return texture;
    };

    // a camera rendering to the back buffer
    const createCamera = () => /** @type {any} */ ({ shaderParams: new CameraShaderParams(), renderTarget: null });

    beforeEach(function () {
        device = createGraphicsDevice({ width: 128, height: 128 });
        textures = [];

        // the pass compiles a shader
        setupShaderLibrary(device);
    });

    afterEach(function () {
        pass?.destroy();
        pass = null;
        textures.forEach(texture => texture.destroy());
        device?.destroy();
        device = null;
        restore();
    });

    it('accumulates its history at half float precision, whatever the format of the scene', function () {
        // the scene in a low precision format, which would round away the small steps the
        // history takes towards its converged value each frame
        pass = new RenderPassTAA(device, createCamera(), { format: PIXELFORMAT_RG11B10F });

        expect(pass.historyTextures).to.have.lengthOf(2);
        for (const texture of pass.historyTextures) {
            expect(texture.format).to.equal(PIXELFORMAT_RGBA16F);
        }
    });

    it('accumulates its history in the format of the scene on a device which cannot render to half float', function () {
        stub(device, 'getRenderableHdrFormat').returns(undefined);
        pass = new RenderPassTAA(device, createCamera(), { format: PIXELFORMAT_RG11B10F });

        for (const texture of pass.historyTextures) {
            expect(texture.format).to.equal(PIXELFORMAT_RG11B10F);
        }
    });

    it('keeps its history at the resolution of the source, or of the render target when upscaling', function () {
        const cameraComponent = createCamera();
        const sourceTexture = createTexture(64, 32);

        pass = new RenderPassTAA(device, cameraComponent);
        pass.setSourceTexture(sourceTexture);
        pass.frameUpdate();
        expect(pass.upscale).to.equal(false);
        expect(pass.shader.name).to.not.include('Upscale');
        expect([pass.historyTextures[0].width, pass.historyTextures[0].height]).to.deep.equal([64, 32]);
        pass.destroy();

        pass = new RenderPassTAA(device, cameraComponent, { upscale: true });
        pass.setSourceTexture(sourceTexture);
        pass.frameUpdate();
        expect(pass.upscale).to.equal(true);
        expect(pass.shader.name).to.include('Upscale');
        const { backBuffer } = device;
        expect([pass.historyTextures[0].width, pass.historyTextures[0].height]).to.deep.equal([backBuffer.width, backBuffer.height]);
    });

    it('resizes its history to the source texture it is given', function () {
        pass = new RenderPassTAA(device, createCamera());
        pass.setSourceTexture(createTexture(64, 32));
        pass.frameUpdate();

        const other = createTexture(16, 8);
        pass.setSourceTexture(other);
        pass.frameUpdate();
        expect(pass.sourceTexture).to.equal(other);
        expect([pass.renderTarget.width, pass.renderTarget.height]).to.deep.equal([16, 8]);
    });

    it('releases both of its history buffers when destroyed', function () {
        pass = new RenderPassTAA(device, createCamera());

        // render to the second buffer, so that the first is the one read, and both are in use
        pass.update();
        const destroyed = pass.historyTextures.map(texture => spy(texture, 'destroy'));
        const renderTargets = pass.historyRenderTargets.map(renderTarget => spy(renderTarget, 'destroy'));

        pass.destroy();
        destroyed.forEach(destroy => expect(destroy.calledOnce).to.equal(true));
        renderTargets.forEach(destroy => expect(destroy.calledOnce).to.equal(true));
        expect(pass.historyTextures).to.have.lengthOf(0);
        expect(pass.historyRenderTargets).to.have.lengthOf(0);
    });

    describe('reprojection', function () {

        const width = 1920;
        const height = 1080;
        const near = 0.1;
        const far = 1000;
        const f = Math.fround;

        // the view projection the renderer stores for a camera on WebGPU, as Renderer#setCameraUniforms
        // builds it: in float32, with the depth range of 0 to 1, reverse-z when the camera renders with
        // it, and the jitter
        const storedViewProjection = (position, yaw, jitter, reverseZ) => {
            const perspective = new Mat4().setPerspective(45, width / height, near, far);
            const projection = Camera.applyShaderProjectionTransform(perspective, new Mat4(), false, true);
            if (reverseZ) {
                Camera.setReverseZDepth(projection, true, near, far);
            }
            projection.data[8] += jitter[0];
            projection.data[9] += jitter[1];
            const view = new Mat4().setTRS(position, new Quat().setFromEulerAngles(0, yaw, 0), Vec3.ONE).invert();
            return new Mat4().mul2(projection, view);
        };

        // a matrix times a point, in double precision
        const transform = (m, v) => [0, 1, 2, 3].map(row => m[row] * v[0] + m[row + 4] * v[1] + m[row + 8] * v[2] + m[row + 12] * v[3]);

        // a matrix times a point, in the float32 arithmetic of the shader
        const transformFloat32 = (m, v) => [0, 1, 2, 3].map(row => f(f(f(f(m[row] * v[0]) + f(m[row + 4] * v[1])) + f(m[row + 8] * v[2])) + f(m[row + 12] * v[3])));

        // Two frames of a camera 1e5 units from the origin, which moves and turns between them, and a
        // point 40 units in front of it. Returns how far from where the stored previous view projection
        // places the point the uploaded matrix reprojects it, in pixels, from the normalized device
        // coordinates of the point in the current frame and the depth the resolve rebuilds: from a
        // linear depth map, as the camera frame gives it, the standard depth, and from a raw depth
        // buffer, the depth as it was rendered.
        const reprojectionError = (reverseZ, linearDepth) => {
            const jitterPrevious = [0.3 / width, -0.2 / height];
            const jitterCurrent = [-0.4 / width, 0.1 / height];
            const position = new Vec3(1e5 + 0.5, 20, 1e5 - 0.25);
            const yaw = 30.5;
            const previous = storedViewProjection(new Vec3(1e5, 20, 1e5), 30, jitterPrevious, reverseZ);
            const current = storedViewProjection(position, yaw, jitterCurrent, reverseZ);

            const cameraComponent = createCamera();
            cameraComponent.shaderParams.sceneDepthMapLinear = linearDepth;
            cameraComponent.camera = {
                _viewProjPrevious: previous,
                _viewProjCurrent: current,
                _jitters: [...jitterCurrent, ...jitterPrevious],
                reverseZActive: reverseZ,
                fillShaderParams: out => out
            };
            pass?.destroy();
            pass = new RenderPassTAA(device, cameraComponent);
            pass.setSourceTexture(createTexture(64, 64));
            pass.before();
            const matrix = device.scope.resolve('matrix_reprojection').value;

            const angle = yaw * Math.PI / 180;
            const point = [position.x - 40 * Math.sin(angle) + 2, position.y + 1.5, position.z - 40 * Math.cos(angle), 1];
            const clip = transform(current.data, point);
            const depth = clip[2] / clip[3];
            expect(depth).to.be.closeTo(reverseZ ? 0 : 1, 0.01);
            const ndc = [f(clip[0] / clip[3]), f(clip[1] / clip[3]), f(reverseZ && linearDepth ? 1 - depth : depth), 1];

            const reprojected = transformFloat32(matrix, ndc);
            const expected = transform(previous.data, point);
            const dx = (reprojected[0] / reprojected[3] - expected[0] / expected[3]) * width / 2;
            const dy = (reprojected[1] / reprojected[3] - expected[1] / expected[3]) * height / 2;
            return Math.hypot(dx, dy);
        };

        it('reprojects the history within a hundredth of a pixel far from the origin', function () {
            expect(reprojectionError(false, true)).to.be.below(0.01);
            expect(reprojectionError(false, false)).to.be.below(0.01);
        });

        it('reverses the standard depth rebuilt from a linear depth map when the camera renders with reverse-z', function () {
            expect(reprojectionError(true, true)).to.be.below(0.01);
        });

        it('keeps the reversed depth of a raw depth buffer when the camera renders with reverse-z', function () {
            expect(reprojectionError(true, false)).to.be.below(0.01);
        });
    });
});
