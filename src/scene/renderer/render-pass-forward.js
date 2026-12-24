import { TRACEID_RENDER_PASS_DETAIL } from '../../core/constants.js';
import { Color } from '../../core/math/color.js';
import { Debug } from '../../core/debug.js';
import { now } from '../../core/time.js';
import { Tracing } from '../../core/tracing.js';
import { DebugGraphics } from '../../platform/graphics/debug-graphics.js';
import { RenderPass } from '../../platform/graphics/render-pass.js';
import { SceneDepthMapHandle } from '../../platform/graphics/scene-depth-map-handle.js';
import { Layer } from '../layer.js';
import { LayerRenderStep } from './layer-render-step.js';
import { EVENT_POSTRENDER, EVENT_POSTRENDER_LAYER, EVENT_PRERENDER, EVENT_PRERENDER_LAYER, GAMMA_NONE, SCENETEXTURE_DEPTH, SHADER_FORWARD, sceneTextureUniformNames } from '../constants.js';

/**
 * @import { CameraComponent } from '../../framework/components/camera/component.js'
 * @import { FramePass } from '../../platform/graphics/frame-pass.js'
 * @import { GraphicsDevice } from '../../platform/graphics/graphics-device.js'
 * @import { Texture } from '../../platform/graphics/texture.js'
 * @import { Camera } from '../camera.js'
 * @import { LayerComposition } from '../composition/layer-composition.js'
 * @import { Renderer } from './renderer.js'
 * @import { Scene } from '../scene.js'
 */

// the linear clear color of a pass rendering linear values, see RenderPassForward#clearColorFor
const _linearClearColor = new Color();

/**
 * A render pass rendering layers of the scene with a single camera. The engine renders the scene
 * with these passes, and you can use them in the {@link CameraComponent#framePasses} of a camera to
 * render the scene into a render target of your own, for example to process it with your own
 * passes before it is displayed.
 *
 * Call {@link RenderPass#init} with the render target before adding the layers to render with
 * {@link RenderPassForward#addLayer}. Each frame, the pass:
 *
 * - clears the render target as the clear flags of the camera and of the layers request, see
 * {@link RenderPassForward#addLayer};
 * - culls the mesh instances of its layers for the camera, and renders the directional shadows
 * they need;
 * - renders the {@link CameraComponent#beforePasses} of the camera, when it is the first pass
 * rendering the camera in the frame;
 * - fires {@link Scene.EVENT_PRERENDER} from the first pass rendering the camera in the frame,
 * {@link Scene.EVENT_POSTRENDER} from the last one, and {@link Scene.EVENT_PRERENDER_LAYER} and
 * {@link Scene.EVENT_POSTRENDER_LAYER} around each layer it renders.
 *
 * A RenderPassForward cannot be nested under another one, which is among its before-passes or
 * after-passes, or among the before-passes of its camera, which it executes before itself. To
 * render the layers with another camera first, render the passes one after the other, for example
 * as the before-passes of a {@link FramePass}, or render them with a camera of a lower priority.
 *
 * @example
 * // render the world and the UI layers into a texture
 * const scenePass = new RenderPassForward(app.graphicsDevice, app.scene, cameraEntity.camera);
 * scenePass.init(renderTarget, { resizeSource: null });
 * scenePass.addLayer(app.scene.layers.getLayerByName('World'), false);
 * scenePass.addLayer(app.scene.layers.getLayerById(LAYERID_UI), true);
 *
 * // a pass of your own, drawing the texture to the screen
 * const tintPass = new RenderPassTint(app.graphicsDevice, renderTarget.colorBuffer);
 * tintPass.init(null);
 *
 * // the camera renders with these passes instead of its default rendering
 * cameraEntity.camera.framePasses = [scenePass, tintPass];
 */
class RenderPassForward extends RenderPass {
    /**
     * The layer composition the forward renderer renders the layers from, when it is not the
     * layers of the scene.
     *
     * @type {LayerComposition|null}
     * @private
     */
    _layerComposition = null;

    /**
     * The camera component used to render the layers.
     *
     * @type {CameraComponent}
     * @readonly
     */
    cameraComponent;

