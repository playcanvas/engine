import { Debug } from '../../../core/debug.js';
import { PIXELFORMAT_DEPTH, PIXELFORMAT_DEPTH16, PIXELFORMAT_DEPTHSTENCIL } from '../../../platform/graphics/constants.js';
import { LAYERID_UI, LAYERID_DEPTH, SHADER_FORWARD } from '../../../scene/constants.js';
import { Camera } from '../../../scene/camera.js';
import { ShaderPass } from '../../../scene/shader-pass.js';
import { Component } from '../component.js';
import { PostEffectQueue } from './post-effect-queue.js';

/**
 * @import { CameraComponentSystem } from './system.js'
 * @import { Color } from '../../../core/math/color.js'
 * @import { Entity } from '../../entity.js'
 * @import { EventHandle } from '../../../core/event-handle.js'
 * @import { Frustum } from '../../../core/shape/frustum.js'
 * @import { LayerComposition } from '../../../scene/composition/layer-composition.js'
 * @import { Layer } from '../../../scene/layer.js'
 * @import { Mat4 } from '../../../core/math/mat4.js'
 * @import { Plane } from '../../../core/shape/plane.js'
 * @import { ComputePass } from '../../../platform/graphics/compute-pass.js'
 * @import { FramePass } from '../../../platform/graphics/frame-pass.js'
 * @import { RenderTarget } from '../../../platform/graphics/render-target.js'
 * @import { SceneColorMapHandle } from '../../../platform/graphics/scene-color-map-handle.js'
 * @import { SceneDepthMapHandle } from '../../../platform/graphics/scene-depth-map-handle.js'
 * @import { Texture } from '../../../platform/graphics/texture.js'
 * @import { FogParams } from '../../../scene/fog-params.js'
 * @import { Vec2 } from '../../../core/math/vec2.js'
 * @import { Vec3 } from '../../../core/math/vec3.js'
 * @import { Vec4 } from '../../../core/math/vec4.js'
 * @import { XrErrorCallback } from '../../xr/xr-manager.js'
 */

/**
 * @callback CalculateMatrixCallback
 * Callback used by {@link CameraComponent#calculateTransform} and {@link CameraComponent#calculateProjection}.
 * @param {Mat4} transformMatrix - Output of the function.
 * @param {number} view - Type of view. Can be {@link VIEW_CENTER}, {@link VIEW_LEFT} or
 * {@link VIEW_RIGHT}. Left and right are only used in stereo rendering.
 * @returns {void}
 */

/**
 * The CameraComponent enables an {@link Entity} to render the scene. A scene requires at least
 * one enabled camera component to be rendered. The camera's view direction is along the negative
 * z-axis of the owner entity.
 *
 * Note that multiple camera components can be enabled simultaneously (for split-screen or
 * offscreen rendering, for example).
 *
 * You should never need to use the CameraComponent constructor directly. To add a CameraComponent
 * to an {@link Entity}, use {@link Entity#addComponent}:
 *
 * ```javascript
 * const entity = new Entity();
 * entity.addComponent('camera', {
 *     nearClip: 1,
 *     farClip: 100,
 *     fov: 55
 * });
 * ```
 *
 * Once the CameraComponent is added to the entity, you can access it via the {@link Entity#camera}
 * property:
 *
 * ```javascript
 * entity.camera.nearClip = 2; // Set the near clip of the camera
 *
 * console.log(entity.camera.nearClip); // Get the near clip of the camera
 * ```
 *
 * For ready-made camera behavior, attach the `CameraControls` script from
 * `playcanvas/scripts/esm/camera-controls.mjs`, which provides orbit, fly and pan driven by mouse,
 * touch and gamepad input.
 *
 * Relevant Engine API examples:
 *
 * - [First Person Camera](https://playcanvas.github.io/#/camera/first-person)
 * - [Fly Camera](https://playcanvas.github.io/#/camera/fly)
 * - [Multiple Cameras](https://playcanvas.github.io/#/camera/multi)
 * - [Orbit Camera](https://playcanvas.github.io/#/camera/orbit)
 *
 * @hideconstructor
 * @category Graphics
 */
class CameraComponent extends Component {
    /**
     * Custom function that is called when postprocessing should execute.
     *
     * @type {Function|null}
     * @ignore
     */
    onPostprocessing = null;

    /**
     * A counter of requests of depth map rendering.
     *
     * @private
     */
    _renderSceneDepthMap = 0;

    /**
     * A counter of requests of color map rendering.
     *
     * @private
     */
    _renderSceneColorMap = 0;

    /** @private */
    _sceneDepthMapRequested = false;

    /** @private */
    _sceneColorMapRequested = false;

    /** @private */
    _priority = 0;

    /**
     * Layer id at which the postprocessing stops for the camera.
     *
     * @type {number}
     * @private
     */
    _disablePostEffectsLayer = LAYERID_UI;

    /**
     * @type {Camera}
     * @private
     */
    _camera;

    /**
     * @type {EventHandle|null}
     * @private
     */
    _evtLayersChanged = null;

    /**
     * @type {EventHandle|null}
     * @private
     */
    _evtLayerAdded = null;

    /**
     * @type {EventHandle|null}
     * @private
     */
    _evtLayerRemoved = null;

    /**
     * Create a new CameraComponent instance.
     *
     * @param {CameraComponentSystem} system - The ComponentSystem that created this Component.
     * @param {Entity} entity - The Entity that this Component is attached to.
     */
    constructor(system, entity) {
        super(system, entity);

        this._camera = new Camera(system.app.graphicsDevice);
        this._camera.node = entity;

        // postprocessing management
        this._postEffects = new PostEffectQueue(system.app, this);
    }

    /**
     * Sets the name of the shader pass the camera will use when rendering.
     *
     * In addition to existing names (see the parameter description), a new name can be specified,
     * which creates a new shader pass with the given name. The name provided can only use
     * alphanumeric characters and underscores. When a shader is compiled for the new pass, a define
     * is added to the shader. For example, if the name is 'custom_rendering', the define
     * 'CUSTOM_RENDERING_PASS' is added to the shader, allowing the shader code to conditionally
     * execute code only when that shader pass is active.
     *
     * Another instance where this approach may prove useful is when a camera needs to render a more
     * cost-effective version of shaders, such as when creating a reflection texture. To accomplish
     * this, a callback on the material that triggers during shader compilation can be used. This
     * callback can modify the shader generation options specifically for this shader pass.
     *
     * ```javascript
     * const shaderPassId = camera.setShaderPass('custom_rendering');
     *
     * material.onUpdateShader = function (options) {
     *     if (options.pass === shaderPassId) {
     *         options.litOptions.normalMapEnabled = false;
     *         options.litOptions.useSpecular = false;
     *     }
     *     return options;
     * };
     * ```
     *
     * @param {string} name - The name of the shader pass. Defaults to undefined, which is
     * equivalent to {@link SHADERPASS_FORWARD}. Can be:
     *
     * - {@link SHADERPASS_FORWARD}
     * - {@link SHADERPASS_ALBEDO}
     * - {@link SHADERPASS_OPACITY}
     * - {@link SHADERPASS_WORLDNORMAL}
     * - {@link SHADERPASS_SPECULARITY}
     * - {@link SHADERPASS_GLOSS}
     * - {@link SHADERPASS_METALNESS}
     * - {@link SHADERPASS_AO}
     * - {@link SHADERPASS_EMISSION}
     * - {@link SHADERPASS_LIGHTING}
     * - {@link SHADERPASS_UV0}
     *
     * The returned index can be used with {@link MeshInstance#shaderPassMask} to control which mesh
     * instances are rendered in this pass.
     *
     * @returns {number} The id of the shader pass.
     */
    setShaderPass(name) {
        const shaderPass =  ShaderPass.get(this.system.app.graphicsDevice);
        const shaderPassInfo = name ? shaderPass.allocate(name, {
            isForward: true
        }) : null;
        this._camera.shaderPassInfo = shaderPassInfo;

        // without a name the camera renders the forward pass, which is also the index the
        // renderer falls back to for a camera with no shader pass info
        return shaderPassInfo?.index ?? SHADER_FORWARD;
    }

