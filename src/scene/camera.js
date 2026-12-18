import { Color } from '../core/math/color.js';
import { Debug } from '../core/debug.js';
import { Mat4 } from '../core/math/mat4.js';
import { Vec2 } from '../core/math/vec2.js';
import { Vec3 } from '../core/math/vec3.js';
import { Vec4 } from '../core/math/vec4.js';
import { math } from '../core/math/math.js';
import { Frustum } from '../core/shape/frustum.js';
import { MIPMAPFILTER_BOX } from '../platform/graphics/constants.js';
import { SceneColorMapHandle } from '../platform/graphics/scene-color-map-handle.js';
import { SceneDepthMapHandle } from '../platform/graphics/scene-depth-map-handle.js';
import {
    VIEW_CENTER, ASPECT_AUTO, PROJECTION_PERSPECTIVE, PROJECTION_ORTHOGRAPHIC,
    LAYERID_WORLD, LAYERID_DEPTH, LAYERID_SKYBOX, LAYERID_UI, LAYERID_IMMEDIATE
} from './constants.js';
import { FramePassColorGrab } from './graphics/frame-pass-color-grab.js';
import { FramePassDepthGrab } from './graphics/frame-pass-depth-grab.js';
import { CameraShaderParams } from './camera-shader-params.js';
import { ClipPlanes, MAX_CLIP_PLANES } from './clip-planes.js';

/**
 * @import { FramePass } from '../platform/graphics/frame-pass.js'
 * @import { GraphicsDevice } from '../platform/graphics/graphics-device.js'
 * @import { Plane } from '../core/shape/plane.js'
 * @import { RenderTarget } from '../platform/graphics/render-target.js'
 * @import { Texture } from '../platform/graphics/texture.js'
 * @import { FogParams } from './fog-params.js'
 * @import { Layer } from './layer.js'
 * @import { RenderView } from './render-view.js'
 * @import { ShaderPassInfo } from './shader-pass.js'
 */

// pre-allocated temp variables
const _deviceCoord = new Vec3();
const _halfSize = new Vec3();
const _point = new Vec3();
const _invViewProjMat = new Mat4();
const _xrViewProjMat = new Mat4();
const _xrViewFrustum = new Frustum();
const _publishProjMat = new Mat4();
const _publishViewMat = new Mat4();
const _frustumViewMat = new Mat4();
const _frustumViewProjMat = new Mat4();
const _frustumPoints = [new Vec3(), new Vec3(), new Vec3(), new Vec3(), new Vec3(), new Vec3(), new Vec3(), new Vec3()];

let id = 0;

/**
 * A camera.
 *
 * @ignore
 */
class Camera {
    /** @private */
    static _flipYProjectionMatrix = new Mat4().setScale(1, -1, 1);

    /** @private */
    static _webGpuDepthRangeMatrix = new Mat4().set([
        1, 0, 0, 0,
        0, 1, 0, 0,
        0, 0, 0.5, 0,
        0, 0, 0.5, 1
    ]);

    /** @private */
    static _applyShaderProjectionScratch = new Mat4();

    /**
     * Builds the projection matrix matching shader `matrix_projection` after optional flip-Y
     * for render targets and optional WebGPU clip-depth range adjustment.
     *
     * @param {Mat4} projection - Source projection ({@link Camera#projectionMatrix}).
     * @param {Mat4} out - Receives the transformed matrix.
     * @param {boolean} flipY - When true, apply render-target Y flip first.
     * @param {boolean} applyWebGpuDepthRange - When true, map clip Z from -1..1 to 0..1.
     * @returns {Mat4} out
     */
    static applyShaderProjectionTransform(projection, out, flipY, applyWebGpuDepthRange) {
        if (!flipY && !applyWebGpuDepthRange) {
            out.copy(projection);
            return out;
        }
        if (flipY && applyWebGpuDepthRange) {
            const scratch = Camera._applyShaderProjectionScratch;
            scratch.mul2(Camera._flipYProjectionMatrix, projection);
            out.mul2(Camera._webGpuDepthRangeMatrix, scratch);
            return out;
        }
        if (flipY) {
            out.mul2(Camera._flipYProjectionMatrix, projection);
            return out;
        }
        out.mul2(Camera._webGpuDepthRangeMatrix, projection);
        return out;
    }

    /**
     * Reverses the clip depth of a matrix with the WebGPU depth range, a projection built by
     * {@link Camera.applyShaderProjectionTransform} or a view projection made from it, for reverse-z
     * (see {@link Camera#reverseZ}): the clip depth z becomes w - z, so the depth is 1 at the near
     * plane and 0 at the far plane. Applied to a reversed matrix, it gives back the standard one.
     * Computed from the 32-bit terms of the matrix, it loses the precision of the depth with a
     * large ratio of the far clip to the near clip, see {@link Camera.setReverseZDepth}.
     *
     * @param {Mat4} matrix - The matrix to reverse the clip depth of.
     * @param {Mat4} out - Receives the result. Can be the matrix itself.
     * @returns {Mat4} out
     * @ignore
     */
    static reverseClipDepth(matrix, out) {
        if (out !== matrix) {
            out.copy(matrix);
        }
        const d = out.data;
        d[2] = d[3] - d[2];
        d[6] = d[7] - d[6];
        d[10] = d[11] - d[10];
        d[14] = d[15] - d[14];
        return out;
    }

    /**
     * Writes the depth of reverse-z, computed from the clip planes, to a projection built by
     * {@link Camera.applyShaderProjectionTransform} from a built-in projection, with the WebGPU
     * depth range: the depth is 1 at the near plane and 0 at the far plane. Computed in double
     * precision, the far plane stays in place with any ratio of the far clip to the near clip,
     * unlike reversing the 32-bit terms of the projection with {@link Camera.reverseClipDepth},
     * which with a near clip of 0.01 and a far clip of 100000 moves it to about 83900.
     *
     * @param {Mat4} out - The projection to write the depth of. Its other terms are kept.
     * @param {boolean} perspective - True for a perspective projection, false for an orthographic
     * one.
     * @param {number} near - The near clip distance.
     * @param {number} far - The far clip distance.
     * @returns {Mat4} out
     * @ignore
     */
    static setReverseZDepth(out, perspective, near, far) {
        const d = out.data;
        const range = far - near;
        if (perspective) {
            // depth = (near * z + far * near) / (far - near) / -z, for the view space z
            d[10] = near / range;
            d[14] = far * near / range;
        } else {
            // depth = (z + far) / (far - near)
            d[10] = 1 / range;
            d[14] = far / range;
        }
        return out;
    }

    /**
     * @type {ShaderPassInfo|null}
     */
    shaderPassInfo = null;