    /**
     * True if this is the first pass rendering its camera in the frame, set when the pass is
     * scheduled. The first pass collects the before-passes of the camera, and fires
     * {@link Scene.EVENT_PRERENDER}.
     *
     * @type {boolean}
     * @ignore
     */
    firstCameraUse = false;

    /**
     * True if this is the last pass rendering its camera in the frame, set when the passes are
     * scheduled. The last pass fires {@link Scene.EVENT_POSTRENDER}.
     *
     * @type {boolean}
     * @ignore
     */
    lastCameraUse = false;

    /**
     * @type {Scene}
     * @ignore
     */
    scene;

    /**
     * @type {Renderer}
     * @ignore
     */
    renderer;

    /**
     * @type {LayerRenderStep[]}
     * @ignore
     */
    layerRenderSteps = [];

    /**
     * The gamma correction setting for the render pass. If not set, the setting from the camera
     * is used. This allows render passes to override the camera's gamma correction during the
     * render pass.
     *
     * For HDR pipelines, scene render passes typically set this to {@link GAMMA_NONE} to output
     * linear values to an HDR render target, while subsequent passes (like UI) leave it undefined
     * to use the camera's default {@link GAMMA_SRGB} for correct display output.
     *
     * Can be:
     * - {@link GAMMA_NONE}
     * - {@link GAMMA_SRGB}
     * - `undefined` (uses camera setting)
     *
     * @type {number|undefined}
     */
    gammaCorrection;

    /**
     * The tone mapping setting for the render pass, one of the TONEMAP_* constants, for example
     * {@link TONEMAP_ACES}. If not set, the setting from the camera is used.
     *
     * @type {number|undefined}
     */
    toneMapping;

    /**
     * The names of the scene textures this pass renders alongside the scene color, in the order of
     * the color attachments they are rendered to. If not set, setting from the camera is used. Only
     * the passes rendering to a render target the scene textures are attached to set this, so that
     * the camera's other passes, for example the one rendering the UI to the output render target,
     * do not write them.
     *
     * @type {string[]|undefined}
     * @ignore
     */
    sceneTextures;

    /**
     * The camera whose scene textures this pass publishes when it finishes, making them available to
     * the passes which consume them, or null if it publishes none. The last pass rendering to the
     * render target they are attached to sets this. An earlier pass can set it too, for passes
     * consuming them before the remaining passes render, but only when the next of those clears them
     * first, see {@link RenderPassForward#clearSceneTextures} - otherwise the materials the remaining
     * passes render could sample an attachment of the render target they render into, which is not
     * allowed.
     *
     * @type {Camera|null}
     * @ignore
     */
    sceneTexturesCamera = null;

    /**
     * True if this pass clears the uniforms the scene textures are published to before it renders. The
     * first pass rendering to the render target they are attached to sets this, when no depth prepass
     * has published to those uniforms already - it is what stops a material from sampling a scene
     * texture which nothing has produced yet. A later pass sets it when an earlier one published them,
     * see {@link RenderPassForward#sceneTexturesCamera}, so that its materials do not sample the
     * attachments of the render target it renders into.
     *
     * @type {boolean}
     * @ignore
     */
    clearSceneTextures = false;

    /**
     * If true, do not clear the depth buffer before rendering, as it was already primed by a depth
     * pre-pass.
     *
     * @ignore
     */
    noDepthClear = false;

    /**
     * Create a new RenderPassForward instance.
     *
     * @param {GraphicsDevice} device - The graphics device.
     * @param {Scene} scene - The scene whose layers the pass renders.
     * @param {CameraComponent} cameraComponent - The camera component used to render the layers.
     */
    constructor(device, scene, cameraComponent) {
        super(device);

        Debug.assert(scene?.renderer, 'RenderPassForward takes the graphics device, the scene and the camera component: new RenderPassForward(device, scene, cameraComponent).');
        Debug.assert(cameraComponent, 'RenderPassForward needs the camera component it renders the layers with.');

        this.scene = scene;
        this.renderer = /** @type {Renderer} */ (scene.renderer);
        this.cameraComponent = cameraComponent;
    }

    /**
     * Sets the layer composition the layers are rendered from, when it is not the layers of the
     * scene, as when the forward renderer renders another composition.
     *
     * @type {LayerComposition}
     * @ignore
     */
    set layerComposition(value) {
        this._layerComposition = value;
    }