    /**
     * Shader pass name.
     *
     * @returns {string|undefined} The name of the shader pass, or undefined if no shader pass is set.
     */
    getShaderPass() {
        return this._camera.shaderPassInfo?.name;
    }

    /**
     * Sets the frame passes the camera uses for rendering, instead of its default rendering. They
     * execute in the order of the array, and a {@link RenderPassForward} among them renders layers
     * of the scene with the camera, see its example. Set this to null to return to the default
     * behavior. The camera does not destroy the passes: whoever adds a pass removes it from the
     * list, and destroys it.
     *
     * @param {FramePass[]|null} passes - The frame passes, or null for the default behavior.
     */
    set framePasses(passes) {
        this._camera.framePasses = passes || [];
        this.dirtyLayerCompositionCameras();
        this.system.app.scene.updateShaders = true;
    }

    /**
     * Gets the frame passes the camera uses for rendering, instead of its default rendering.
     *
     * @type {FramePass[]}
     */
    get framePasses() {
        return this._camera.framePasses;
    }

    /**
     * Gets the frame passes which execute before the camera's main scene rendering, after its
     * directional shadow passes. When the camera renders using its own frame passes, they execute
     * before the first of those rendering the camera's layers, and do not execute when none of
     * them does. They cannot include a pass rendering the layers of a camera, such as a
     * RenderPassForward. When rendering multiple XR views, they execute for each view, apart from
     * a compute pass, which executes once, as selected by {@link ComputePass#xrViewIndex}. Add
     * passes to the array, or remove them from it, to change them. The camera does not destroy
     * them: whoever adds a pass destroys it.
     *
     * @type {FramePass[]}
     */
    get beforePasses() {
        return this._camera.beforePasses;
    }

    /**
     * Gets the frame passes which execute after everything the camera renders in the frame,
     * including its frame passes when it uses those, and before the cameras rendering after it.
     * When rendering multiple XR views, they execute once, after all the views. Add passes to the
     * array, or remove them from it, to change them. The camera does not destroy them: whoever
     * adds a pass destroys it.
     *
     * @type {FramePass[]}
     */
    get afterPasses() {
        return this._camera.afterPasses;
    }

    /**
     * @type {FramePass[]|null}
     * @deprecated Use `framePasses` instead.
     * @ignore
     */
    set renderPasses(passes) {
        Debug.deprecated('CameraComponent#renderPasses is deprecated. Use CameraComponent#framePasses instead.');
        this.framePasses = passes;
    }

    /**
     * @type {FramePass[]}
     * @deprecated Use `framePasses` instead.
     * @ignore
     */
    get renderPasses() {
        Debug.deprecated('CameraComponent#renderPasses is deprecated. Use CameraComponent#framePasses instead.');
        return this.framePasses;
    }

    get shaderParams() {
        return this._camera.shaderParams;
    }

    /**
     * Sets the gamma correction to apply when rendering the scene. Can be:
     *
     * - {@link GAMMA_SRGB}: Output is gamma-encoded for standard sRGB displays. This is the
     *   default and recommended setting for all normal rendering.
     * - {@link GAMMA_NONE}: Output remains in linear space. This is only intended for advanced
     *   HDR pipelines where the output is rendered to an intermediate HDR texture that will be
     *   tonemapped and gamma-corrected in a subsequent pass.
     *
     * **Warning**: Setting `GAMMA_NONE` will cause the entire scene (including UI) to appear
     * too dark on standard displays, as linear values are written directly without gamma
     * encoding. For HDR rendering with post-processing, use {@link CameraFrame} which handles
     * this automatically.
     *
     * Defaults to {@link GAMMA_SRGB}.
     *
     * @type {number}
     */
    set gammaCorrection(value) {
        this.camera.shaderParams.gammaCorrection = value;
    }

    /**
     * Gets the gamma correction used when rendering the scene.
     *
     * @type {number}
     */
    get gammaCorrection() {
        return this.camera.shaderParams.gammaCorrection;
    }

    /**
     * Sets the tonemapping transform to apply to the rendered color buffer. Can be:
     *
     * - {@link TONEMAP_LINEAR}
     * - {@link TONEMAP_FILMIC}
     * - {@link TONEMAP_HEJL}
     * - {@link TONEMAP_ACES}
     * - {@link TONEMAP_ACES2}
     * - {@link TONEMAP_NEUTRAL}
     * - {@link TONEMAP_AGX}
     * - {@link TONEMAP_AGX_PUNCHY}
     *
     * Defaults to {@link TONEMAP_LINEAR}.
     *
     * @type {number}
     */
    set toneMapping(value) {
        this.camera.shaderParams.toneMapping = value;
    }

    /**
     * Gets the tonemapping transform applied to the rendered color buffer.
     *
     * @type {number}
     */
    get toneMapping() {
        return this.camera.shaderParams.toneMapping;
    }

    /**
     * Sets the fog parameters. If this is not null, the camera will use these fog parameters
     * instead of those specified on the {@link Scene#fog}.
     *
     * @type {FogParams|null}
     */
    set fog(value) {
        this._camera.fogParams = value;
    }

    /**
     * Gets a {@link FogParams} that defines fog parameters, or null if those are not set.
     *
     * @type {FogParams|null}
     */
    get fog() {
        return this._camera.fogParams;
    }

    /**
     * Sets the planes that clip what the camera renders, in world space. The parts of the meshes
     * behind any of the planes - on the side opposite to the plane normal - are not rendered, which
     * cuts the scene open along the planes, as a section view does. Use {@link clipIntersection}
     * to clip only the parts behind all of the planes instead. Up to 8 planes are supported, and
     * any more are ignored. Defaults to an empty array.
     *
     * The planes clip the meshes the camera renders with a {@link StandardMaterial}, or with a
     * {@link ShaderMaterial} that supports clipping, see {@link MeshInstance#clippingPlanes}. They
     * apply to all passes of the camera, including picking with a {@link Picker}, but not to
     * shadows, which the meshes cast whole, nor to screen space elements. Physics and other queries
     * on the CPU are not clipped. To clip only some meshes, or their shadows too, use
     * {@link RenderComponent#clippingPlanes}. A mesh with planes of its own is clipped by both
     * sets: each clips with its own {@link clipIntersection}, and a part that either set clips is
     * not rendered.
     *
     * The planes are copied, so changing a plane after the assignment has no effect until the
     * array is assigned again. Giving the camera its first plane compiles new variants of the
     * shaders it renders - moving the planes or changing their number does not.
     *
     * @type {Plane[]}
     * @example
     * // show the floors of a building below a height of 3
     * entity.camera.clippingPlanes = [
     *     new Plane().setFromPointNormal(new Vec3(0, 3, 0), Vec3.DOWN)
     * ];
     */
    set clippingPlanes(value) {
        this._camera.clippingPlanes = value;
    }

    /**
     * Gets the planes that clip what the camera renders, in world space. These are copies of the
     * assigned planes, and changing them has no effect until the array is assigned again.
     *
     * @type {Plane[]}
     */
    get clippingPlanes() {
        return this._camera.clippingPlanes;
    }

    /**
     * Sets whether only the parts behind all of the {@link clippingPlanes} are clipped, instead of
     * the parts behind any of them. With two planes this cuts a wedge out of the scene, and with
     * three a corner. Defaults to false.
     *
     * @type {boolean}
     */
    set clipIntersection(value) {
        this._camera.clipIntersection = value;
    }