    /**
     * @type {FramePassColorGrab|null}
     */
    renderPassColorGrab = null;

    /**
     * @type {FramePassDepthGrab|null}
     */
    renderPassDepthGrab = null;

    /**
     * The fog parameters.
     *
     * @type {FogParams|null}
     */
    fogParams = null;

    /**
     * Shader parameters used to generate and use matching shaders.
     *
     * @type {CameraShaderParams}
     */
    shaderParams = new CameraShaderParams();

    /**
     * Frame passes used to render this camera. If empty, the camera will render using the default
     * frame passes.
     *
     * @type {FramePass[]}
     */
    framePasses = [];

    /**
     * Frame passes that execute before this camera's main scene rendering, after the camera's
     * directional shadow passes. Entries are picked up by the first RenderPassForward rendering
     * this camera's layers in the frame, including one in the camera's frame passes, so they do
     * not execute when no RenderPassForward renders the camera. They cannot include a
     * RenderPassForward, as that would be nested under the one picking them up. When rendering
     * multiple XR views, they execute for each view, apart from a compute pass, which executes
     * once, as selected by its xrViewIndex.
     *
     * @type {FramePass[]}
     */
    beforePasses = [];

    /**
     * Frame passes that execute after everything this camera renders in the frame, including its
     * frame passes when it uses those, and before the cameras rendering after it. When rendering
     * multiple XR views, they execute once, after all the views.
     *
     * @type {FramePass[]}
     */
    afterPasses = [];

    /**
     * The handle to the scene depth map most recently published for this camera. The uniform the
     * depth map is published to is global - the last camera to render owns it - so anything wanting
     * the depth of one camera in particular reads it from here instead. See {@link SceneDepthReader}.
     *
     * @type {SceneDepthMapHandle}
     * @ignore
     */
    sceneDepthMapHandle = new SceneDepthMapHandle();

    /**
     * The handle to the scene color map most recently published for this camera. The uniform the
     * color map is published to is global, the same as for the depth map.
     *
     * @type {SceneColorMapHandle}
     * @ignore
     */
    sceneColorMapHandle = new SceneColorMapHandle();

    /**
     * Whether the scene color map has mipmaps. See {@link CameraComponent#sceneColorMapMipmaps}.
     *
     * @type {boolean}
     * @ignore
     */
    sceneColorMapMipmaps = true;

    /**
     * The filter used to generate the mipmaps of the scene color map. See
     * {@link CameraComponent#sceneColorMapMipmapFilter}.
     *
     * @type {string}
     * @ignore
     */
    sceneColorMapMipmapFilter = MIPMAPFILTER_BOX;

    /** @type {number} */
    jitter = 0;

    /**
     * True when the camera is set to render with reverse-z, see {@link Camera#reverseZ}.
     *
     * @type {boolean}
     * @private
     */
    _reverseZ = false;

    /**
     * The scale of the exposure the camera renders with, multiplying the exposure of the scene, or
     * of the physical camera with physical units. Set every frame by the effects adapting the
     * exposure, such as the auto exposure of the camera frame.
     *
     * @type {number}
     */
    exposureScale = 1;

    /**
     * Whether the camera renders the background of the scene, see
     * {@link CameraComponent#renderBackground}.
     *
     * @type {boolean}
     */
    renderBackground = true;

    /**
     * Whether the camera frame lets the camera render the sky of the scene. Cleared by the camera
     * frame while one of its effects renders the sky for the camera in its place. It is separate
     * from {@link Camera#renderBackground}, the setting of the application, which the camera frame
     * never changes.
     *
     * @type {boolean}
     */
    skyVisible = true;

    /**
     * The clipping of the camera, see {@link Camera#clippingPlanes}. The renderer sets its uniforms
     * for each pass of the camera.
     *
     * @type {ClipPlanes}
     * @ignore
     */
    _clipPlanes = new ClipPlanes();

    /**
     * A unique id of the camera, used where the camera needs to be referenced without retaining
     * it, for example as a key in {@link MeshInstance} draw command maps.
     *
     * @type {number}
     */
    id = id++;

    /**
     * The graphics device used by this camera. Required so the camera can compute its aspect
     * ratio from the backbuffer size when no render target is assigned.
     *
     * @type {GraphicsDevice}
     */
    device;

    /**
     * @param {GraphicsDevice} graphicsDevice - The graphics device this camera will use for
     * automatic aspect ratio calculation against the backbuffer size.
     */
    constructor(graphicsDevice) {
        Debug.assert(graphicsDevice, 'Camera constructor requires a GraphicsDevice.');
        this.device = graphicsDevice;

        this._aspectRatio = 16 / 9;
        this._aspectRatioMode = ASPECT_AUTO;
        this._calculateProjection = null;
        this._calculateTransform = null;
        this._clearColor = new Color(0.75, 0.75, 0.75, 1);
        this._clearColors = null;
        this._clearColorBuffer = true;
        this._clearDepth = 1;
        this._clearDepthBuffer = true;
        this._clearStencil = 0;
        this._clearStencilBuffer = true;
        this._cullFaces = true;
        this._farClip = 1000;
        this._flipFaces = false;
        this._fov = 45;
        this._frustumCulling = true;
        this._horizontalFov = false;
        this._layers = [LAYERID_WORLD, LAYERID_DEPTH, LAYERID_SKYBOX, LAYERID_UI, LAYERID_IMMEDIATE];
        this._layersSet = new Set(this._layers);
        this._nearClip = 0.1;
        this._node = null;
        this._orthoHeight = 10;
        this._projection = PROJECTION_PERSPECTIVE;
        this._projectionOffset = new Vec2();
        this._rect = new Vec4(0, 0, 1, 1);
        this._renderTarget = null;
        this._scissorRect = new Vec4(0, 0, 1, 1);
        this._scissorRectClear = false; // by default rect is used when clearing. this allows scissorRect to be used when clearing.
        this._aperture = 16.0;
        this._shutter = 1.0 / 1000.0;
        this._sensitivity = 1000;

        this._projMat = new Mat4();
        this._projMatDirty = true;
        this._projMatSkybox = new Mat4(); // projection matrix used by skybox rendering shader is always perspective
        this._viewMat = new Mat4();
        this._viewMatDirty = true;
        this._viewProjMat = new Mat4();
        this._viewProjMatDirty = true;

        // storage of actual matrices used by the shaders, needed by TAA
        this._shaderMatricesVersion = 0;
        this._shaderMatricesFlipY = false;      // flipY of the render target the matrices were stored for
        this._viewProjInverse = new Mat4();     // inverse view projection matrix from the current frame
        this._viewProjCurrent = null;           // view projection matrix from the current frame
        this._viewProjPrevious = new Mat4();    // view projection matrix from the previous frame
        this._jitters = [0, 0, 0, 0];            // jitter values for TAA, 0-1 - current frame, 2-3 - previous frame

        this.frustum = new Frustum();

        // Reusable set of layers to cull for this camera in the current frame. Populated through
        // requestMeshInstanceCull and drained by executeMeshInstanceCull on the renderer's culler;
        // kept on the camera so the per-camera cull state needs no per-frame allocation.
        /** @type {Set<Layer>} */
        this._cullLayers = new Set();

        // Set by XrManager when an XR session takes over this camera: a reference to the manager's
        // live per-view array (matrices, viewports, updated each frame), or null when not in XR.
        // `xrActive` is derived from it. This replaces the previous back-pointer to the XrManager,
        // keeping the scene layer decoupled from the framework XR module.
        /** @type {RenderView[]|null} */
        this._xrViews = null;
        this._xrProperties = {
            horizontalFov: this._horizontalFov,
            fov: this._fov,
            aspectRatio: this._aspectRatio,
            farClip: this._farClip,
            nearClip: this._nearClip
        };
    }