    /**
     * Gets the layer composition the layers are rendered from.
     *
     * @type {LayerComposition}
     * @ignore
     */
    get layerComposition() {
        return this._layerComposition ?? this.scene.layers;
    }

    /**
     * @type {boolean}
     * @ignore
     */
    get rendersAnything() {
        return this.layerRenderSteps.length > 0;
    }

    /**
     * @param {LayerRenderStep} layerRenderStep - The layer render step to add.
     * @ignore
     */
    addLayerRenderStep(layerRenderStep) {
        Debug.assert(layerRenderStep.cameraComponent === this.cameraComponent, 'The layer render step needs to use the camera of the RenderPassForward.');
        this.layerRenderSteps.push(layerRenderStep);
    }

    /**
     * Adds a layer to be rendered by this pass, after the layers added before it. Call
     * {@link RenderPass#init} before adding layers. The camera of the pass needs to render the
     * layer, see {@link CameraComponent#layers}.
     *
     * @param {Layer} layer - The layer to be added.
     * @param {boolean} transparent - True to render the transparent sub-layer of the layer, false to
     * render its opaque sub-layer. To render both, add the layer twice.
     * @param {boolean} [autoClears] - True to clear the render target before the layer renders, as
     * the clear flags of the layer request, together with those of the camera for the first layer
     * added. Defaults to true.
     */
    addLayer(layer, transparent, autoClears = true) {

        const { cameraComponent } = this;
        Debug.assert(layer instanceof Layer, 'RenderPassForward#addLayer takes the layer as its first argument. The camera component is passed to the RenderPassForward constructor.');
        Debug.assert(this.renderTarget !== undefined, 'Render pass needs to be initialized before adding layers');
        Debug.assert(cameraComponent.camera.layersSet.has(layer.id), `Camera ${cameraComponent.entity.name} does not render layer ${layer.name}.`);

        const step = new LayerRenderStep(cameraComponent, layer, transparent, this.renderTarget);

        // camera / layer clear flags
        if (autoClears) {
            const firstStep = this.layerRenderSteps.length === 0;
            step.setupClears(firstStep ? cameraComponent : undefined, layer);
        }

        this.addLayerRenderStep(step);
    }

    /**
     * Adds the directional shadow passes the camera of this pass needs to its internal
     * before-passes.
     *
     * @ignore
     */
    updateDirectionalShadows() {
        const { renderer } = this;
        const camera = this.cameraComponent.camera;

        // if this camera uses directional shadow lights
        const shadowDirLights = renderer.culler.cameraDirShadowLights.get(camera);
        if (shadowDirLights) {

            for (let l = 0; l < shadowDirLights.length; l++) {
                const light = shadowDirLights[l];

                // a light with shadow bounds renders one shadow for all cameras, before the first
                // pass using it in the frame
                const shadowCamera = light._shadowBounds ? null : camera;

                // the shadow map is not already rendered for this light
                if (renderer.culler.dirLightShadows.get(light) !== shadowCamera) {
                    renderer.culler.dirLightShadows.set(light, shadowCamera);

                    // render the shadow before this render pass
                    const shadowPass = renderer._shadowRendererDirectional?.getLightRenderPass(light, shadowCamera);
                    if (shadowPass) {
                        this.internalBeforePasses.push(shadowPass);
                    }
                }
            }
        }
    }

    /**
     * Marks this pass as the first and the last one rendering its camera in the frame, keeping the
     * last pass of each camera in the renderer. As no RenderPassForward is nested under another one,
     * the passes execute in the order they are scheduled in, so the flags are final when before()
     * and after() read them. A pass scheduled again, before the next frame, keeps its flags.
     *
     * @ignore
     */
    updateCameraUse() {
        const lastPasses = this.renderer.cameraLastPasses;
        const camera = this.cameraComponent.camera;
        const prevPass = lastPasses.get(camera);
        if (prevPass !== this) {
            if (prevPass) {
                prevPass.lastCameraUse = false;
            }
            this.firstCameraUse = !prevPass;
            this.lastCameraUse = true;
            lastPasses.set(camera, this);
        }
    }