    /**
     * Gets whether only the parts behind all of the {@link clippingPlanes} are clipped.
     *
     * @type {boolean}
     */
    get clipIntersection() {
        return this._camera.clipIntersection;
    }

    /**
     * Sets the camera aperture in f-stops. Default is 16. Higher value means less exposure. Used
     * if {@link Scene#physicalUnits} is true.
     *
     * @type {number}
     */
    set aperture(value) {
        this._camera.aperture = value;
    }

    /**
     * Gets the camera aperture in f-stops.
     *
     * @type {number}
     */
    get aperture() {
        return this._camera.aperture;
    }

    /**
     * Sets the aspect ratio (width divided by height) of the camera. If {@link aspectRatioMode} is
     * {@link ASPECT_AUTO}, then this value will be automatically calculated every frame, and you
     * can only read it. If it's {@link ASPECT_MANUAL}, you can set the value.
     *
     * @type {number}
     */
    set aspectRatio(value) {
        this._camera.aspectRatio = value;
    }

    /**
     * Gets the aspect ratio (width divided by height) of the camera.
     *
     * @type {number}
     */
    get aspectRatio() {
        return this._camera.aspectRatio;
    }

    /**
     * Sets the aspect ratio mode of the camera. Can be:
     *
     * - {@link ASPECT_AUTO}: aspect ratio will be calculated from the current render
     * target's width divided by height.
     * - {@link ASPECT_MANUAL}: use the aspectRatio value.
     *
     * Defaults to {@link ASPECT_AUTO}.
     *
     * @type {number}
     */
    set aspectRatioMode(value) {
        this._camera.aspectRatioMode = value;
    }

    /**
     * Gets the aspect ratio mode of the camera.
     *
     * @type {number}
     */
    get aspectRatioMode() {
        return this._camera.aspectRatioMode;
    }

    /**
     * Sets the custom function to calculate the camera projection matrix manually. Can be used for
     * complex effects like doing oblique projection. Function is called using component's scope.
     *
     * Arguments:
     *
     * - {@link Mat4} transformMatrix: output of the function
     * - view: Type of view. Can be {@link VIEW_CENTER}, {@link VIEW_LEFT} or {@link VIEW_RIGHT}.
     *
     * Left and right are only used in stereo rendering.
     *
     * @type {CalculateMatrixCallback|null}
     */
    set calculateProjection(value) {
        this._camera.calculateProjection = value;
    }

    /**
     * Gets the custom function to calculate the camera projection matrix manually.
     *
     * @type {CalculateMatrixCallback|null}
     */
    get calculateProjection() {
        return this._camera.calculateProjection;
    }

    /**
     * Sets the custom function to calculate the camera transformation matrix manually. Can be used
     * for complex effects like reflections. Function is called using component's scope. Arguments:
     *
     * - {@link Mat4} transformMatrix: output of the function.
     * - view: Type of view. Can be {@link VIEW_CENTER}, {@link VIEW_LEFT} or {@link VIEW_RIGHT}.
     *
     * Left and right are only used in stereo rendering.
     *
     * @type {CalculateMatrixCallback|null}
     */
    set calculateTransform(value) {
        this._camera.calculateTransform = value;
    }

    /**
     * Gets the custom function to calculate the camera transformation matrix manually.
     *
     * @type {CalculateMatrixCallback|null}
     */
    get calculateTransform() {
        return this._camera.calculateTransform;
    }

    /**
     * Gets the camera component's underlying Camera instance.
     *
     * @type {Camera}
     * @ignore
     */
    get camera() {
        return this._camera;
    }

    /**
     * Sets the camera component's clear color. Defaults to `[0.75, 0.75, 0.75, 1]`. When the camera
     * renders to a {@link RenderTarget} with multiple color buffers, this is the clear color of
     * the color attachment 0, and also of the other attachments unless they are given their own
     * using {@link CameraComponent#setClearColor}.
     *
     * @type {Color}
     */
    set clearColor(value) {
        this._camera.clearColor = value;
    }

    /**
     * Gets the camera component's clear color.
     *
     * @type {Color}
     */
    get clearColor() {
        return this._camera.clearColor;
    }

    /**
     * Sets the clear color of a color attachment of the camera's render target, which allows the
     * color buffers of a {@link RenderTarget} with multiple color buffers to clear to different
     * colors. The attachment 0 clears to {@link CameraComponent#clearColor}, and the other
     * attachments clear to the same color unless given their own here. Pass null to remove the
     * color of an attachment, so that it clears to the attachment 0 color again. The components
     * of the clear color of an integer format attachment are the integer values to clear to.
     *
     * @param {number} index - The index of the color attachment.
     * @param {Color|null} color - The clear color, specified in sRGB space, or null to clear to
     * the color of the attachment 0.
     * @example
     * // clear the second color buffer of the render target to a different color
     * entity.camera.setClearColor(1, new pc.Color(0.5, 0.5, 1, 1));
     */
    setClearColor(index, color) {
        this._camera.setClearColor(index, color);
    }

    /**
     * Gets the clear color of a color attachment of the camera's render target.
     *
     * @param {number} index - The index of the color attachment.
     * @returns {Color} The clear color of the attachment.
     */
    getClearColor(index) {
        return this._camera.getClearColor(index);
    }

    /**
     * Sets whether the camera will automatically clear the color buffer before rendering. Defaults to true.
     *
     * @type {boolean}
     */
    set clearColorBuffer(value) {
        this._camera.clearColorBuffer = value;
        this.dirtyLayerCompositionCameras();
    }

    /**
     * Gets whether the camera will automatically clear the color buffer before rendering.
     *
     * @type {boolean}
     */
    get clearColorBuffer() {
        return this._camera.clearColorBuffer;
    }

    /**
     * Sets the depth value to clear the depth buffer to. Defaults to 1.
     *
     * @type {number}
     */
    set clearDepth(value) {
        this._camera.clearDepth = value;
    }

    /**
     * Gets the depth value to clear the depth buffer to.
     *
     * @type {number}
     */
    get clearDepth() {
        return this._camera.clearDepth;
    }

    /**
     * Sets whether the camera will automatically clear the depth buffer before rendering. Defaults to true.
     *
     * @type {boolean}
     */
    set clearDepthBuffer(value) {
        this._camera.clearDepthBuffer = value;
        this.dirtyLayerCompositionCameras();
    }

    /**
     * Gets whether the camera will automatically clear the depth buffer before rendering.
     *
     * @type {boolean}
     */
    get clearDepthBuffer() {
        return this._camera.clearDepthBuffer;
    }

    /**
     * Sets whether the camera will automatically clear the stencil buffer before rendering. Defaults to true.
     *
     * @type {boolean}
     */
    set clearStencilBuffer(value) {
        this._camera.clearStencilBuffer = value;
        this.dirtyLayerCompositionCameras();
    }

    /**
     * Gets whether the camera will automatically clear the stencil buffer before rendering.
     *
     * @type {boolean}
     */
    get clearStencilBuffer() {
        return this._camera.clearStencilBuffer;
    }

    /**
     * Sets whether the camera will cull triangle faces. If true, the camera will take
     * {@link Material#cull} into account. Otherwise both front and back faces will be rendered.
     * Defaults to true.
     *
     * @type {boolean}
     */
    set cullFaces(value) {
        this._camera.cullFaces = value;
    }

    /**
     * Gets whether the camera will cull triangle faces.
     *
     * @type {boolean}
     */
    get cullFaces() {
        return this._camera.cullFaces;
    }