    destroy() {

        this.renderPassColorGrab?.destroy();
        this.renderPassColorGrab = null;

        this.renderPassDepthGrab?.destroy();
        this.renderPassDepthGrab = null;

        this.framePasses.length = 0;
        this.beforePasses.length = 0;
        this.afterPasses.length = 0;

        // the handles can outlive the camera, held by whatever consumes the maps, so they record that
        // their camera is gone instead of just being dropped
        const depthHandle = this.sceneDepthMapHandle;
        depthHandle.texture = null;
        depthHandle.destroyed = true;

        const colorHandle = this.sceneColorMapHandle;
        colorHandle.texture = null;
        colorHandle.destroyed = true;
    }

    /**
     * Publishes the scene depth texture a producer has rendered for this camera, together with how
     * it is encoded. Each producer passes its own encoding, as different producers store the depth
     * differently. The camera parameters, the inverse view projection matrix and the viewport the
     * depth was rendered with are captured as well. The texture is recorded on the handle of this
     * camera, and also set to the global uniform, which holds the depth of whichever camera
     * published last.
     *
     * @param {Texture} texture - The texture the depth was rendered to.
     * @param {number} renderVersion - The render version it was rendered in.
     * @param {boolean} linear - True when the texture stores the linear camera depth, false when it
     * stores the depth buffer values.
     * @param {boolean} packed - True when each linear depth is bit-packed into an RGBA8 texel.
     * @param {boolean} reciprocal - True when the texture stores the reciprocals of the linear
     * depths.
     * @param {boolean} [flipY] - The flipY of the render target the camera rendered the depth with,
     * which the texture matches the layout of. Defaults to false.
     * @ignore
     */
    publishSceneDepthMap(texture, renderVersion, linear, packed, reciprocal, flipY = false) {
        const handle = this.sceneDepthMapHandle;
        handle.texture = texture;
        handle.renderVersion = renderVersion;
        handle.linear = linear;
        handle.packed = linear && packed;
        handle.reciprocal = linear && reciprocal;
        this.fillShaderParams(handle.cameraParams);

        // the matrices the shaders were given this frame, captured when the camera first rendered
        // in it - see Camera#_storeShaderMatrices. When the depth was rendered to a target of the
        // other orientation, the clip space y of those is flipped to match it. A depth published
        // before that, by a pass of the application, gets this frame's matrices computed the same
        // way, without the jitter - see Camera#_centerShaderProjection and Camera#_centerViewInverse.
        // In XR, where the views are rendered with matrices of their own and none are stored, the
        // handle cannot describe them, and keeps the stored matrices as before
        if (this._shaderMatricesVersion === renderVersion) {
            if (this._shaderMatricesFlipY !== !!flipY) {
                handle.viewProjectionInverse.mul2(this._viewProjInverse, Camera._flipYProjectionMatrix);
            } else {
                handle.viewProjectionInverse.copy(this._viewProjInverse);
            }
        } else if (!this._node || this.xrActive) {
            handle.viewProjectionInverse.copy(this._viewProjInverse);
        } else {
            const projMat = this._centerShaderProjection(flipY, _publishProjMat);
            const viewMat = this._centerViewInverse(_publishViewMat).invert();
            handle.viewProjectionInverse.mul2(projMat, viewMat).invert();
        }

        // the viewport the camera rendered to, the way Renderer#setupViewport sets it. WebGPU places
        // it from the top of the target, unless the target stores its rows from the bottom
        // (RENDERTARGET_ORIGIN_BOTTOM), as its flipY reflects
        const { width, height } = texture;
        const rect = this._rect;
        const viewport = handle.viewport;
        const y = Math.floor(rect.y * height);
        viewport[0] = Math.floor(rect.x * width);
        viewport[2] = Math.floor(rect.z * width);
        viewport[3] = Math.floor(rect.w * height);
        viewport[1] = flipY ? y : height - y - viewport[3];

        SceneDepthMapHandle.setUniform(this.device, texture);
    }

    /**
     * Publishes the scene color texture a producer has rendered for this camera, together with how
     * it is encoded. The texture is recorded on the handle of this camera, and also set to the
     * global uniform, which holds the color of whichever camera published last.
     *
     * @param {Texture} texture - The texture the color was rendered to.
     * @param {boolean} gamma - True when the texture stores gamma encoded colors.
     * @ignore
     */
    publishSceneColorMap(texture, gamma) {
        const handle = this.sceneColorMapHandle;
        handle.texture = texture;
        handle.gamma = gamma;

        SceneColorMapHandle.setUniform(this.device, texture);
    }

    /**
     * Store camera matrices required by TAA. Only update them once per frame.
     *
     * @param {Mat4} viewProjMat - The view projection matrix the shaders were given.
     * @param {number} jitterX - The horizontal jitter.
     * @param {number} jitterY - The vertical jitter.
     * @param {number} renderVersion - The render version of the frame.
     * @param {boolean} [flipY] - The flipY of the render target rendered to. Defaults to false.
     * @ignore
     */
    _storeShaderMatrices(viewProjMat, jitterX, jitterY, renderVersion, flipY = false) {
        if (this._shaderMatricesVersion !== renderVersion) {
            this._shaderMatricesVersion = renderVersion;
            this._shaderMatricesFlipY = !!flipY;

            this._viewProjPrevious.copy(this._viewProjCurrent ?? viewProjMat);
            this._viewProjCurrent ??= new Mat4();
            this._viewProjCurrent.copy(viewProjMat);
            this._viewProjInverse.invert(viewProjMat);

            this._jitters[2] = this._jitters[0];
            this._jitters[3] = this._jitters[1];
            this._jitters[0] = jitterX;
            this._jitters[1] = jitterY;
        }
    }