    /**
     * Collects the before-passes of the camera in the first pass rendering it, so they are
     * scheduled once, even when multiple RenderPassForward instances render the same camera (e.g.
     * CameraFrame's scenePass vs afterPass). Called after updateDirectionalShadows, so camera
     * before-passes execute after the directional shadow passes and can render into the freshly
     * updated shadow maps.
     *
     * @ignore
     */
    updateCameraBeforePasses() {
        if (this.firstCameraUse) {
            const { beforePasses } = this.cameraComponent.camera;
            for (let i = 0; i < beforePasses.length; i++) {
                this.internalBeforePasses.push(beforePasses[i]);
            }
        }
    }

    /**
     * Sets up the clears of the pass from its first layer render step.
     *
     * @ignore
     */
    updateClears() {

        // based on the first render action
        const step = this.layerRenderSteps[0];
        if (step) {

            // set up clear params if the camera covers the full viewport
            const camera = this.cameraComponent.camera;
            const fullSizeClearRect = camera.fullSizeClearRect;

            // when this pass renders the scene textures, the camera's clear color describes the scene
            // color attachment alone - the clear values of the scene texture attachments belong to
            // whoever owns them, and are left alone here. Otherwise each color attachment of the
            // render target clears to the color the camera specifies for it.
            const clearColor = fullSizeClearRect && step.clearColor;
            if (this.sceneTextures?.length) {
                this.setClearColor(clearColor ? this.clearColorFor(camera.clearColor, 0) : undefined, 0);
            } else {
                const count = this.colorArrayOps.length;
                for (let i = 0; i < count; i++) {
                    this.setClearColor(clearColor ? this.clearColorFor(camera.getClearColor(i), i) : undefined, i);
                }
            }
            this.setClearDepth(fullSizeClearRect && step.clearDepth && !this.noDepthClear ? camera.clearDepth : undefined);
            this.setClearStencil(fullSizeClearRect && step.clearStencil ? camera.clearStencil : undefined);
        }
    }

    /**
     * The value a color attachment is cleared to for the camera's clear color, which is in sRGB space.
     * A pass rendering linear values ({@link GAMMA_NONE}, as the scene passes of a camera frame do)
     * into an attachment which does not encode them clears it to the linear value, so that the color
     * shows as set once the frame is encoded for display. An attachment of an sRGB format encodes
     * what it stores, which the linear clear value of the render pass already accounts for.
     *
     * @param {Color} color - The camera's clear color.
     * @param {number} index - The index of the color attachment.
     * @returns {Color} The color to clear the attachment to.
     * @private
     */
    clearColorFor(color, index) {
        const renderTarget = this.renderTarget ?? this.device.backBuffer;
        if (this.gammaCorrection === GAMMA_NONE && !renderTarget?.isColorBufferSrgb(index)) {
            return _linearClearColor.linear(color);
        }
        return color;
    }

    frameUpdate() {
        super.frameUpdate();

        // the passes this pass depends on in the frame (shadows, camera before-passes) are collected
        // again each time the pass is scheduled, so they do not accumulate when the pass does not
        // render. They go to the internal before-passes, so the before-passes set up by the user stay
        this.internalBeforePasses.length = 0;

        this.updateCameraUse();
        this.updateDirectionalShadows();
        this.updateCameraBeforePasses();
        this.updateClears();

        // the camera's directional shadow map is shared with the other cameras, and is rendered
        // before the passes nested under this one, which could render another camera into it
        Debug.call(() => {
            const findForwardPass = (passes) => {
                for (let i = 0; i < passes.length; i++) {
                    const pass = passes[i];
                    const found = pass instanceof RenderPassForward ? pass :
                        findForwardPass(pass.internalBeforePasses) ?? findForwardPass(pass.beforePasses) ?? findForwardPass(pass.afterPasses);
                    if (found) {
                        return found;
                    }
                }
                return null;
            };
            const nested = findForwardPass(this.internalBeforePasses) ?? findForwardPass(this.beforePasses) ?? findForwardPass(this.afterPasses);
            Debug.assert(!nested, `The RenderPassForward rendering camera '${this.cameraComponent.entity.name}' has a RenderPassForward nested under it, among its before-passes or after-passes, or the before-passes of its camera, which is not supported. Render the passes one after the other instead, for example as the before-passes of a FramePass.`, this);
        });

        // Per step, request the frame setup its layer needs so it is ready when the pass executes:
        // under clustered lighting, a light cluster for the layer (shared between steps with the same
        // light set); and mesh-instance culling for the (camera, layer) pairs this pass renders,
        // gated by the same isEnabled check execute() uses so a disabled sub-layer (e.g. one left in
        // a persistent CameraFrame pass) is neither culled nor rendered. The same (camera, layer) as
        // both an opaque and a transparent step is de-duplicated by each request.
        const { renderer, scene, layerComposition, layerRenderSteps } = this;
        const camera = this.cameraComponent.camera;
        const clusteredLightingEnabled = scene.clusteredLightingEnabled;
        for (let i = 0; i < layerRenderSteps.length; i++) {
            const step = layerRenderSteps[i];

            if (clusteredLightingEnabled) {
                renderer.worldClustersAllocator.request(step);
            }

            if (layerComposition.isEnabled(step.layer, step.transparent)) {
                renderer.culler.requestMeshInstanceCull(camera, step.layer);
            }
        }
    }