    /**
     * Sets the layer id of the layer on which the post-processing of the camera stops being applied
     * to. Defaults to {@link LAYERID_UI}, which causes post-processing to not be applied to UI
     * layer and any following layers for the camera. Set to `undefined` for post-processing to be
     * applied to all layers of the camera. Only applies to the deprecated post effects queue.
     *
     * @type {number}
     * @deprecated Use {@link CameraFrame} instead.
     * @ignore
     */
    set disablePostEffectsLayer(layer) {
        this._disablePostEffectsLayer = layer;
        this.dirtyLayerCompositionCameras();
    }

    /**
     * Gets the layer id of the layer on which the post-processing of the camera stops being applied
     * to.
     *
     * @type {number}
     * @deprecated Use {@link CameraFrame} instead.
     * @ignore
     */
    get disablePostEffectsLayer() {
        return this._disablePostEffectsLayer;
    }

    /**
     * Sets the distance from the camera after which no rendering will take place. Defaults to 1000.
     *
     * @type {number}
     */
    set farClip(value) {
        this._camera.farClip = value;
        this.fire('set:farClip', value);
    }

    /**
     * Gets the distance from the camera after which no rendering will take place.
     *
     * @type {number}
     */
    get farClip() {
        return this._camera.farClip;
    }

    /**
     * Sets whether the camera will flip the face direction of triangles. If set to true, the
     * camera will invert front and back faces. Can be useful for reflection rendering. Defaults to
     * false.
     *
     * @type {boolean}
     */
    set flipFaces(value) {
        this._camera.flipFaces = value;
    }

    /**
     * Gets whether the camera will flip the face direction of triangles.
     *
     * @type {boolean}
     */
    get flipFaces() {
        return this._camera.flipFaces;
    }

    /**
     * Sets the field of view of the camera in degrees. Usually this is the Y-axis field of view
     * (see {@link horizontalFov}). Used for {@link PROJECTION_PERSPECTIVE} cameras only. Defaults to
     * 45.
     *
     * @type {number}
     */
    set fov(value) {
        this._camera.fov = value;
    }

    /**
     * Gets the field of view of the camera in degrees.
     *
     * @type {number}
     */
    get fov() {
        return this._camera.fov;
    }

    /**
     * Gets the camera's frustum shape.
     *
     * @type {Frustum}
     */
    get frustum() {
        return this._camera.frustum;
    }

    /**
     * Sets whether frustum culling is enabled. This controls the culling of {@link MeshInstance}s
     * against the camera frustum, i.e. if objects outside of the camera's frustum should be
     * omitted from rendering. If false, all mesh instances in the scene are rendered by the
     * camera, regardless of visibility. Defaults to false.
     *
     * @type {boolean}
     */
    set frustumCulling(value) {
        this._camera.frustumCulling = value;
    }

    /**
     * Gets whether frustum culling is enabled.
     *
     * @type {boolean}
     */
    get frustumCulling() {
        return this._camera.frustumCulling;
    }

    /**
     * Sets whether the camera renders with a reversed depth buffer (reverse-z), which stores a
     * depth of 1 at the near plane and 0 at the far plane. Together with a floating point depth
     * buffer, such as that of a render target created without a stencil, this keeps the depth
     * precise over large view distances, avoiding the z-fighting of distant surfaces.
     *
     * The rest of the engine keeps the standard depth convention, which the graphics device
     * reverses: it clears the depth buffer to the reverse of the clear depth of the camera (to 0
     * for the default of 1), and reverses the depth test functions and biases, which keep their
     * meaning - {@link FUNC_LESSEQUAL} still passes the nearer fragments. Shaders are compiled
     * with the `REVERSE_Z` define, which custom shaders writing or reading the depth of the camera
     * need to handle. Cameras rendering to the same depth buffer need the same setting.
     *
     * The precision gain needs a floating point depth buffer. On WebGPU, a depth buffer without a
     * stencil is `depth32float`: the one a render target allocates for itself, unless it is
     * created with `stencil: true`, and a provided {@link PIXELFORMAT_DEPTH} depth buffer, with or
     * without MSAA. A depth buffer with a stencil is `depth24plus-stencil8`, which may store 24-bit
     * fixed-point depth, so reverse-z alone does not guarantee a precision gain with it. The back
     * buffer has a stencil unless the graphics device is created without one (the `stencil`
     * option of {@link createGraphicsDevice}), as do render targets created with `stencil: true`
     * and those given a {@link PIXELFORMAT_DEPTHSTENCIL} depth buffer. A
     * {@link PIXELFORMAT_DEPTH16} depth buffer stores 16-bit fixed-point depth.
     *
     * The depth of the built-in projections is computed from the clip planes, keeping the far
     * plane in place with any ratio of the far clip to the near clip. A projection calculated by
     * {@link CameraComponent#calculateProjection} is reversed from its own 32-bit terms, which
     * loses some of that precision with a large ratio.
     *
     * A device not supporting reverse-z renders without it, keeping the setting, see
     * {@link GraphicsDevice#supportsReverseZ}, which is true on WebGPU. It is not applied to the
     * views of an XR session. The features reading the depth the camera renders do not support it
     * yet: the scene depth map ({@link CameraComponent#requestSceneDepthMap}), the depth prepass of
     * the camera frame and picking.
     *
     * Gaussian splats render with it. Those sorted on the GPU are projected before the camera
     * renders, so a change of the setting from a {@link Scene.EVENT_PRERENDER} handler, which
     * fires as the camera renders, leaves them with the depth of the previous setting for that
     * frame, and they render incorrectly once. Change it earlier, for example in a handler of the
     * application's `prerender` event. Defaults to false.
     *
     * @type {boolean}
     */
    set reverseZ(value) {
        this._camera.reverseZ = value;
    }

    /**
     * Gets whether the camera is set to render with a reversed depth buffer. It stays set on a
     * device not supporting it, and while the camera renders the views of an XR session, which
     * both render without it.
     *
     * @type {boolean}
     */
    get reverseZ() {
        return this._camera.reverseZ;
    }

    /**
     * Sets whether the camera's field of view ({@link fov}) is horizontal or vertical. Defaults to
     * false (meaning it is vertical by default).
     *
     * @type {boolean}
     */
    set horizontalFov(value) {
        this._camera.horizontalFov = value;
    }

    /**
     * Gets whether the camera's field of view ({@link fov}) is horizontal or vertical.
     *
     * @type {boolean}
     */
    get horizontalFov() {
        return this._camera.horizontalFov;
    }

    /**
     * Sets the array of layer IDs ({@link Layer#id}) to which this camera should belong. Don't
     * push, pop, splice or modify this array. If you want to change it, set a new one instead.
     * Defaults to [{@link LAYERID_WORLD}, {@link LAYERID_DEPTH}, {@link LAYERID_SKYBOX},
     * {@link LAYERID_UI}, {@link LAYERID_IMMEDIATE}].
     *
     * @type {number[]}
     */
    set layers(newValue) {
        const oldLayers = this._camera.layers;
        const scene = this.system.app.scene;

        // Remove from old layers
        oldLayers.forEach((layerId) => {
            const layer = scene.layers.getLayerById(layerId);
            layer?.removeCamera(this);
        });

        this._camera.layers = newValue;

        // Only add to new layers if enabled
        if (this.enabled && this.entity.enabled) {
            newValue.forEach((layerId) => {
                const layer = scene.layers.getLayerById(layerId);
                layer?.addCamera(this);
            });
        }

        this.fire('set:layers');
    }

    /**
     * Gets the array of layer IDs ({@link Layer#id}) to which this camera belongs.
     *
     * @type {ReadonlyArray<number>}
     */
    get layers() {
        return this._camera.layers;
    }

    get layersSet() {
        return this._camera.layersSet;
    }