    /**
     * True if the camera clears the full render target. (viewport / scissor are full size)
     */
    get fullSizeClearRect() {
        const rect = this._scissorRectClear ? this.scissorRect : this._rect;
        return rect.x === 0 && rect.y === 0 && rect.z === 1 && rect.w === 1;
    }

    set aspectRatio(newValue) {
        if (this._aspectRatio !== newValue) {
            this._aspectRatio = newValue;
            this._projMatDirty = true;
        }
    }

    get aspectRatio() {
        if (this.xrActive) return this._xrProperties.aspectRatio;

        // in ASPECT_AUTO mode, always recompute from current inputs (render target / backbuffer
        // size and rect). The computation is trivially cheap, and this avoids a few complexities.
        if (this._aspectRatioMode === ASPECT_AUTO) {
            const newValue = this.calculateAspectRatio();
            if (this._aspectRatio !== newValue) {
                this._aspectRatio = newValue;
                this._projMatDirty = true;
            }
        }
        return this._aspectRatio;
    }

    set aspectRatioMode(newValue) {
        if (this._aspectRatioMode !== newValue) {
            this._aspectRatioMode = newValue;
            this._projMatDirty = true;
        }
    }

    get aspectRatioMode() {
        return this._aspectRatioMode;
    }

    set calculateProjection(newValue) {
        this._calculateProjection = newValue;
        this._projMatDirty = true;
    }

    get calculateProjection() {
        return this._calculateProjection;
    }

    set calculateTransform(newValue) {
        this._calculateTransform = newValue;
    }

    get calculateTransform() {
        return this._calculateTransform;
    }

    set clearColor(newValue) {
        this._clearColor.copy(newValue);
    }

    get clearColor() {
        return this._clearColor;
    }

    /**
     * Sets the clear color of a color attachment of the render target. Attachment 0 is
     * {@link Camera#clearColor}, and the other attachments of a multiple render target clear to the
     * same color unless given their own. Passing null removes the color of an attachment, so it
     * clears to the attachment 0 color again.
     *
     * @param {number} index - The index of the color attachment.
     * @param {Color|null} color - The clear color, or null to clear to the attachment 0 color.
     */
    setClearColor(index, color) {
        Debug.assert(Number.isInteger(index) && index >= 0, `Invalid color attachment index ${index}.`);

        if (index === 0) {
            Debug.assert(color, 'The clear color of the color attachment 0 cannot be removed.');
            this._clearColor.copy(color);
        } else if (color) {
            // stored sparsely, most cameras render to a single color attachment
            this._clearColors ??= [];
            (this._clearColors[index] ??= new Color()).copy(color);
        } else if (this._clearColors) {
            this._clearColors[index] = undefined;
        }
    }

    /**
     * Gets the clear color of a color attachment of the render target.
     *
     * @param {number} index - The index of the color attachment.
     * @returns {Color} The clear color of the attachment.
     */
    getClearColor(index) {
        return this._clearColors?.[index] ?? this._clearColor;
    }

    set clearColorBuffer(newValue) {
        this._clearColorBuffer = newValue;
    }

    get clearColorBuffer() {
        return this._clearColorBuffer;
    }

    set clearDepth(newValue) {
        this._clearDepth = newValue;
    }

    get clearDepth() {
        return this._clearDepth;
    }

    set clearDepthBuffer(newValue) {
        this._clearDepthBuffer = newValue;
    }

    get clearDepthBuffer() {
        return this._clearDepthBuffer;
    }

    set clearStencil(newValue) {
        this._clearStencil = newValue;
    }

    get clearStencil() {
        return this._clearStencil;
    }

    set clearStencilBuffer(newValue) {
        this._clearStencilBuffer = newValue;
    }

    get clearStencilBuffer() {
        return this._clearStencilBuffer;
    }

    /**
     * Sets the planes that clip what the camera renders, in world space. The planes are copied.
     * See {@link CameraComponent#clippingPlanes}.
     *
     * @type {Plane[]}
     */
    set clippingPlanes(value) {
        Debug.assert(!value || value.length <= MAX_CLIP_PLANES,
            `CameraComponent#clippingPlanes supports up to ${MAX_CLIP_PLANES} planes, the rest ` +
            'are ignored.');
        this._clipPlanes.set(value);
        this._updateClipPlanes();
    }

    get clippingPlanes() {
        return this._clipPlanes.returned;
    }

    /**
     * Sets whether only the parts behind all of the {@link Camera#clippingPlanes} are clipped,
     * instead of the parts behind any of them.
     *
     * @type {boolean}
     */
    set clipIntersection(value) {
        if (this._clipPlanes.intersection !== value) {
            this._clipPlanes.intersection = value;
            this._updateClipPlanes();
        }
    }

    get clipIntersection() {
        return this._clipPlanes.intersection;
    }

    /**
     * Writes the clipping into the uniforms the shader reads, from the planes as they were
     * assigned, and enables the clipping shader code when there is any plane.
     *
     * @private
     */
    _updateClipPlanes() {
        const clipPlanes = this._clipPlanes;
        clipPlanes.updateUniforms();
        this.shaderParams.clipPlanes = clipPlanes.assigned.length > 0;
    }

    set cullFaces(newValue) {
        this._cullFaces = newValue;
    }

    get cullFaces() {
        return this._cullFaces;
    }

    set farClip(newValue) {
        if (this._farClip !== newValue) {
            this._farClip = newValue;
            this._projMatDirty = true;
        }
    }

    get farClip() {
        return (this.xrActive) ? this._xrProperties.farClip : this._farClip;
    }

    set flipFaces(newValue) {
        this._flipFaces = newValue;
    }

    get flipFaces() {
        return this._flipFaces;
    }

    set fov(newValue) {
        if (this._fov !== newValue) {
            this._fov = newValue;
            this._projMatDirty = true;
        }
    }

    get fov() {
        return (this.xrActive) ? this._xrProperties.fov : this._fov;
    }

    set frustumCulling(newValue) {
        this._frustumCulling = newValue;
    }

    get frustumCulling() {
        return this._frustumCulling;
    }

    /**
     * Sets whether the camera renders with a reversed depth buffer, see
     * {@link CameraComponent#reverseZ}. The setting is kept on a device not supporting it (see
     * {@link GraphicsDevice#supportsReverseZ}), which renders without it.
     *
     * @type {boolean}
     */
    set reverseZ(value) {
        Debug.call(() => {
            if (value && !this.device.supportsReverseZ) {
                Debug.warnOnce('Camera#reverseZ is not supported by the device (GraphicsDevice#supportsReverseZ), rendering without it.');
            }
        });
        this._reverseZ = value;
    }