    /**
     * The scene depth published for the camera of this pass earlier in the current frame, by a pass
     * of the application (see {@link CameraComponent#publishSceneDepthMap}), or null when there is
     * none, or when it is an attachment of the render target this pass renders into.
     *
     * @returns {Texture|null} The texture.
     * @private
     */
    _publishedSceneDepth() {
        const handle = this.cameraComponent.camera.sceneDepthMapHandle;
        const { texture } = handle;
        if (!texture || handle.renderVersion !== this.device.renderVersion || this._isAttachment(texture)) {
            return null;
        }
        return texture;
    }

    /**
     * Whether a texture is an attachment of the render target this pass renders into.
     *
     * @param {Texture} texture - The texture.
     * @returns {boolean} True when it is the depth buffer or a color buffer of the render target.
     * @private
     */
    _isAttachment(texture) {
        const rt = this.renderTarget;
        if (rt) {
            if (rt.depthBuffer === texture) {
                return true;
            }
            for (let i = 0; i < rt.colorBufferCount; i++) {
                if (rt.getColorBuffer(i) === texture) {
                    return true;
                }
            }
        }
        return false;
    }

    before() {

        // Clear the uniforms the scene textures are published to, so that a material sampling them
        // reports that they are not available - which is the case, as nothing has produced them for this
        // frame yet - instead of silently reading a texture this pass renders into, or one that another
        // camera published earlier in the frame. Only the first pass rendering to the render target they
        // are attached to does this, and only when no depth prepass published to those uniforms before it.
        // A depth the application published for this camera earlier in the frame stays readable.
        if (this.clearSceneTextures) {
            const { device } = this;
            this.sceneTextures.forEach((name) => {
                if (name === SCENETEXTURE_DEPTH) {
                    SceneDepthMapHandle.setUniform(device, this._publishedSceneDepth());
                } else {
                    device.scope.resolve(sceneTextureUniformNames[name]).setValue(null);
                }
            });
        }

        // the scene depth materials sample must not be a texture this pass renders into, which a depth
        // published by the application can be, for a camera that renders without a CameraFrame
        Debug.call(() => {
            const sceneDepth = this.device.scope.resolve(SceneDepthMapHandle.uniformName).value;
            if (sceneDepth && this._isAttachment(sceneDepth)) {
                Debug.warnOnce(`RenderPassForward: the scene depth map [${sceneDepth.name}] is an attachment of the render target [${this.renderTarget.name}] the pass renders into, so materials sampling the scene depth read the texture they render to. Publish a depth rendered to another texture, see CameraComponent#publishSceneDepthMap.`);
            }
        });

        // onPreRender event
        if (this.firstCameraUse) {
            this.scene.fire(EVENT_PRERENDER, this.cameraComponent);
        }

        // the device reverses the depth clears and depth states of a camera rendering with
        // reverse-z. Read after the prerender handlers, which can still change it.
        this.reverseZ = this.cameraComponent.camera.reverseZActive;
    }