    /**
     * Sets the jitter intensity applied in the projection matrix. Used for jittered sampling by TAA.
     * A value of 1 represents a jitter in the range of `[-1, 1]` of a pixel. Smaller values result
     * in a crisper yet more aliased outcome, whereas increased values produce a smoother but blurred
     * result. Defaults to 0, representing no jitter.
     *
     * @type {number}
     */
    set jitter(value) {
        this._camera.jitter = value;
    }

    /**
     * Gets the jitter intensity applied in the projection matrix.
     *
     * @type {number}
     */
    get jitter() {
        return this._camera.jitter;
    }

    /**
     * Sets the distance from the camera before which no rendering will take place. Defaults to 0.1.
     *
     * @type {number}
     */
    set nearClip(value) {
        this._camera.nearClip = value;
        this.fire('set:nearClip', value);
    }

    /**
     * Gets the distance from the camera before which no rendering will take place.
     *
     * @type {number}
     */
    get nearClip() {
        return this._camera.nearClip;
    }

    /**
     * Sets the half-height of the orthographic view window (in the Y-axis). Used for
     * {@link PROJECTION_ORTHOGRAPHIC} cameras only. Defaults to 10.
     *
     * @type {number}
     */
    set orthoHeight(value) {
        this._camera.orthoHeight = value;
    }

    /**
     * Gets the half-height of the orthographic view window (in the Y-axis).
     *
     * @type {number}
     */
    get orthoHeight() {
        return this._camera.orthoHeight;
    }

    /**
     * Gets the post effects queue for this camera. Use this to add or remove post effects from the
     * camera.
     *
     * @type {PostEffectQueue}
     * @deprecated Use {@link CameraFrame} instead.
     * @ignore
     */
    get postEffects() {
        return this._postEffects;
    }

    /**
     * @type {boolean}
     * @ignore
     */
    get postEffectsEnabled() {
        return this._postEffects.enabled;
    }

    /**
     * Sets the priority to control the render order of this camera. Cameras with a smaller
     * priority value are rendered first. Defaults to 0.
     *
     * @type {number}
     */
    set priority(newValue) {
        this._priority = newValue;
        this.dirtyLayerCompositionCameras();
    }

    /**
     * Gets the priority to control the render order of this camera.
     *
     * @type {number}
     */
    get priority() {
        return this._priority;
    }

    /**
     * Sets the type of projection used to render the camera. Can be:
     *
     * - {@link PROJECTION_PERSPECTIVE}: A perspective projection. The camera frustum
     * resembles a truncated pyramid.
     * - {@link PROJECTION_ORTHOGRAPHIC}: An orthographic projection. The camera
     * frustum is a cuboid.
     *
     * Defaults to {@link PROJECTION_PERSPECTIVE}.
     *
     * @type {number}
     */
    set projection(value) {
        this._camera.projection = value;
    }

    /**
     * Gets the type of projection used to render the camera.
     *
     * @type {number}
     */
    get projection() {
        return this._camera.projection;
    }

    /**
     * Gets the camera's projection matrix.
     *
     * @type {Mat4}
     */
    get projectionMatrix() {
        return this._camera.projectionMatrix;
    }

    /**
     * Sets the offset of the projection window from the view direction, creating an off-center
     * (asymmetric) projection. The offset is expressed in half-frustum units - an offset of
     * `(0, 1)` moves the projection window up by half of the frustum height. Applies to both
     * perspective and orthographic projections and is ignored in XR, where the projection is
     * supplied by the XR system. Defaults to `(0, 0)`.
     *
     * A typical use case is perspective correction (shift lens): keep the camera level and use
     * a vertical offset to frame a tall object, so its vertical lines stay parallel:
     *
     * @example
     * // frame content that is `pitch` degrees above the horizon, without tilting the camera
     * const fovY = entity.camera.fov * math.DEG_TO_RAD;
     * const shift = Math.tan(pitch * math.DEG_TO_RAD) / Math.tan(fovY / 2);
     * entity.camera.projectionOffset = new Vec2(0, shift);
     * @type {Vec2}
     */
    set projectionOffset(value) {
        this._camera.projectionOffset = value;
    }

    /**
     * Gets the offset of the projection window.
     *
     * @type {Vec2}
     */
    get projectionOffset() {
        return this._camera.projectionOffset;
    }

    /**
     * Sets the rendering rectangle for the camera. This controls where on the screen the camera
     * will render in normalized screen coordinates. Defaults to `[0, 0, 1, 1]`.
     *
     * The rectangle can extend past the render target bounds, for example `[-0.5, 0, 1.5, 1]`,
     * with only its overlapping part being rendered. This is supported on WebGL2, and on WebGPU
     * on platforms that allow viewports extending past the render target bounds.
     *
     * @type {Vec4}
     */
    set rect(value) {
        this._camera.rect = value;
        this.fire('set:rect', this._camera.rect);
    }

    /**
     * Gets the rendering rectangle for the camera.
     *
     * @type {Readonly<Vec4>}
     */
    get rect() {
        return this._camera.rect;
    }

    set renderSceneColorMap(value) {
        if (value && !this._sceneColorMapRequested) {
            this.requestSceneColorMap(true);
            this._sceneColorMapRequested = true;
        } else if (!value && this._sceneColorMapRequested) {
            this.requestSceneColorMap(false);
            this._sceneColorMapRequested = false;
        }
    }

    get renderSceneColorMap() {
        return this._renderSceneColorMap > 0;
    }

    set renderSceneDepthMap(value) {
        if (value && !this._sceneDepthMapRequested) {
            this.requestSceneDepthMap(true);
            this._sceneDepthMapRequested = true;
        } else if (!value && this._sceneDepthMapRequested) {
            this.requestSceneDepthMap(false);
            this._sceneDepthMapRequested = false;
        }
    }

    get renderSceneDepthMap() {
        return this._renderSceneDepthMap > 0;
    }

    /**
     * Gets the handle to the scene depth map of this camera. The handle is the same object for the
     * lifetime of the camera, and identifies the depth map the camera rendered most recently. The
     * camera only renders the depth map when requested, see {@link CameraComponent#requestSceneDepthMap},
     * or when its {@link CameraFrame} is configured to.
     *
     * @type {SceneDepthMapHandle}
     */
    get sceneDepthMapHandle() {
        return this._camera.sceneDepthMapHandle;
    }

    /**
     * Gets the handle to the scene color map of this camera. The handle is the same object for the
     * lifetime of the camera, and identifies the color map the camera rendered most recently. The
     * camera only renders the color map when requested, see {@link CameraComponent#requestSceneColorMap},
     * or when its {@link CameraFrame} is configured to.
     *
     * @type {SceneColorMapHandle}
     */
    get sceneColorMapHandle() {
        return this._camera.sceneColorMapHandle;
    }

    /**
     * Sets whether the scene color map of this camera has mipmaps. Rough refractive materials
     * sample its small mip levels, which blur what is behind them. Without mipmaps, they sample the
     * full resolution map, and refract sharply. This saves generating the mipmaps each frame, and
     * the memory of about a third of the map, where only sharp refraction is needed, such as of
     * clear glass or a heat haze. Defaults to true.
     *
     * @type {boolean}
     */
    set sceneColorMapMipmaps(value) {
        this._camera.sceneColorMapMipmaps = value;
    }

    /**
     * Gets whether the scene color map of this camera has mipmaps.
     *
     * @type {boolean}
     */
    get sceneColorMapMipmaps() {
        return this._camera.sceneColorMapMipmaps;
    }