    /**
     * Gets whether the camera is set to render with a reversed depth buffer. See
     * {@link Camera#reverseZActive} for whether it renders with it at the moment.
     *
     * @type {boolean}
     */
    get reverseZ() {
        return this._reverseZ;
    }

    /**
     * True when the camera renders with a reversed depth buffer: the depth is 1 at the near plane
     * and 0 at the far plane, and the device reverses the depth clears and the depth tests of the
     * camera. This is {@link Camera#reverseZ}, unless the device does not support it (see
     * {@link GraphicsDevice#supportsReverseZ}), or the camera renders the views of an XR session,
     * whose projections are not reversed.
     *
     * @type {boolean}
     */
    get reverseZActive() {
        return this._reverseZ && this.device.supportsReverseZ && !this.xrActive;
    }

    set horizontalFov(newValue) {
        if (this._horizontalFov !== newValue) {
            this._horizontalFov = newValue;
            this._projMatDirty = true;
        }
    }

    get horizontalFov() {
        return (this.xrActive) ? this._xrProperties.horizontalFov : this._horizontalFov;
    }

    set layers(newValue) {
        this._layers = newValue.slice(0);
        this._layersSet = new Set(this._layers);
    }

    /**
     * Gets the layer IDs this camera renders. Use the setter to replace the array; do not mutate
     * the returned array.
     *
     * @type {ReadonlyArray<number>}
     */
    get layers() {
        return this._layers;
    }

    get layersSet() {
        return this._layersSet;
    }

    set nearClip(newValue) {
        if (this._nearClip !== newValue) {
            this._nearClip = newValue;
            this._projMatDirty = true;
        }
    }

    get nearClip() {
        return (this.xrActive) ? this._xrProperties.nearClip : this._nearClip;
    }

    set node(newValue) {
        this._node = newValue;
    }

    get node() {
        return this._node;
    }

    set orthoHeight(newValue) {
        if (this._orthoHeight !== newValue) {
            this._orthoHeight = newValue;
            this._projMatDirty = true;
        }
    }

    get orthoHeight() {
        return this._orthoHeight;
    }

    set projection(newValue) {
        if (this._projection !== newValue) {
            this._projection = newValue;
            this._projMatDirty = true;
        }
    }

    get projection() {
        return this._projection;
    }

    get projectionMatrix() {
        this._evaluateProjectionMatrix();
        return this._projMat;
    }

    set projectionOffset(newValue) {
        this._projectionOffset.copy(newValue);
        this._projMatDirty = true;
    }

    get projectionOffset() {
        return this._projectionOffset;
    }

    set rect(newValue) {
        this._rect.copy(newValue);
        this._projMatDirty = true;
    }

    get rect() {
        return this._rect;
    }

    set renderTarget(newValue) {
        this._renderTarget = newValue;
        this._projMatDirty = true;
    }

    get renderTarget() {
        return this._renderTarget;
    }

    set scissorRect(newValue) {
        this._scissorRect.copy(newValue);
    }

    get scissorRect() {
        return this._scissorRect;
    }

    get viewMatrix() {
        if (this._viewMatDirty) {
            const wtm = this._node.getWorldTransform();
            this._viewMat.copy(wtm).invert();
            this._viewMatDirty = false;
        }
        return this._viewMat;
    }

    set aperture(newValue) {
        this._aperture = newValue;
    }

    get aperture() {
        return this._aperture;
    }

    set sensitivity(newValue) {
        this._sensitivity = newValue;
    }

    get sensitivity() {
        return this._sensitivity;
    }

    set shutter(newValue) {
        this._shutter = newValue;
    }

    get shutter() {
        return this._shutter;
    }

    /**
     * Sets the list of {@link RenderView}s this camera renders with (one per XR eye/screen), or
     * null when not rendering an XR session. Set by the XR manager.
     *
     * @param {RenderView[]|null} value - The per-view list, or null when not in XR.
     */
    set xrViews(value) {
        // the projection source switches between XR and non-XR when XR activeness changes, so the
        // cached projection matrix must be invalidated on that transition
        if ((value !== null) !== (this._xrViews !== null)) {
            this._projMatDirty = true;
        }
        this._xrViews = value;
    }

    /**
     * @type {RenderView[]|null}
     */
    get xrViews() {
        return this._xrViews;
    }

    /**
     * True while an XR session owns this camera (equivalent to {@link Camera#xrViews} being set).
     *
     * @type {boolean}
     */
    get xrActive() {
        return this._xrViews !== null;
    }

    /**
     * Registers a layer to be culled for this camera in the current frame. Used by the renderer's
     * request/execute mesh-instance culling.
     *
     * @param {Layer} layer - The layer to cull for this camera.
     * @returns {boolean} True if this is the first layer registered for this camera this frame,
     * letting the caller track the camera exactly once.
     * @ignore
     */
    addCullLayer(layer) {
        const first = this._cullLayers.size === 0;
        this._cullLayers.add(layer);
        return first;
    }

    /**
     * Gets the set of layers registered to be culled for this camera in the current frame. For
     * read-only iteration; use {@link Camera#addCullLayer} and {@link Camera#clearCullLayers} to
     * mutate it.
     *
     * @type {Set<Layer>}
     * @ignore
     */
    get cullLayers() {
        return this._cullLayers;
    }

    /**
     * Clears the set of layers registered to be culled for this camera, called once the camera's
     * culling has been performed.
     *
     * @ignore
     */
    clearCullLayers() {
        this._cullLayers.clear();
    }

    /**
     * Calculates the aspect ratio that should be used for the camera, based on the size of the
     * given render target (or the backbuffer if no render target is given), and the camera's
     * `rect`. The `rect` is included so that a camera rendering into a sub-region of a render
     * target gets the aspect ratio of the actual rendered pixel area (important for split-screen
     * and similar setups, otherwise rendering would appear stretched).
     *
     * @param {RenderTarget|null} [rt] - Optional render target. If unspecified, the camera's
     * own render target (or, if that is also null, the backbuffer) is used.
     * @returns {number} The computed aspect ratio.
     */
    calculateAspectRatio(rt) {
        const target = rt ?? this._renderTarget;
        const width = target ? target.width : this.device.width;
        const height = target ? target.height : this.device.height;
        return (width * this._rect.z) / (height * this._rect.w);
    }