    execute() {
        const { layerComposition, layerRenderSteps } = this;
        for (let i = 0; i < layerRenderSteps.length; i++) {
            const step = layerRenderSteps[i];
            const layer = step.layer;

            Debug.call(() => {
                const compLayer = layerComposition.getLayerByName(layer.name);
                if (!compLayer) {
                    Debug.warnOnce(`Layer ${layer.name} is not found in the scene and will not be rendered. Your render pass setup might need to be updated.`);
                }
            });

            if (layerComposition.isEnabled(layer, step.transparent)) {
                this.renderLayerRenderStep(step, i === 0);
            }
        }
    }

    precompile() {

        // the layers render as when the pass executes, into a precompile pass of the device, which
        // compiles the shaders and the render pipelines without rendering. The layer events are
        // not fired, as nothing renders
        const { device, layerComposition, layerRenderSteps } = this;
        device.startPrecompilePass(this.renderTarget);
        for (let i = 0; i < layerRenderSteps.length; i++) {
            const step = layerRenderSteps[i];
            if (layerComposition.isEnabled(step.layer, step.transparent)) {
                this.renderLayerRenderStep(step, i === 0, true);
            }
        }
        device.endPrecompilePass();

        // the passes which read the scene textures of the pass bind them as in a frame
        this.publishSceneTextures();
    }

    /**
     * Publishes the scene textures this pass rendered, making them available to the passes which
     * consume them. Note that the depth prepass publishes its own depth to the same uniform, from
     * its own after - the two are producers of the same thing, and this pass runs later, so the
     * scene texture depth, which additionally covers the blended geometry, is what the consumers
     * sample.
     *
     * @private
     */
    publishSceneTextures() {
        const sceneTextures = this.sceneTextures;
        if (this.sceneTexturesCamera && sceneTextures?.length) {
            const { renderTarget } = this;
            Debug.assert(renderTarget.colorBufferCount > sceneTextures.length,
                'The render target of a pass rendering the scene textures needs an attachment for each of them, in addition to the one holding the scene color.');

            for (let i = 0; i < sceneTextures.length; i++) {
                const name = sceneTextures[i];
                const texture = renderTarget.getColorBuffer(i + 1);

                if (name === SCENETEXTURE_DEPTH) {
                    // the depth is published for the camera, as well as to the global uniform. The
                    // sceneTexturesPS chunk always writes the reciprocal of the linear depth
                    this.sceneTexturesCamera.publishSceneDepthMap(texture, this.device.renderVersion, true, false, true, renderTarget.flipY);
                } else {
                    const uniformName = sceneTextureUniformNames[name];
                    Debug.assert(uniformName, `Scene texture '${name}' has no uniform to be published under, see sceneTextureUniformNames.`);
                    this.device.scope.resolve(uniformName).setValue(texture);
                }
            }
        }
    }

    after() {

        // Publish the scene textures before the events below, so that a handler reading them sees
        // the ones from this frame
        this.publishSceneTextures();

        // onPostRender event
        if (this.lastCameraUse) {
            this.scene.fire(EVENT_POSTRENDER, this.cameraComponent);
        }
    }