    /**
     * Sets the filter used to generate the mipmaps of the scene color map of this camera, when it
     * has them, see {@link CameraComponent#sceneColorMapMipmaps}. Can be:
     *
     * - {@link MIPMAPFILTER_BOX}: averages each block of 2x2 texels of the previous mip level.
     * - {@link MIPMAPFILTER_GAUSSIAN}: a wider, smooth filter, which avoids the blocks and the
     * flickering of the box filter in the blurred refraction, at a higher cost of generating the
     * mipmaps.
     *
     * Defaults to {@link MIPMAPFILTER_BOX}. See {@link Texture#mipmapFilter}.
     *
     * @type {string}
     */
    set sceneColorMapMipmapFilter(value) {
        this._camera.sceneColorMapMipmapFilter = value;
    }

    /**
     * Gets the filter used to generate the mipmaps of the scene color map of this camera.
     *
     * @type {string}
     */
    get sceneColorMapMipmapFilter() {
        return this._camera.sceneColorMapMipmapFilter;
    }

    /**
     * Sets the render target to which rendering of the camera is performed. If not set, it will
     * render simply to the screen.
     *
     * @type {RenderTarget|null}
     */
    set renderTarget(value) {

        Debug.call(() => {
            if (this._camera.framePasses.length > 0) {
                Debug.warn(`Setting a render target on the camera ${this.entity.name} after the frame passes is not supported, set it up first.`);
            }
        });

        this._camera.renderTarget = value;
        this.dirtyLayerCompositionCameras();
    }

    /**
     * Gets the render target to which rendering of the camera is performed.
     *
     * @type {RenderTarget|null}
     */
    get renderTarget() {
        return this._camera.renderTarget;
    }

    /**
     * Sets the scissor rectangle for the camera. This clips all pixels which are not in the
     * rectangle. The order of the values is `[x, y, width, height]`. Defaults to `[0, 0, 1, 1]`.
     *
     * @type {Vec4}
     */
    set scissorRect(value) {
        this._camera.scissorRect = value;
    }

    /**
     * Gets the scissor rectangle for the camera.
     *
     * @type {Vec4}
     */
    get scissorRect() {
        return this._camera.scissorRect;
    }

    /**
     * Sets the camera sensitivity in ISO. Defaults to 1000. Higher value means more exposure. Used
     * if {@link Scene#physicalUnits} is true.
     *
     * @type {number}
     */
    set sensitivity(value) {
        this._camera.sensitivity = value;
    }

    /**
     * Gets the camera sensitivity in ISO.
     *
     * @type {number}
     */
    get sensitivity() {
        return this._camera.sensitivity;
    }

    /**
     * Sets the camera shutter speed in seconds. Defaults to 1/1000s. Longer shutter means more
     * exposure. Used if {@link Scene#physicalUnits} is true.
     *
     * @type {number}
     */
    set shutter(value) {
        this._camera.shutter = value;
    }

    /**
     * Gets the camera shutter speed in seconds.
     *
     * @type {number}
     */
    get shutter() {
        return this._camera.shutter;
    }

    /**
     * Gets the camera's view matrix.
     *
     * @type {Mat4}
     */
    get viewMatrix() {
        return this._camera.viewMatrix;
    }

    /**
     * Based on the value, the depth layer's enable counter is incremented or decremented.
     *
     * @param {boolean} value - True to increment the counter, false to decrement it.
     * @returns {boolean} True if the counter was incremented or decremented, false if the depth
     * layer is not present.
     * @private
     */
    _enableDepthLayer(value) {
        const hasDepthLayer = this.layers.find(layerId => layerId === LAYERID_DEPTH);
        if (hasDepthLayer) {

            /** @type {Layer} */
            const depthLayer = this.system.app.scene.layers.getLayerById(LAYERID_DEPTH);

            if (value) {
                depthLayer?.incrementCounter();
            } else {
                depthLayer?.decrementCounter();
            }
        } else if (value) {
            return false;
        }

        return true;
    }

    /**
     * Request the scene to generate a texture containing the scene color map. Note that this call
     * is accumulative, and for each enable request, a disable request need to be called. A
     * {@link CameraFrame} rendering the camera generates the map as requested, while other frame
     * passes set using `framePasses` ignore the request.
     *
     * @param {boolean} enabled - True to request the generation, false to disable it.
     */
    requestSceneColorMap(enabled) {
        this._renderSceneColorMap += enabled ? 1 : -1;
        Debug.assert(this._renderSceneColorMap >= 0);
        const ok = this._enableDepthLayer(enabled);
        if (!ok) {
            Debug.warnOnce('CameraComponent.requestSceneColorMap was called, but the camera does not have a Depth layer, ignoring.');
        }

        this.camera._enableRenderPassColorGrab(this.system.app.graphicsDevice, this.renderSceneColorMap);
        this.system.app.scene.layers.markDirty();
    }

    /**
     * Request the scene to generate a texture containing the scene depth map. Note that this call
     * is accumulative, and for each enable request, a disable request need to be called. A
     * {@link CameraFrame} rendering the camera generates the map as requested, while other frame
     * passes set using `framePasses` ignore the request.
     *
     * @param {boolean} enabled - True to request the generation, false to disable it.
     */
    requestSceneDepthMap(enabled) {
        this._renderSceneDepthMap += enabled ? 1 : -1;
        Debug.assert(this._renderSceneDepthMap >= 0);
        const ok = this._enableDepthLayer(enabled);
        if (!ok) {
            Debug.warnOnce('CameraComponent.requestSceneDepthMap was called, but the camera does not have a Depth layer, ignoring.');
        }

        this.camera._enableRenderPassDepthGrab(this.system.app.graphicsDevice, this.system.app.renderer, this.renderSceneDepthMap);
        this.system.app.scene.layers.markDirty();
    }

    /**
     * Publishes a scene depth map rendered by a frame pass of the application, as the depth map of
     * this camera. Its consumers then read it in the same frame: the materials sampling the scene
     * depth, {@link SceneDepthReader}, and the compute shaders given
     * {@link CameraComponent#sceneDepthMapHandle} (see {@link Compute#setSceneDepthMap}).
     *
     * Call it after the depth was rendered, in each frame it is rendered, typically from
     * {@link FramePass#onAfter} of the pass that rendered it. For example, a depth pre-pass of the
     * large occluders, added to {@link CameraComponent#beforePasses}, can publish its depth for a
     * {@link ComputePass} placed after it, which culls the geometry the camera is about to render
     * against it, in the same frame. A depth published before the camera renders in the frame
     * comes with the camera's matrices of this frame, without the jitter of
     * {@link CameraComponent#jitter}. In an XR session, where each view renders with matrices of its
     * own, the matrices published with the depth do not describe the views.
     *
     * The texture must store the depth the way the shaders of this camera read it: the depth buffer
     * values, or the linear depth when the camera's {@link CameraFrame} renders the depth. A camera
     * that renders its own depth map, requested by {@link CameraComponent#requestSceneDepthMap} or by
     * its {@link CameraFrame}, publishes it the same way later in the frame, and its consumers read
     * that one from then on.
     *
     * The texture must not be an attachment of a render target the camera renders into, such as the
     * depth buffer of {@link CameraComponent#renderTarget} primed by a depth pre-pass: materials
     * sampling the scene depth would read the texture they render to. Render or copy the depth to a
     * texture of its own instead. Debug builds warn about it, and about a depth texture published to
     * a camera whose shaders read the linear depth.
     *
     * @param {Texture} texture - The texture the depth was rendered to: a depth texture, or a single
     * channel float texture holding the depth.
     * @param {object} [options] - Options.
     * @param {boolean} [options.flipY] - The flipY of the render target the depth was rendered to,
     * which the texture matches the layout of. The viewport and the matrices published with it match
     * it too, also when the camera rendered to a target of the other orientation. Defaults to false.
     * @example
     * // a depth pre-pass of the application, rendering the hardware depth of a few occluders
     * depthPass.onAfter = () => {
     *     cameraEntity.camera.publishSceneDepthMap(depthTexture, {
     *         flipY: depthPass.renderTarget.flipY
     *     });
     * };
     */
    publishSceneDepthMap(texture, options = {}) {
        const { flipY = false } = options;
        Debug.assert(texture, 'CameraComponent.publishSceneDepthMap requires a texture');
        Debug.assert(!texture || texture.device, `CameraComponent.publishSceneDepthMap: the texture [${texture?.name}] has been destroyed`);
        Debug.assert(!this._camera.sceneDepthMapHandle.destroyed, `CameraComponent.publishSceneDepthMap: the camera [${this.entity?.name}] has been destroyed`);
        const { sceneDepthMapLinear, sceneDepthMapPacked, sceneDepthMapReciprocal } = this._camera.shaderParams;
        Debug.call(() => {
            const format = texture?.format;
            if (sceneDepthMapLinear && (format === PIXELFORMAT_DEPTH || format === PIXELFORMAT_DEPTH16 || format === PIXELFORMAT_DEPTHSTENCIL)) {
                Debug.warnOnce(`CameraComponent.publishSceneDepthMap: the depth texture [${texture.name}] is published to the camera [${this.entity?.name}], whose shaders read the linear depth, as its CameraFrame renders it. Publish a texture holding the linear depth instead.`);
            }
        });
        this._camera.publishSceneDepthMap(texture, this.system.app.graphicsDevice.renderVersion,
            sceneDepthMapLinear, sceneDepthMapPacked, sceneDepthMapReciprocal, flipY);
    }