    /**
     * Creates a duplicate of the camera.
     *
     * @returns {Camera} A cloned Camera.
     */
    clone() {
        return new Camera(this.device).copy(this);
    }

    /**
     * Copies one camera to another.
     *
     * @param {Camera} other - Camera to copy.
     * @returns {Camera} Self for chaining.
     */
    copy(other) {
        // We aren't using the getters and setters because there is additional logic
        // around using WebXR in the getters for these properties so that functions
        // like screenToWorld work correctly with other systems like the UI input
        // system
        this._aspectRatio = other._aspectRatio;
        this._farClip = other._farClip;
        this._fov = other._fov;
        this._horizontalFov = other._horizontalFov;
        this._nearClip = other._nearClip;

        this._xrProperties.aspectRatio = other._xrProperties.aspectRatio;
        this._xrProperties.farClip = other._xrProperties.farClip;
        this._xrProperties.fov = other._xrProperties.fov;
        this._xrProperties.horizontalFov = other._xrProperties.horizontalFov;
        this._xrProperties.nearClip = other._xrProperties.nearClip;

        this.aspectRatioMode = other.aspectRatioMode;
        this.calculateProjection = other.calculateProjection;
        this.calculateTransform = other.calculateTransform;
        this.clearColor = other.clearColor;
        this._clearColors = null;
        other._clearColors?.forEach((color, index) => this.setClearColor(index, color));
        this.clearColorBuffer = other.clearColorBuffer;
        this.clearDepth = other.clearDepth;
        this.clearDepthBuffer = other.clearDepthBuffer;
        this.clearStencil = other.clearStencil;
        this.clearStencilBuffer = other.clearStencilBuffer;
        this.cullFaces = other.cullFaces;
        this.flipFaces = other.flipFaces;
        this.frustumCulling = other.frustumCulling;
        this.renderBackground = other.renderBackground;
        this.reverseZ = other.reverseZ;
        this.layers = other.layers;
        this.orthoHeight = other.orthoHeight;
        this.projection = other.projection;
        this.projectionOffset = other.projectionOffset;
        this.rect = other.rect;
        this.renderTarget = other.renderTarget;
        this.scissorRect = other.scissorRect;
        this.aperture = other.aperture;
        this.shutter = other.shutter;
        this.sensitivity = other.sensitivity;
        this.sceneColorMapMipmaps = other.sceneColorMapMipmaps;
        this.sceneColorMapMipmapFilter = other.sceneColorMapMipmapFilter;

        this._clipPlanes.copy(other._clipPlanes);
        this._updateClipPlanes();

        this.shaderPassInfo = other.shaderPassInfo;
        this.jitter = other.jitter;
        this.exposureScale = other.exposureScale;

        this._projMatDirty = true;

        return this;
    }

    _enableRenderPassColorGrab(device, enable) {
        if (enable) {
            if (!this.renderPassColorGrab) {
                this.renderPassColorGrab = new FramePassColorGrab(device, this);
            }
        } else {
            this.renderPassColorGrab?.destroy();
            this.renderPassColorGrab = null;
        }
    }

    _enableRenderPassDepthGrab(device, renderer, enable) {
        if (enable) {
            if (!this.renderPassDepthGrab) {
                this.renderPassDepthGrab = new FramePassDepthGrab(device, this);
            }
        } else {
            this.renderPassDepthGrab?.destroy();
            this.renderPassDepthGrab = null;
        }
    }

    _updateViewProjMat() {
        if (this._projMatDirty || this._viewMatDirty || this._viewProjMatDirty) {
            this._viewProjMat.mul2(this.projectionMatrix, this.viewMatrix);
            this._viewProjMatDirty = false;
        }
    }

    /**
     * Refreshes the derived per-view matrices of all {@link Camera#xrViews}, using this camera's
     * parent world transform. The renderer, the gsplat passes and {@link Camera#updateXrFrustum}
     * call this before reading the per-view matrices.
     *
     * Note: this recomputes on every call. Within a frame the parent transform is stable, so the
     * several calls per frame could be collapsed to a single recompute by guarding on
     * `device.renderVersion` (as {@link Camera#_storeShaderMatrices} does) - left as a future
     * optimization, as it needs checking against cameras that render multiple times per frame
     * (e.g. multiple render targets).
     */
    updateViewTransforms() {
        const views = this.xrViews;
        if (!views) {
            return;
        }
        const parentWorldTransform = this._node?.parent?.getWorldTransform() ?? null;
        for (let i = 0; i < views.length; i++) {
            views[i].updateTransforms(parentWorldTransform);
        }
    }

    /**
     * Updates {@link Camera#frustum} to the combined volume of all XR views, to avoid culling
     * objects visible in any view (e.g. the right edge of the right eye in stereo rendering).
     * The views are merged conservatively via {@link Frustum#add}, which handles the asymmetric
     * per-eye projections real headsets report (matching planes of the two eyes have different
     * normals, so a simple outermost-plane selection would over-cull at a distance).
     *
     * @returns {boolean} True when XR views were present and the frustum was updated, false
     * otherwise (the caller should fall back to the mono frustum path).
     * @ignore
     */
    updateXrFrustum() {
        const views = this.xrViews;
        if (!views?.length) {
            return false;
        }

        // culling runs before the renderer refreshes the derived per-view matrices, so refresh them
        // here, for the current pose of the views and transform of the camera's parent
        this.updateViewTransforms();

        // first view establishes the base frustum
        _xrViewProjMat.mul2(views[0].projMat, views[0].viewOffMat);
        this.frustum.setFromMat4(_xrViewProjMat);

        // for additional views, expand the frustum to encompass all views
        for (let v = 1; v < views.length; v++) {
            _xrViewProjMat.mul2(views[v].projMat, views[v].viewOffMat);
            _xrViewFrustum.setFromMat4(_xrViewProjMat);
            this.frustum.add(_xrViewFrustum);
        }
        return true;
    }

    /**
     * Evaluates the projection matrix of the combined (VIEW_CENTER) view, the way the renderer
     * uses it: {@link Camera#projectionMatrix}, with {@link Camera#calculateProjection} applied to
     * it when set. Neither the flipY / depth range adjustment of
     * {@link Camera.applyShaderProjectionTransform} nor any jitter is applied.
     *
     * @returns {Mat4} The projection matrix of the camera, which calculateProjection updates in
     * place.
     * @ignore
     */
    _centerProjection() {
        const projMat = this.projectionMatrix;
        if (this.calculateProjection) {
            this.calculateProjection(projMat, VIEW_CENTER);
        }
        return projMat;
    }