    /**
     * @param {LayerRenderStep} step - The layer render step.
     * @param {boolean} firstStep - True if this is the first render step in the render pass.
     * @param {boolean} [precompile] - True when the step only precompiles, see
     * {@link FramePass#precompile}, which does not fire the layer events.
     * @ignore
     */
    renderLayerRenderStep(step, firstStep, precompile = false) {

        const { renderer, scene } = this;
        const device = renderer.device;

        // layer
        const { layer, transparent } = step;
        const { cameraComponent } = this;

        DebugGraphics.pushGpuMarker(this.device, `Camera: ${cameraComponent ? cameraComponent.entity.name : 'Unnamed'}, Layer: ${layer.name}(${transparent ? 'TRANSP' : 'OPAQUE'})`);

        const drawTime = now();

        if (cameraComponent) {

            // override gamma correction, tone mapping and scene texture settings
            const originalGammaCorrection = cameraComponent.gammaCorrection;
            const originalToneMapping = cameraComponent.toneMapping;
            const originalSceneTextures = cameraComponent.shaderParams.sceneTextures;
            if (this.sceneTextures !== undefined) cameraComponent.shaderParams.sceneTextures = this.sceneTextures;
            if (this.gammaCorrection !== undefined) cameraComponent.gammaCorrection = this.gammaCorrection;
            if (this.toneMapping !== undefined) cameraComponent.toneMapping = this.toneMapping;

            // layer pre render event
            if (!precompile) {
                scene.fire(EVENT_PRERENDER_LAYER, cameraComponent, layer, transparent);
            }

            const options = {
                lightClusters: step.lightClusters
            };

            // shader pass - use setting from camera if available, otherwise forward
            const shaderPass = cameraComponent.camera.shaderPassInfo?.index ?? SHADER_FORWARD;

            // if this is not a first render action to the render target, or if the render target was not
            // fully cleared on pass start, we need to execute clears here
            if (!firstStep || !cameraComponent.camera.fullSizeClearRect) {
                options.clearColor = step.clearColor;
                options.clearDepth = step.clearDepth;
                options.clearStencil = step.clearStencil;

                // unlike the clear of the render pass itself, this clear is not attachment aware - it
                // clears all the color attachments of the render target, and so would also clear the
                // scene textures, which this pass does not own the content of
                Debug.assert(!(options.clearColor && this.sceneTextures?.length),
                    'Clearing the color inside a render pass which renders the scene textures is not supported, as the clear would also clear those. This happens when the camera does not clear the whole render target, or when it is not the first one rendering to it.', this);
            }

            const renderTarget = step.renderTarget ?? device.backBuffer;

            // splats are blended into every sample of a multisampled target, which makes them several
            // times more expensive to render
            Debug.call(() => {
                if (renderTarget?.samples > 1 && layer.gsplatPlacements.length > 0) {
                    Debug.warnOnce(`Gaussian splats on layer '${layer.name}' are rendered into the multisampled render target '${renderTarget.name}' (${renderTarget.samples} samples), which makes them several times more expensive to render. Render them into a single-sampled target: create the graphics device with antialias set to false, or use a CameraFrame with rendering.samples set to 1.`);
                }
            });

            renderer.renderForwardLayer(cameraComponent.camera, renderTarget, layer, transparent,
                shaderPass, options);

            // Revert temp frame stuff
            // TODO: this should not be here, as each rendering / clearing should explicitly set up what
            // it requires (the properties are part of render pipeline on WebGPU anyway)
            device.setDrawStates();
            device.setAlphaToCoverage(false);

            // layer post render event
            if (!precompile) {
                scene.fire(EVENT_POSTRENDER_LAYER, cameraComponent, layer, transparent);
            }

            // restore gamma correction, tone mapping and scene texture settings
            if (this.gammaCorrection !== undefined) cameraComponent.gammaCorrection = originalGammaCorrection;
            if (this.toneMapping !== undefined) cameraComponent.toneMapping = originalToneMapping;
            if (this.sceneTextures !== undefined) cameraComponent.shaderParams.sceneTextures = originalSceneTextures;
        }

        DebugGraphics.popGpuMarker(this.device);

        layer._renderTime += now() - drawTime;
    }

    // #if _DEBUG
    log(device, index) {
        super.log(device, index);

        if (Tracing.get(TRACEID_RENDER_PASS_DETAIL)) {

            const { layerComposition, cameraComponent, layerRenderSteps } = this;
            layerRenderSteps.forEach((step, index) => {

                const layer = step.layer;
                const enabled = layer.enabled && layerComposition.isEnabled(layer, step.transparent);

                Debug.trace(TRACEID_RENDER_PASS_DETAIL, `    ${index}:${
                    (` Cam: ${cameraComponent.entity.name}`).padEnd(22, ' ')
                }${(` Lay: ${layer.name}`).padEnd(22, ' ')
                }${step.transparent ? ' TRANSP' : ' OPAQUE'
                }${enabled ? ' ENABLED' : ' DISABLED'
                }${(` Meshes: ${layer.meshInstances.length}`).padEnd(5, ' ')
                }${index === 0 && this.firstCameraUse ? ' CAM-FIRST' : ''
                }${index === layerRenderSteps.length - 1 && this.lastCameraUse ? ' CAM-LAST' : ''}`
                );
            });
        }
    }
    // #endif
}

export { RenderPassForward };