    dirtyLayerCompositionCameras() {
        // layer composition needs to update order
        const layerComp = this.system.app.scene.layers;
        layerComp._dirty = true;
    }

    /**
     * Convert a point from 2D screen space to 3D world space.
     *
     * By default, screen space is measured in CSS pixels of the application's canvas element, the
     * units of mouse and touch event positions, not device pixels. The canvas size used for the
     * conversion is measured on the page once per application update; an `OffscreenCanvas` uses its
     * `width` and `height` instead. A canvas that is not laid out on the page - detached, hidden
     * with `display: none`, or not laid out yet - measures zero, and the returned coordinate is
     * then not finite.
     *
     * Pass `width` and `height` to measure screen space in other units: for example
     * {@link GraphicsDevice#width} and {@link GraphicsDevice#height} for device pixels, or the size
     * of the camera's render target when it is used as a texture.
     *
     * @param {number} screenx - X coordinate in screen space, in the range 0 to `width`.
     * @param {number} screeny - Y coordinate in screen space, in the range 0 to `height`.
     * @param {number} cameraz - The distance from the camera in world space to create the new
     * point.
     * @param {Vec3} [worldCoord] - 3D vector to receive world coordinate result.
     * @param {number} [width] - The width of screen space. Defaults to the width of the canvas
     * element in CSS pixels.
     * @param {number} [height] - The height of screen space. Defaults to the height of the canvas
     * element in CSS pixels.
     * @example
     * // Get the start and end points of a 3D ray fired from a screen click position
     * const start = entity.camera.screenToWorld(clickX, clickY, entity.camera.nearClip);
     * const end = entity.camera.screenToWorld(clickX, clickY, entity.camera.farClip);
     *
     * // Use the ray coordinates to perform a raycast
     * const result = app.systems.rigidbody.raycastFirst(start, end);
     * if (result) {
     *     console.log(`Entity ${result.entity.name} was selected`);
     * }
     * @returns {Vec3} The world space coordinate.
     */
    screenToWorld(screenx, screeny, cameraz, worldCoord, width, height) {
        const { clientRect } = this.system.app.graphicsDevice;
        return this._camera.screenToWorld(screenx, screeny, cameraz, width ?? clientRect.width, height ?? clientRect.height, worldCoord);
    }

    /**
     * Convert a point from 3D world space to 2D screen space.
     *
     * By default, the returned `x` and `y` are in CSS pixels of the application's canvas element,
     * the units of mouse and touch event positions, not device pixels. The canvas size used for the
     * conversion is measured on the page once per application update; an `OffscreenCanvas` uses its
     * `width` and `height` instead. A canvas that is not laid out on the page - detached, hidden
     * with `display: none`, or not laid out yet - measures zero, and `x` and `y` are then zero.
     *
     * Pass `width` and `height` to measure screen space in other units: for example
     * {@link GraphicsDevice#width} and {@link GraphicsDevice#height} for device pixels, or the size
     * of the camera's render target when it is used as a texture.
     *
     * The returned `z` is the unnormalized clip space depth, not a behind-the-camera flag: it also
     * goes negative for points in front of a perspective camera that are nearer than twice the
     * near clip, and for an orthographic camera it is negative across the whole near half of the
     * depth range. To reject points behind the camera, test the view space depth instead - pass
     * the world position through {@link CameraComponent#viewMatrix} and discard it when the
     * resulting `z` is zero or greater.
     *
     * @param {Vec3} worldCoord - The world space coordinate.
     * @param {Vec3} [screenCoord] - 3D vector to receive screen coordinate result.
     * @param {number} [width] - The width of screen space. Defaults to the width of the canvas
     * element in CSS pixels.
     * @param {number} [height] - The height of screen space. Defaults to the height of the canvas
     * element in CSS pixels.
     * @returns {Vec3} The screen space coordinate.
     * @example
     * // The pixel position of a point in the texture of a camera that renders into a render target
     * const { width, height } = entity.camera.renderTarget;
     * const pixel = entity.camera.worldToScreen(point, undefined, width, height);
     */
    worldToScreen(worldCoord, screenCoord, width, height) {
        const { clientRect } = this.system.app.graphicsDevice;
        return this._camera.worldToScreen(worldCoord, width ?? clientRect.width, height ?? clientRect.height, screenCoord);
    }

    /**
     * Called before application renders the scene.
     *
     * @ignore
     */
    onAppPrerender() {
        this._camera._viewMatDirty = true;
        this._camera._viewProjMatDirty = true;
    }

    /** @private */
    addCameraToLayers() {
        const layers = this.layers;
        for (let i = 0; i < layers.length; i++) {
            const layer = this.system.app.scene.layers.getLayerById(layers[i]);
            if (layer) {
                layer.addCamera(this);
            }
        }
    }

    /** @private */
    removeCameraFromLayers() {
        const layers = this.layers;
        for (let i = 0; i < layers.length; i++) {
            const layer = this.system.app.scene.layers.getLayerById(layers[i]);
            if (layer) {
                layer.removeCamera(this);
            }
        }
    }

    /**
     * @param {LayerComposition} oldComp - Old layer composition.
     * @param {LayerComposition} newComp - New layer composition.
     * @private
     */
    onLayersChanged(oldComp, newComp) {
        this.addCameraToLayers();

        // store the new handles, so that onDisable can unsubscribe from the current composition
        this._evtLayerAdded?.off();
        this._evtLayerAdded = newComp.on('add', this.onLayerAdded, this);
        this._evtLayerRemoved?.off();
        this._evtLayerRemoved = newComp.on('remove', this.onLayerRemoved, this);
    }

    /**
     * @param {Layer} layer - The layer to add the camera to.
     * @private
     */
    onLayerAdded(layer) {
        const index = this.layers.indexOf(layer.id);
        if (index < 0) return;
        layer.addCamera(this);
    }

    /**
     * @param {Layer} layer - The layer to remove the camera from.
     * @private
     */
    onLayerRemoved(layer) {
        const index = this.layers.indexOf(layer.id);
        if (index < 0) return;
        layer.removeCamera(this);
    }