    /**
     * Evaluates the projection matrix of the combined (VIEW_CENTER) view the renderer gives the
     * shaders of this camera: {@link Camera#_centerProjection}, with the flipY and depth range
     * adjustment of {@link Camera.applyShaderProjectionTransform}, and the depth of reverse-z when
     * the camera renders with it (see {@link Camera#reverseZActive}). The jitter is not applied.
     *
     * @param {boolean} flipY - The flipY of the render target rendered to.
     * @param {Mat4} out - Receives the matrix.
     * @returns {Mat4} The out matrix.
     * @ignore
     */
    _centerShaderProjection(flipY, out) {
        Camera.applyShaderProjectionTransform(this._centerProjection(), out, flipY, this.device.isWebGPU);
        return this._applyReverseZDepth(out);
    }

    /**
     * Writes the depth of reverse-z to a projection of this camera built by
     * {@link Camera.applyShaderProjectionTransform}, when the camera renders with it (see
     * {@link Camera#reverseZActive}), and leaves the projection as it is otherwise. This is the
     * depth of the projection the renderer gives the shaders of the camera (see
     * {@link Camera#_centerShaderProjection}), which the passes computing clip positions for the
     * camera on their own, such as the projector of gaussian splats, need to match.
     *
     * @param {Mat4} out - The projection, modified in place.
     * @returns {Mat4} The out matrix.
     * @ignore
     */
    _applyReverseZDepth(out) {

        // reverse-z: the depth of a built-in projection is computed from the clip planes, which
        // keeps the far plane in place with a small near clip and a large far clip, while a
        // projection the application calculates is reversed from its own terms
        if (this.reverseZActive) {
            if (this.calculateProjection) {
                Camera.reverseClipDepth(out, out);
            } else {
                Camera.setReverseZDepth(out, this.projection === PROJECTION_PERSPECTIVE, this.nearClip, this.farClip);
            }
        }
        return out;
    }

    /**
     * Evaluates the inverse view matrix of the combined (VIEW_CENTER) view, the way the renderer
     * uses it: from {@link Camera#calculateTransform} when set, otherwise from the world position
     * and rotation of the camera's node, without its scale.
     *
     * @param {Mat4} out - Receives the matrix.
     * @returns {Mat4} The out matrix.
     * @ignore
     */
    _centerViewInverse(out) {
        if (this.calculateTransform) {
            this.calculateTransform(out, VIEW_CENTER);
        } else {
            out.setTRS(this._node.getPosition(), this._node.getRotation(), Vec3.ONE);
        }
        return out;
    }

    /**
     * Updates {@link Camera#frustum} for the camera's current transform and projection, for
     * visibility culling. Uses the combined (VIEW_CENTER) view; XR cameras delegate to
     * {@link Camera#updateXrFrustum}. Honors the {@link Camera#calculateProjection} and
     * {@link Camera#calculateTransform} overrides.
     *
     * @ignore
     */
    updateFrustum() {

        // XR: combined frustum from all views (avoids culling objects visible in only one eye)
        if (this.updateXrFrustum()) {
            return;
        }

        const projMat = this._centerProjection();
        const viewMat = this._centerViewInverse(_frustumViewMat).invert();
        _frustumViewProjMat.mul2(projMat, viewMat);
        this.frustum.setFromMat4(_frustumViewProjMat);
    }

    /**
     * Convert a point from 3D world space to 2D canvas pixel space based on the camera's rect.
     *
     * @param {Vec3} worldCoord - The world space coordinate to transform.
     * @param {number} cw - The width of PlayCanvas' canvas element.
     * @param {number} ch - The height of PlayCanvas' canvas element.
     * @param {Vec3} [screenCoord] - 3D vector to receive screen coordinate result.
     * @returns {Vec3} The screen space coordinate.
     */
    worldToScreen(worldCoord, cw, ch, screenCoord = new Vec3()) {
        this._updateViewProjMat();
        this._viewProjMat.transformPoint(worldCoord, screenCoord);

        // calculate w co-coord
        const vpm = this._viewProjMat.data;
        const w = worldCoord.x * vpm[3] +
                worldCoord.y * vpm[7] +
                worldCoord.z * vpm[11] +
                           1 * vpm[15];

        // convert normalized clip space to screen space [0, 1]
        screenCoord.x = (screenCoord.x / w + 1) * 0.5;
        screenCoord.y = (1 - screenCoord.y / w) * 0.5;

        // convert screen space [0, 1] to pixel space based on camera rect
        const { x: rx, y: ry, z: rw, w: rh } = this._rect;
        screenCoord.x = screenCoord.x * rw * cw + rx * cw;
        screenCoord.y = screenCoord.y * rh * ch + (1 - ry - rh) * ch;

        return screenCoord;
    }

    /**
     * Convert a point from 2D canvas pixel space to 3D world space based on the camera's rect.
     *
     * @param {number} x - X coordinate on PlayCanvas' canvas element.
     * @param {number} y - Y coordinate on PlayCanvas' canvas element.
     * @param {number} z - The distance from the camera in world space to create the new point.
     * @param {number} cw - The width of PlayCanvas' canvas element.
     * @param {number} ch - The height of PlayCanvas' canvas element.
     * @param {Vec3} [worldCoord] - 3D vector to receive world coordinate result.
     * @returns {Vec3} The world space coordinate.
     */
    screenToWorld(x, y, z, cw, ch, worldCoord = new Vec3()) {
        // Calculate the screen click as a point on the far plane of the normalized device coordinate 'box' (z=1)
        const { x: rx, y: ry, z: rw, w: rh } = this._rect;
        const range = this.farClip - this.nearClip;
        _deviceCoord.set(
            (x - rx * cw) / (rw * cw),
            1 - (y - (1 - ry - rh) * ch) / (rh * ch),
            z / range
        );
        _deviceCoord.mulScalar(2);
        _deviceCoord.sub(Vec3.ONE);

        if (this._projection === PROJECTION_PERSPECTIVE) {

            // calculate half width and height at the near clip plane
            Mat4._getPerspectiveHalfSize(_halfSize, this.fov, this.aspectRatio, this.nearClip, this.horizontalFov);

            // scale by normalized screen coordinates, taking the projection offset into account
            // (the offset is ignored in XR, where projection matrices are supplied by the XR system)
            const offset = this.xrActive ? Vec2.ZERO : this._projectionOffset;
            _halfSize.x *= _deviceCoord.x + offset.x;
            _halfSize.y *= _deviceCoord.y + offset.y;

            // transform to world space
            const invView = this._node.getWorldTransform();
            _halfSize.z = -this.nearClip;
            invView.transformPoint(_halfSize, _point);

            // point along camera->_point ray at distance z from the camera
            const cameraPos = this._node.getPosition();
            worldCoord.sub2(_point, cameraPos);
            worldCoord.normalize();
            worldCoord.mulScalar(z);
            worldCoord.add(cameraPos);

        } else {

            this._updateViewProjMat();
            _invViewProjMat.copy(this._viewProjMat).invert();

            // Transform to world space
            _invViewProjMat.transformPoint(_deviceCoord, worldCoord);
        }

        return worldCoord;
    }

    _evaluateProjectionMatrix() {
        // in ASPECT_AUTO, reading the aspectRatio getter recomputes it from current inputs
        // and marks _projMatDirty if the value changed (e.g. after a backbuffer resize with
        // no other input changes)
        const aspect = this.aspectRatio;
        if (this._projMatDirty) {
            const offset = this._projectionOffset;
            if (this._projection === PROJECTION_PERSPECTIVE) {
                this._projMat.setPerspective(this.fov, aspect, this.nearClip, this.farClip, this.horizontalFov);

                // off-center projection - the offset is directly the frustum off-center terms
                // (right+left)/(right-left) and (top+bottom)/(top-bottom), in half-frustum units
                this._projMat.data[8] = offset.x;
                this._projMat.data[9] = offset.y;
                this._projMatSkybox.copy(this._projMat);
            } else {
                const y = this._orthoHeight;
                const x = y * aspect;
                this._projMat.setOrtho(-x, x, -y, y, this.nearClip, this.farClip);

                // off-center projection - translate the ortho window by the offset in half-window
                // units, matching the perspective sign convention
                this._projMat.data[12] = -offset.x;
                this._projMat.data[13] = -offset.y;
                this._projMatSkybox.setPerspective(this.fov, aspect, this.nearClip, this.farClip);
                this._projMatSkybox.data[8] = offset.x;
                this._projMatSkybox.data[9] = offset.y;
            }

            this._projMatDirty = false;
        }
    }

    getProjectionMatrixSkybox() {
        this._evaluateProjectionMatrix();
        return this._projMatSkybox;
    }

    getExposure() {
        const ev100 = Math.log2((this._aperture * this._aperture) / this._shutter * 100.0 / this._sensitivity);
        return 1.0 / (Math.pow(2.0, ev100) * 1.2);
    }

    // returns estimated size of the sphere on the screen in range of [0..1]
    // 0 - infinitely small, 1 - full screen or larger
    getScreenSize(sphere) {

        if (this._projection === PROJECTION_PERSPECTIVE) {

            // camera to sphere distance
            const distance = this._node.getPosition().distance(sphere.center);

            // if we're inside the sphere
            if (distance < sphere.radius) {
                return 1;
            }

            // The view-angle of the bounding sphere rendered on screen
            const viewAngle = Math.asin(sphere.radius / distance);

            // This assumes the near clipping plane is at a distance of 1
            const sphereViewHeight = Math.tan(viewAngle);

            // The size of (half) the screen if the near clipping plane is at a distance of 1
            const screenViewHeight = Math.tan((this.fov / 2) * math.DEG_TO_RAD);

            // The ratio of the geometry's screen size compared to the actual size of the screen
            return Math.min(sphereViewHeight / screenViewHeight, 1);

        }

        // ortho
        return math.clamp(sphere.radius / this._orthoHeight, 0, 1);
    }

    /**
     * Returns an array of corners of the frustum of the camera in the local coordinate system of the camera.
     *
     * @param {number} [near] - Near distance for the frustum points. Defaults to the near clip distance of the camera.
     * @param {number} [far] - Far distance for the frustum points. Defaults to the far clip distance of the camera.
     * @returns {Vec3[]} - An array of corners, using a global storage space.
     */
    getFrustumCorners(near = this.nearClip, far = this.farClip) {

        const fov = this.fov * math.DEG_TO_RAD;
        const offset = this.xrActive ? Vec2.ZERO : this._projectionOffset;
        let x, y;

        if (this.projection === PROJECTION_PERSPECTIVE) {
            if (this.horizontalFov) {
                x = near * Math.tan(fov / 2.0);
                y = x / this.aspectRatio;
            } else {
                y = near * Math.tan(fov / 2.0);
                x = y * this.aspectRatio;
            }
        } else {
            y = this._orthoHeight;
            x = y * this.aspectRatio;
        }

        // center of the projection window, offset for off-center projections
        let cx = offset.x * x;
        let cy = offset.y * y;

        const points = _frustumPoints;
        points[0].x = cx + x;
        points[0].y = cy - y;
        points[0].z = -near;
        points[1].x = cx + x;
        points[1].y = cy + y;
        points[1].z = -near;
        points[2].x = cx - x;
        points[2].y = cy + y;
        points[2].z = -near;
        points[3].x = cx - x;
        points[3].y = cy - y;
        points[3].z = -near;

        if (this._projection === PROJECTION_PERSPECTIVE) {
            if (this.horizontalFov) {
                x = far * Math.tan(fov / 2.0);
                y = x / this.aspectRatio;
            } else {
                y = far * Math.tan(fov / 2.0);
                x = y * this.aspectRatio;
            }
            cx = offset.x * x;
            cy = offset.y * y;
        }
        points[4].x = cx + x;
        points[4].y = cy - y;
        points[4].z = -far;
        points[5].x = cx + x;
        points[5].y = cy + y;
        points[5].z = -far;
        points[6].x = cx - x;
        points[6].y = cy + y;
        points[6].z = -far;
        points[7].x = cx - x;
        points[7].y = cy - y;
        points[7].z = -far;

        return points;
    }

    /**
     * Sets XR camera properties that should be derived physical camera in {@link XrManager}.
     *
     * @param {object} [properties] - Properties object.
     * @param {number} [properties.aspectRatio] - Aspect ratio.
     * @param {number} [properties.farClip] - Far clip.
     * @param {number} [properties.fov] - Field of view.
     * @param {boolean} [properties.horizontalFov] - Enable horizontal field of view.
     * @param {number} [properties.nearClip] - Near clip.
     */
    setXrProperties(properties) {
        Object.assign(this._xrProperties, properties);
        this._projMatDirty = true;
    }

    /**
     * Fills the provided array with camera parameters for use in shaders.
     * The array format is: [1/far, far, near, isOrtho].
     *
     * @param {Float32Array} output - Array to fill with camera parameters.
     * @returns {Float32Array} The output array.
     * @ignore
     */
    fillShaderParams(output) {
        const f = this._farClip;
        output[0] = 1 / f;
        output[1] = f;
        output[2] = this._nearClip;
        output[3] = this._projection === PROJECTION_ORTHOGRAPHIC ? 1 : 0;
        return output;
    }
}

export { Camera };