    onEnable() {
        const scene = this.system.app.scene;
        const layers = scene.layers;

        this.system.addCamera(this);

        this._evtLayersChanged?.off();
        this._evtLayersChanged = scene.on('set:layers', this.onLayersChanged, this);

        if (layers) {
            this._evtLayerAdded?.off();
            this._evtLayerAdded = layers.on('add', this.onLayerAdded, this);

            this._evtLayerRemoved?.off();
            this._evtLayerRemoved = layers.on('remove', this.onLayerRemoved, this);
        }

        if (this.enabled && this.entity.enabled) {
            this.addCameraToLayers();
        }

        this.postEffects.enable();
    }

    onDisable() {
        const scene = this.system.app.scene;
        const layers = scene.layers;

        this.postEffects.disable();

        this.removeCameraFromLayers();

        this._evtLayersChanged?.off();
        this._evtLayersChanged = null;

        if (layers) {
            this._evtLayerAdded?.off();
            this._evtLayerAdded = null;
            this._evtLayerRemoved?.off();
            this._evtLayerRemoved = null;
        }

        this.system.removeCamera(this);
    }

    onBeforeRemove() {
        this.onDisable();
        this.off();

        this.camera.destroy();
    }

    /**
     * Computes the aspect ratio this camera would produce when rendering to the given render
     * target, without changing the camera's state. When `rt` is omitted, the camera's own
     * {@link CameraComponent#renderTarget} is used, and if that is also null, the backbuffer
     * is used. The camera's {@link CameraComponent#rect} viewport is taken into account.
     *
     * @param {RenderTarget|null} [rt] - Optional render target to compute the aspect ratio
     * against. Defaults to the camera's current render target, or the backbuffer if none is
     * assigned.
     * @returns {number} The computed aspect ratio.
     */
    calculateAspectRatio(rt) {
        return this._camera.calculateAspectRatio(rt);
    }

    /**
     * Attempt to start XR session with this camera.
     *
     * @param {string} type - The type of session. Can be one of the following:
     *
     * - {@link XRTYPE_INLINE}: Inline - always available type of session. It has limited feature
     * availability and is rendered into HTML element.
     * - {@link XRTYPE_VR}: Immersive VR - session that provides exclusive access to the VR device
     * with the best available tracking features.
     * - {@link XRTYPE_AR}: Immersive AR - session that provides exclusive access to the VR/AR
     * device that is intended to be blended with the real-world environment.
     *
     * @param {string} spaceType - Reference space type. Can be one of the following:
     *
     * - {@link XRSPACE_VIEWER}: Viewer - always supported space with some basic tracking
     * capabilities.
     * - {@link XRSPACE_LOCAL}: Local - represents a tracking space with a native origin near the
     * viewer at the time of creation. It is meant for seated or basic local XR sessions.
     * - {@link XRSPACE_LOCALFLOOR}: Local Floor - represents a tracking space with a native origin
     * at the floor in a safe position for the user to stand. The y-axis equals 0 at floor level.
     * Floor level value might be estimated by the underlying platform. It is meant for seated or
     * basic local XR sessions.
     * - {@link XRSPACE_BOUNDEDFLOOR}: Bounded Floor - represents a tracking space with its native
     * origin at the floor, where the user is expected to move within a pre-established boundary.
     * - {@link XRSPACE_UNBOUNDED}: Unbounded - represents a tracking space where the user is
     * expected to move freely around their environment, potentially long distances from their
     * starting point.
     *
     * @param {object} [options] - Object with options for XR session initialization.
     * @param {string[]} [options.optionalFeatures] - Optional features for XRSession start. It is
     * used for getting access to additional WebXR spec extensions.
     * @param {boolean} [options.imageTracking] - Set to true to attempt to enable {@link XrImageTracking}.
     * @param {boolean} [options.planeDetection] - Set to true to attempt to enable {@link XrPlaneDetection}.
     * @param {boolean} [options.meshDetection] - Set to true to attempt to enable {@link XrMeshDetection}.
     * @param {boolean} [options.cameraColor] - Set to true to attempt to enable camera color
     * access, see {@link XrViews#availableColor}.
     * @param {XrErrorCallback} [options.callback] - Optional callback function called once the
     * session is started. The callback has one argument Error - it is null if the XR session
     * started successfully.
     * @param {boolean} [options.anchors] - Optional boolean to attempt to enable {@link XrAnchors}.
     * @param {object} [options.depthSensing] - Optional object with parameters to attempt to enable
     * depth sensing.
     * @param {string} [options.depthSensing.usagePreference] - Optional usage preference for depth
     * sensing, can be 'cpu-optimized' or 'gpu-optimized' (XRDEPTHSENSINGUSAGE_*), defaults to
     * 'cpu-optimized'. Most preferred and supported will be chosen by the underlying depth sensing
     * system.
     * @param {string} [options.depthSensing.dataFormatPreference] - Optional data format
     * preference for depth sensing. Can be 'luminance-alpha' or 'float32' (XRDEPTHSENSINGFORMAT_*),
     * defaults to 'luminance-alpha'. Most preferred and supported will be chosen by the underlying
     * depth sensing system.
     * @example
     * // On an entity with a camera component
     * this.entity.camera.startXr(XRTYPE_VR, XRSPACE_LOCAL, {
     *     callback: (err) => {
     *         if (err) {
     *             // failed to start XR session
     *         } else {
     *             // in XR
     *         }
     *     }
     * });
     */
    startXr(type, spaceType, options) {
        this.system.app.xr.start(this, type, spaceType, options);
    }

    /**
     * Attempt to end XR session of this camera.
     *
     * @param {XrErrorCallback} [callback] - Optional callback function called once session is
     * ended. The callback has one argument Error - it is null if successfully ended XR session.
     * @example
     * // On an entity with a camera component
     * this.entity.camera.endXr((err) => {
     *     // not anymore in XR
     * });
     */
    endXr(callback) {
        const xr = this.system.app.xr;
        if (xr?.camera !== this.entity) {
            if (callback) callback(new Error('Camera is not in XR'));
            return;
        }

        xr.end(callback);
    }

    /**
     * Function to copy properties from the source CameraComponent. Properties not copied:
     * postEffects. Inherited properties not copied (all): system, entity, enabled.
     *
     * @param {CameraComponent} source - The source component.
     * @ignore
     */
    copy(source) {
        this.aperture = source.aperture;
        this.aspectRatio = source.aspectRatio;
        this.aspectRatioMode = source.aspectRatioMode;
        this.calculateProjection = source.calculateProjection;
        this.calculateTransform = source.calculateTransform;
        this.clearColor = source.clearColor;
        this._camera._clearColors = null;
        source._camera._clearColors?.forEach((color, index) => this.setClearColor(index, color));
        this.clearColorBuffer = source.clearColorBuffer;
        this.clearDepthBuffer = source.clearDepthBuffer;
        this.clearStencilBuffer = source.clearStencilBuffer;
        this.cullFaces = source.cullFaces;
        this.disablePostEffectsLayer = source.disablePostEffectsLayer;
        this.farClip = source.farClip;
        this.flipFaces = source.flipFaces;
        this.fov = source.fov;
        this.frustumCulling = source.frustumCulling;
        this.horizontalFov = source.horizontalFov;
        this.reverseZ = source.reverseZ;
        this.layers = source.layers;
        this.nearClip = source.nearClip;
        this.orthoHeight = source.orthoHeight;
        this.priority = source.priority;
        this.projection = source.projection;
        this.projectionOffset = source.projectionOffset;
        this.rect = source.rect;
        this.renderTarget = source.renderTarget;
        this.scissorRect = source.scissorRect;
        this.sensitivity = source.sensitivity;
        this.shutter = source.shutter;
    }
}

export { CameraComponent };
