import { Debug } from '../core/debug.js';
import { EventHandler } from '../core/event-handler.js';
import { Color } from '../core/math/color.js';
import { Vec3 } from '../core/math/vec3.js';
import { Quat } from '../core/math/quat.js';
import { math } from '../core/math/math.js';
import { Mat3 } from '../core/math/mat3.js';
import { Mat4 } from '../core/math/mat4.js';
import { PIXELFORMAT_RGBA8, ADDRESS_CLAMP_TO_EDGE, FILTER_LINEAR } from '../platform/graphics/constants.js';
import { BAKE_COLORDIR, LAYERID_IMMEDIATE } from './constants.js';
import { LightingParams } from './lighting/lighting-params.js';
import { Sky } from './skybox/sky.js';
import { Immediate } from './immediate/immediate.js';
import { EnvLighting } from './graphics/env-lighting.js';
import { FogParams } from './fog-params.js';
import { getDefaultMaterial } from './materials/default-material.js';

/**
 * @import { Entity } from '../framework/entity.js'
 * @import { GraphicsDevice } from '../platform/graphics/graphics-device.js'
 * @import { LayerComposition } from './composition/layer-composition.js'
 * @import { Layer } from './layer.js'
 * @import { Renderer } from './renderer/renderer.js'
 * @import { Texture } from '../platform/graphics/texture.js'
 * @import { GSplatParams } from './gsplat-unified/gsplat-params.js'
 */

/**
 * A scene is a graphical representation of an environment. It manages the scene hierarchy, all
 * graphical objects, lights, and scene-wide properties.
 *
 * Each application has one at {@link AppBase#scene}. The scene owns the rendering setup that is
 * not tied to a single entity: the {@link layers} composition that decides render order; the
 * lighting environment through {@link ambientLight}, {@link skybox}, {@link envAtlas} and the
 * {@link sky} and {@link lighting} parameter objects; {@link exposure}, or {@link physicalUnits}
 * in its place, for overall brightness; the lightmapping settings; and the fog described below.
 *
 * The scene fires `prerender` and `postrender` for each camera that renders it, and `precull`
 * and `postcull` around visibility culling. Per-frame work that needs to know the camera belongs
 * in those handlers.
 *
 * Fog is scene-wide: {@link fog} is a read-only {@link FogParams} whose `type`, `color`, `start`
 * and `end` you set, and {@link CameraComponent#fog} can override it for a single camera.
 *
 * @example
 * // Light the scene from a prefiltered environment and brighten it slightly
 * app.scene.envAtlas = envAtlasAsset.resource;
 * app.scene.skybox = skyboxAsset.resource;
 * app.scene.exposure = 1.2;
 * @example
 * // Run code for each camera just before it renders the scene
 * app.scene.on('prerender', (camera) => {
 *     // camera is the CameraComponent about to render
 * });
 * @category Graphics
 */
class Scene extends EventHandler {
    /**
     * Fired when the layer composition is set. Use this event to add callbacks or advanced
     * properties to your layers. The handler is passed the old and the new
     * {@link LayerComposition}.
     *
     * @event
     * @example
     * app.scene.on('set:layers', (oldComp, newComp) => {
     *     const list = newComp.layerList;
     *     for (let i = 0; i < list.length; i++) {
     *         const layer = list[i];
     *         switch (layer.name) {
     *             case 'MyLayer':
     *                 layer.onEnable = myOnEnableFunction;
     *                 layer.onDisable = myOnDisableFunction;
     *                 break;
     *             case 'MyOtherLayer':
     *                 layer.clearColorBuffer = true;
     *                 break;
     *         }
     *     }
     * });
     */
    static EVENT_SETLAYERS = 'set:layers';

    /**
     * Fired when the sky is created to display a texture, which happens before it is rendered
     * after the texture it displays or the type of the sky changes, or after the sky is enabled.
     * The handler is passed the {@link Texture} the sky displays: the {@link skybox} or, when
     * {@link skyboxMip} is above 0 or there is no skybox, a texture of the environment lighting.
     *
     * @event
     * @example
     * app.scene.on('set:skybox', (texture) => {
     *     console.log(`The sky displays ${texture.name}`);
     * });
     */
    static EVENT_SETSKYBOX = 'set:skybox';

    /**
     * Fired before the camera renders the scene. The handler is passed the {@link CameraComponent}
     * that will render the scene.
     *
     * @event
     * @example
     * app.scene.on('prerender', (camera) => {
     *    console.log(`Camera ${camera.entity.name} will render the scene`);
     * });
     */
    static EVENT_PRERENDER = 'prerender';

    /**
     * Fired when the camera renders the scene. The handler is passed the {@link CameraComponent}
     * that rendered the scene.
     *
     * @event
     * @example
     * app.scene.on('postrender', (camera) => {
     *    console.log(`Camera ${camera.entity.name} rendered the scene`);
     * });
     */
    static EVENT_POSTRENDER = 'postrender';

    /**
     * Fired before the camera renders a layer. The handler is passed the {@link CameraComponent},
     * the {@link Layer} that will be rendered, and a boolean parameter set to true if the layer is
     * transparent. This is called during rendering to a render target or a default framebuffer, and
     * additional rendering can be performed here, for example using {@link QuadRender#render}.
     *
     * @event
     * @example
     * app.scene.on('prerender:layer', (camera, layer, transparent) => {
     *    console.log(`Camera ${camera.entity.name} will render the layer ${layer.name} (transparent: ${transparent})`);
     * });
     */
    static EVENT_PRERENDER_LAYER = 'prerender:layer';

    /**
     * Fired when the camera renders a layer. The handler is passed the {@link CameraComponent},
     * the {@link Layer} that will be rendered, and a boolean parameter set to true if the layer is
     * transparent. This is called during rendering to a render target or a default framebuffer, and
     * additional rendering can be performed here, for example using {@link QuadRender#render}.
     *
     * @event
     * @example
     * app.scene.on('postrender:layer', (camera, layer, transparent) => {
     *    console.log(`Camera ${camera.entity.name} rendered the layer ${layer.name} (transparent: ${transparent})`);
     * });
     */
    static EVENT_POSTRENDER_LAYER = 'postrender:layer';

    /**
     * Fired before mesh instance visibility culling is performed for a camera, just before the
     * camera's culling frustum is refreshed (so a handler may still adjust the camera). The handler
     * is passed the {@link CameraComponent} being culled, or null when the culling is internal (for
     * example when culling shadow casters for a light's shadow map). Note that light visibility
     * culling happens earlier in the frame and is not bracketed by this event.
     *
     * @event
     * @example
     * app.scene.on('precull', (camera) => {
     *    if (camera) {
     *        console.log(`Visibility culling will be performed for camera ${camera.entity.name}`);
     *    }
     * });
     */
    static EVENT_PRECULL = 'precull';

    /**
     * Fired after mesh instance visibility culling is performed for a camera; mesh instance
     * visibility (such as {@link MeshInstance#visibleThisFrame}) is up to date when this fires. The
     * handler is passed the {@link CameraComponent} that was culled, or null when the culling is
     * internal (for example when culling shadow casters for a light's shadow map).
     *
     * @event
     * @example
     * app.scene.on('postcull', (camera) => {
     *    if (camera) {
     *        console.log(`Visibility culling was performed for camera ${camera.entity.name}`);
     *    }
     * });
     */
    static EVENT_POSTCULL = 'postcull';

    /**
     * If enabled, the ambient lighting will be baked into lightmaps. This will be either the
     * {@link skybox} if set up, otherwise {@link ambientLight}. Defaults to false.
     */
    ambientBake = false;

    /**
     * If {@link ambientBake} is true, this specifies the brightness of ambient occlusion. Typical
     * range is -1 to 1. Defaults to 0, representing no change to brightness.
     */
    ambientBakeOcclusionBrightness = 0;

    /**
     * If {@link ambientBake} is true, this specifies the contrast of ambient occlusion. Typical
     * range is -1 to 1. Defaults to 0, representing no change to contrast.
     */
    ambientBakeOcclusionContrast = 0;

    /**
     * The color of the scene's ambient light, specified in sRGB color space. Defaults to black
     * (0, 0, 0).
     */
    ambientLight = new Color(0, 0, 0);

    /**
     * The luminosity of the scene's ambient light in lux (lm/m^2). Used if physicalUnits is true. Defaults to 0.
     */
    ambientLuminance = 0;

    /**
     * The exposure value tweaks the overall brightness of the scene. Ignored if physicalUnits is true. Defaults to 1.
     */
    exposure = 1;

    /**
     * The lightmap resolution multiplier. Defaults to 1.
     */
    lightmapSizeMultiplier = 1;

    /**
     * The maximum lightmap resolution. Defaults to 2048.
     */
    lightmapMaxResolution = 2048;

    /**
     * The lightmap baking mode. Can be:
     *
     * - {@link BAKE_COLOR}: single color lightmap
     * - {@link BAKE_COLORDIR}: single color lightmap + dominant light direction (used for bump or
     * specular). Only lights with bakeDir=true will be used for generating the dominant light
     * direction.
     *
     * Defaults to {@link BAKE_COLORDIR}.
     *
     * @type {number}
     */
    lightmapMode = BAKE_COLORDIR;

    /**
     * Enables bilateral filter on runtime baked color lightmaps, which removes the noise and
     * banding while preserving the edges. Defaults to false. Note that the filtering takes place
     * in the image space of the lightmap, and it does not filter across lightmap UV space seams,
     * often making the seams more visible. It's important to balance the strength of the filter
     * with number of samples used for lightmap baking to limit the visible artifacts.
     */
    lightmapFilterEnabled = false;

    /**
     * Enables HDR lightmaps. This can result in smoother lightmaps especially when many samples
     * are used. Defaults to false.
     */
    lightmapHDR = false;

    /**
     * The root entity of the scene, which is usually the only child to the {@link Application}
     * root entity.
     *
     * @type {Entity}
     */
    root = null;

    /**
     * Use physically based units for cameras and lights. When used, the exposure value is ignored.
     */
    physicalUnits = false;

    /**
     * Environment lighting atlas
     *
     * @type {Texture|null}
     * @private
     */
    _envAtlas = null;

    /**
     * The skybox cubemap as set by user (gets used when skyboxMip === 0)
     *
     * @type {Texture|null}
     * @private
     */
    _skyboxCubeMap = null;

    /**
     * The fog parameters.
     *
     * @private
     */
    _fogParams = new FogParams();

    /**
     * The renderer rendering this scene, set when the renderer is created.
     *
     * @type {Renderer|null}
     * @ignore
     */
    renderer = null;

    /**
     * Create a new Scene instance.
     *
     * @param {GraphicsDevice} graphicsDevice - The graphics device used to manage this scene.
     * @ignore
     */
    constructor(graphicsDevice) {
        super();

        Debug.assert(graphicsDevice, 'Scene constructor takes a GraphicsDevice as a parameter, and it was not provided.');
        this.device = graphicsDevice;

        this._gravity = new Vec3(0, -9.8, 0);

        /**
         * @type {LayerComposition}
         * @private
         */
        this._layers = null;

        /**
         * Array of 6 prefiltered lighting data cubemaps.
         *
         * @type {Texture[]}
         * @private
         */
        this._prefilteredCubemaps = [];

        // internally generated envAtlas owned by the scene
        this._internalEnvAtlas = null;

        this._skyboxIntensity = 1;
        this._skyboxLuminance = 20000;
        this._skyboxMip = 0;
        this._skyboxHighlightMultiplier = 1;

        this._skyboxRotationShaderInclude = false;
        this._skyboxRotation = new Quat();
        this._skyboxRotationMat3 = new Mat3();
        this._skyboxRotationMat4 = new Mat4();

        // ambient light lightmapping properties
        this._ambientBakeNumSamples = 1;
        this._ambientBakeSpherePart = 0.4;

        this._lightmapFilterRange = 10;
        this._lightmapFilterSmoothness = 0.2;

        // clustered lighting
        this._clusteredLightingEnabled = true;
        this._lightingParams = new LightingParams(this.device.supportsAreaLights, this.device.maxTextureSize, () => {
            this.updateShaders = true;
        });

        /**
         * When true (default), loaded gsplat assets include the extra data needed for
         * {@link GSPLAT_RENDERER_RASTER_CPU_SORT} and non-unified gsplat rendering. Set to false
         * **before** you start loading a gsplat asset (e.g. before {@link AppBase#assets}.load) to
         * use less memory if you only need unified rendering with GPU sorting. Each load uses the
         * value in effect when that load begins.
         *
         * @type {boolean}
         * @ignore
         */
        this.gsplatCentersEnabled = true;

        // gsplat params are initialized by GSplatComponentSystem when it is included in the app
        /**
         * @type {GSplatParams|null}
         * @ignore
         */
        this._gsplatParams = null;

        // skybox
        this._sky = new Sky(this);

        this._stats = {
            meshInstances: 0,
            lights: 0,
            dynamicLights: 0,
            bakedLights: 0,
            updateShadersTime: 0 // deprecated
        };

        /**
         * This flag indicates changes were made to the scene which may require recompilation of
         * shaders that reference global settings.
         *
         * @ignore
         */
        this.updateShaders = true;

        this._shaderVersion = 0;

        // immediate rendering
        this.immediate = new Immediate(this.device);
    }

    /**
     * Gets the default layer used by the immediate drawing functions.
     *
     * @type {Layer}
     * @ignore
     */
    get defaultDrawLayer() {
        return this.layers.getLayerById(LAYERID_IMMEDIATE);
    }

    /**
     * Sets the number of samples used to bake the ambient light into the lightmap. Note that
     * {@link ambientBake} must be true for this to have an effect. Defaults to 1. Maximum value
     * is 255.
     *
     * @type {number}
     */
    set ambientBakeNumSamples(value) {
        this._ambientBakeNumSamples = math.clamp(Math.floor(value), 1, 255);
    }

    /**
     * Gets the number of samples used to bake the ambient light into the lightmap.
     *
     * @type {number}
     */
    get ambientBakeNumSamples() {
        return this._ambientBakeNumSamples;
    }

    /**
     * Sets the part of the sphere which represents the source of ambient light. Note that
     * {@link ambientBake} must be true for this to have an effect. The valid range is 0..1,
     * representing a part of the sphere from top to the bottom. A value of 0.5 represents the
     * upper hemisphere. A value of 1 represents a full sphere. Defaults to 0.4, which is a smaller
     * upper hemisphere as this requires fewer samples to bake.
     *
     * @type {number}
     */
    set ambientBakeSpherePart(value) {
        this._ambientBakeSpherePart = math.clamp(value, 0.001, 1);
    }

    /**
     * Gets the part of the sphere which represents the source of ambient light.
     *
     * @type {number}
     */
    get ambientBakeSpherePart() {
        return this._ambientBakeSpherePart;
    }

    /**
     * Sets whether clustered lighting is enabled. Set to false before the first frame is rendered
     * to use non-clustered lighting. Defaults to true.
     *
     * @type {boolean}
     */
    set clusteredLightingEnabled(value) {

        if (this.device.isWebGPU && !value) {
            Debug.warnOnce('WebGPU currently only supports clustered lighting, and this cannot be disabled.');
            return;
        }

        if (!this._clusteredLightingEnabled && value) {
            console.error('Turning on disabled clustered lighting is not currently supported');
            return;
        }

        this._clusteredLightingEnabled = value;
    }

    /**
     * Gets whether clustered lighting is enabled.
     *
     * @type {boolean}
     */
    get clusteredLightingEnabled() {
        return this._clusteredLightingEnabled;
    }

    /**
     * Sets the environment lighting atlas: prefiltered mip levels of the environment packed into a
     * single equirectangular texture. To build one from an equirectangular or cubemap source, use
     * `EnvLighting.generateLightingSource` followed by `EnvLighting.generateAtlas`; a raw HDR
     * texture assigned here will not light the scene correctly.
     *
     * @type {Texture|null}
     */
    set envAtlas(value) {
        if (value !== this._envAtlas) {
            this._envAtlas = value;

            // make sure required options are set up on the texture
            if (value) {
                value.addressU = ADDRESS_CLAMP_TO_EDGE;
                value.addressV = ADDRESS_CLAMP_TO_EDGE;
                value.minFilter = FILTER_LINEAR;
                value.magFilter = FILTER_LINEAR;
                value.mipmaps = false;
            }

            this._prefilteredCubemaps = [];
            if (this._internalEnvAtlas) {
                this._internalEnvAtlas.destroy();
                this._internalEnvAtlas = null;
            }

            this._resetSkyMesh();
        }
    }

    /**
     * Gets the environment lighting atlas.
     *
     * @type {Texture|null}
     */
    get envAtlas() {
        return this._envAtlas;
    }

    /**
     * Sets the {@link LayerComposition} that defines rendering order of this scene.
     *
     * @type {LayerComposition}
     */
    set layers(layers) {
        const prev = this._layers;
        this._layers = layers;
        this.fire('set:layers', prev, layers);
    }

    /**
     * Gets the {@link LayerComposition} that defines rendering order of this scene.
     *
     * @type {LayerComposition}
     */
    get layers() {
        return this._layers;
    }

    /**
     * Gets the {@link Sky} that defines sky properties.
     *
     * @type {Sky}
     */
    get sky() {
        return this._sky;
    }

    /**
     * Gets the {@link LightingParams} that define lighting parameters.
     *
     * @type {LightingParams}
     */
    get lighting() {
        return this._lightingParams;
    }

    /**
     * Gets the GSplat parameters.
     *
     * @type {GSplatParams}
     */
    get gsplat() {
        Debug.assert(this._gsplatParams, 'Scene#gsplat requires GSplatComponentSystem to be included in the app.');
        return /** @type {GSplatParams} */ (this._gsplatParams);
    }

    /**
     * Gets the GSplat parameters, or null when GSplatComponentSystem is not included in the app.
     *
     * @returns {GSplatParams|null} The GSplat parameters.
     * @ignore
     */
    getGsplatParams() {
        return this._gsplatParams;
    }

    /**
     * Sets the GSplat parameters owned by GSplatComponentSystem.
     *
     * @param {GSplatParams|null} value - The GSplat parameters.
     * @ignore
     */
    setGsplatParams(value) {
        this._gsplatParams = value;
    }

    /**
     * Gets the {@link FogParams} that define fog parameters.
     *
     * @type {FogParams}
     */
    get fog() {
        return this._fogParams;
    }

    /**
     * Sets the range parameter of the bilateral filter. It's used when
     * {@link lightmapFilterEnabled} is enabled. Larger value applies more widespread blur. This
     * needs to be a positive non-zero value. Defaults to 10.
     *
     * @type {number}
     */
    set lightmapFilterRange(value) {
        this._lightmapFilterRange = Math.max(value, 0.001);
    }

    /**
     * Gets the range parameter of the bilateral filter.
     *
     * @type {number}
     */
    get lightmapFilterRange() {
        return this._lightmapFilterRange;
    }

    /**
     * Sets the spatial parameter of the bilateral filter. It's used when
     * {@link lightmapFilterEnabled} is enabled. Larger value blurs less similar colors. This
     * needs to be a positive non-zero value. Defaults to 0.2.
     *
     * @type {number}
     */
    set lightmapFilterSmoothness(value) {
        this._lightmapFilterSmoothness = Math.max(value, 0.001);
    }

    /**
     * Gets the spatial parameter of the bilateral filter.
     *
     * @type {number}
     */
    get lightmapFilterSmoothness() {
        return this._lightmapFilterSmoothness;
    }

    /**
     * Sets the 6 prefiltered cubemaps acting as the source of image-based lighting.
     *
     * @type {Texture[]}
     */
    set prefilteredCubemaps(value) {
        value = value || [];
        const cubemaps = this._prefilteredCubemaps;
        const changed = cubemaps.length !== value.length || cubemaps.some((c, i) => c !== value[i]);

        if (changed) {
            const complete = value.length === 6 && value.every(c => !!c);

            if (complete) {
                // update env atlas
                this._internalEnvAtlas = EnvLighting.generatePrefilteredAtlas(value, {
                    target: this._internalEnvAtlas
                });

                this._envAtlas = this._internalEnvAtlas;
            } else {
                if (this._internalEnvAtlas) {
                    this._internalEnvAtlas.destroy();
                    this._internalEnvAtlas = null;
                }
                this._envAtlas = null;
            }

            this._prefilteredCubemaps = value.slice();
            this._resetSkyMesh();
        }
    }

    /**
     * Gets the 6 prefiltered cubemaps acting as the source of image-based lighting.
     *
     * @type {Texture[]}
     */
    get prefilteredCubemaps() {
        return this._prefilteredCubemaps;
    }

    /**
     * Sets the base cubemap texture used as the scene's skybox when skyboxMip is 0. Defaults to null.
     *
     * For a sky that needs no cubemap asset, `playcanvas/scripts/esm/sky/procedural-sky.mjs`
     * renders an analytic daylight sky and keeps a directional light aligned with the sun so
     * direct lighting and shadows match. Related scene-dressing scripts ship alongside it:
     * `water.mjs`, `grid.mjs` and `shadow-catcher.mjs`.
     *
     * @type {Texture|null}
     */
    set skybox(value) {
        if (value !== this._skyboxCubeMap) {
            this._skyboxCubeMap = value;
            this._resetSkyMesh();
        }
    }

    /**
     * Gets the base cubemap texture used as the scene's skybox when skyboxMip is 0.
     *
     * @type {Texture|null}
     */
    get skybox() {
        return this._skyboxCubeMap;
    }

    /**
     * Sets the multiplier for skybox intensity. Defaults to 1. Unused if physical units are used.
     *
     * @type {number}
     */
    set skyboxIntensity(value) {
        // a uniform set every frame, which neither the sky nor the shaders of the materials
        // need to be rebuilt for
        this._skyboxIntensity = value;
    }

    /**
     * Gets the multiplier for skybox intensity.
     *
     * @type {number}
     */
    get skyboxIntensity() {
        return this._skyboxIntensity;
    }

    /**
     * Sets the brightness of the skybox and of the environment lighting in lux (lm/m^2), used
     * instead of {@link skyboxIntensity} when {@link physicalUnits} is true: the scale applied to
     * the environment so that the lighting it gives the scene is in lux. Defaults to 20000, a
     * sunny day, which suits the default aperture, shutter and sensitivity of a camera.
     *
     * @type {number}
     */
    set skyboxLuminance(value) {
        // a uniform set every frame, like skyboxIntensity
        this._skyboxLuminance = value;
    }

    /**
     * Gets the brightness of the skybox and of the environment lighting in lux (lm/m^2).
     *
     * @type {number}
     */
    get skyboxLuminance() {
        return this._skyboxLuminance;
    }

    /**
     * Sets the mip level of the skybox to be displayed. Only valid for prefiltered cubemap skyboxes.
     * Defaults to 0 (base level).
     *
     * @type {number}
     */
    set skyboxMip(value) {
        if (value !== this._skyboxMip) {
            this._skyboxMip = value;
            this._sky.updateParameters();

            // lets the application load the faces of its skybox asset, needed at mip level 0
            this.fire('set:skyboxMip', value);
        }
    }

    /**
     * Gets the mip level of the skybox to be displayed.
     *
     * @type {number}
     */
    get skyboxMip() {
        return this._skyboxMip;
    }

    /**
     * Sets the highlight multiplier for the skybox. The HDR skybox can represent brightness levels
     * up to a maximum of 64, with any values beyond this being clipped. This limitation prevents
     * the accurate representation of extremely bright sources, such as the Sun, which can affect
     * HDR bloom rendering by not producing enough bloom. The multiplier adjusts the brightness
     * after clipping, enhancing the bloom effect for bright sources. Defaults to 1.
     *
     * @type {number}
     */
    set skyboxHighlightMultiplier(value) {
        if (value !== this._skyboxHighlightMultiplier) {
            this._skyboxHighlightMultiplier = value;
            this._sky.updateParameters();
        }
    }

    /**
     * Gets the highlight multiplied for the skybox.
     *
     * @type {number}
     */
    get skyboxHighlightMultiplier() {
        return this._skyboxHighlightMultiplier;
    }

    /**
     * Sets the rotation of the skybox to be displayed. Defaults to {@link Quat.IDENTITY}.
     *
     * @type {Quat}
     */
    set skyboxRotation(value) {
        if (!this._skyboxRotation.equals(value)) {

            const isIdentity = value.equals(Quat.IDENTITY);
            this._skyboxRotation.copy(value);

            if (isIdentity) {
                this._skyboxRotationMat3.setIdentity();
            } else {
                this._skyboxRotationMat4.setTRS(Vec3.ZERO, value, Vec3.ONE);
                this._skyboxRotationMat3.invertMat4(this._skyboxRotationMat4);
            }

            // only reset sky / rebuild scene shaders if rotation changed away from identity for the first time
            if (!this._skyboxRotationShaderInclude && !isIdentity) {
                this._skyboxRotationShaderInclude = true;
                this._resetSkyMesh();
            }
        }
    }

    /**
     * Gets the rotation of the skybox to be displayed. Use the setter to update skybox state.
     *
     * @type {Readonly<Quat>}
     */
    get skyboxRotation() {
        return this._skyboxRotation;
    }

    destroy() {
        this._sky.destroy();
        this.root = null;
        this.off();
    }

    drawLine(start, end, color = Color.WHITE, depthTest = true, layer = this.defaultDrawLayer) {
        const batch = this.immediate.getBatch(layer, depthTest);
        batch.addLines([start, end], [color, color]);
    }

    drawLines(positions, colors, depthTest = true, layer = this.defaultDrawLayer) {
        const batch = this.immediate.getBatch(layer, depthTest);
        batch.addLines(positions, colors);
    }

    drawLineArrays(positions, colors, depthTest = true, layer = this.defaultDrawLayer) {
        const batch = this.immediate.getBatch(layer, depthTest);
        batch.addLinesArrays(positions, colors);
    }

    applySettings(settings) {
        const physics = settings.physics;
        const render = settings.render;

        // settings
        this._gravity.set(physics.gravity[0], physics.gravity[1], physics.gravity[2]);
        this.ambientLight.set(render.global_ambient[0], render.global_ambient[1], render.global_ambient[2]);
        this.ambientLuminance = render.ambientLuminance ?? 0;
        this.fog.type = render.fog;
        this.fog.color.set(render.fog_color[0], render.fog_color[1], render.fog_color[2]);
        this.fog.start = render.fog_start;
        this.fog.end = render.fog_end;
        this.fog.density = render.fog_density;
        this.lightmapSizeMultiplier = render.lightmapSizeMultiplier;
        this.lightmapMaxResolution = render.lightmapMaxResolution;
        this.lightmapMode = render.lightmapMode;
        this.exposure = render.exposure;
        this.skyboxIntensity = render.skyboxIntensity ?? 1;
        this.skyboxLuminance = render.skyboxLuminance ?? 20000;
        this.skyboxMip = render.skyboxMip ?? 0;

        if (render.skyboxRotation) {
            this.skyboxRotation = (new Quat()).setFromEulerAngles(render.skyboxRotation[0], render.skyboxRotation[1], render.skyboxRotation[2]);
        }

        this.sky.applySettings(render);

        this.clusteredLightingEnabled = render.clusteredLightingEnabled ?? false;
        this.lighting.applySettings(render);

        this.getGsplatParams()?.applySettings(render);

        // bake settings
        [
            'lightmapFilterEnabled',
            'lightmapFilterRange',
            'lightmapFilterSmoothness',
            'ambientBake',
            'ambientBakeNumSamples',
            'ambientBakeSpherePart',
            'ambientBakeOcclusionBrightness',
            'ambientBakeOcclusionContrast'
        ].forEach((setting) => {
            if (render.hasOwnProperty(setting)) {
                this[setting] = render[setting];
            }
        });

        this._resetSkyMesh();
    }

    // get the actual texture to use for skybox rendering
    _getSkyboxTex() {
        const cubemaps = this._prefilteredCubemaps;

        if (this._skyboxMip) {
            // skybox selection for some reason has always skipped the 32x32 prefiltered mipmap, presumably a bug.
            // we can't simply fix this and map 3 to the correct level, since doing so has the potential
            // to change the look of existing scenes dramatically.
            // NOTE: the table skips the 32x32 mipmap
            const skyboxMapping = [0, 1, /* 2 */ 3, 4, 5, 6];

            // select blurry texture for use on the skybox
            return cubemaps[skyboxMapping[this._skyboxMip]] || this._envAtlas || cubemaps[0] || this._skyboxCubeMap;
        }

        return this._skyboxCubeMap || cubemaps[0] || this._envAtlas;
    }

    _updateSkyMesh() {
        if (!this.sky.skyMesh) {
            this.sky.updateSkyMesh();
        }
        this.sky.update();
    }

    _resetSkyMesh() {
        this.sky.resetSkyMesh();
        this.updateShaders = true;
    }

    /**
     * Sets the cubemap for the scene skybox.
     *
     * @param {Texture[]} [cubemaps] - An array of cubemaps corresponding to the skybox at
     * different mip levels. If undefined, scene will remove skybox. Cubemap array should be of
     * size 7, with the first element (index 0) corresponding to the base cubemap (mip level 0)
     * with original resolution. Each remaining element (index 1-6) corresponds to a fixed
     * prefiltered resolution (128x128, 64x64, 32x32, 16x16, 8x8, 4x4).
     */
    setSkybox(cubemaps) {
        if (!cubemaps) {
            this.skybox = null;
            this.envAtlas = null;
        } else {
            this.skybox = cubemaps[0] || null;
            if (cubemaps[1] && !cubemaps[1].cubemap) {
                // prefiltered data is an env atlas
                this.envAtlas = cubemaps[1];
            } else {
                // prefiltered data is a set of cubemaps
                this.prefilteredCubemaps = cubemaps.slice(1);
            }
        }
    }

    /**
     * Gets the lightmap pixel format.
     *
     * @type {number}
     */
    get lightmapPixelFormat() {
        return this.lightmapHDR && this.device.getRenderableHdrFormat() || PIXELFORMAT_RGBA8;
    }

    // ---- deprecated block start ----

    /**
     * @deprecated No replacement is available.
     * @ignore
     */
    get defaultMaterial() {
        Debug.deprecated('Scene#defaultMaterial is deprecated.');
        return getDefaultMaterial(this.device);
    }

    /**
     * @deprecated Use Scene#fog.color instead.
     * @ignore
     */
    set fogColor(value) {
        Debug.deprecated('Scene#fogColor is deprecated. Use Scene#fog.color instead.');
        this.fog.color = value;
    }

    /**
     * @deprecated Use Scene#fog.color instead.
     * @ignore
     */
    get fogColor() {
        Debug.deprecated('Scene#fogColor is deprecated. Use Scene#fog.color instead.');
        return this.fog.color;
    }

    /**
     * @deprecated Use Scene#fog.end instead.
     * @ignore
     */
    set fogEnd(value) {
        Debug.deprecated('Scene#fogEnd is deprecated. Use Scene#fog.end instead.');
        this.fog.end = value;
    }

    /**
     * @deprecated Use Scene#fog.end instead.
     * @ignore
     */
    get fogEnd() {
        Debug.deprecated('Scene#fogEnd is deprecated. Use Scene#fog.end instead.');
        return this.fog.end;
    }

    /**
     * @deprecated Use Scene#fog.start instead.
     * @ignore
     */
    set fogStart(value) {
        Debug.deprecated('Scene#fogStart is deprecated. Use Scene#fog.start instead.');
        this.fog.start = value;
    }

    /**
     * @deprecated Use Scene#fog.start instead.
     * @ignore
     */
    get fogStart() {
        Debug.deprecated('Scene#fogStart is deprecated. Use Scene#fog.start instead.');
        return this.fog.start;
    }

    /**
     * @deprecated Use Scene#fog.density instead.
     * @ignore
     */
    set fogDensity(value) {
        Debug.deprecated('Scene#fogDensity is deprecated. Use Scene#fog.density instead.');
        this.fog.density = value;
    }

    /**
     * @deprecated Use Scene#fog.density instead.
     * @ignore
     */
    get fogDensity() {
        Debug.deprecated('Scene#fogDensity is deprecated. Use Scene#fog.density instead.');
        return this.fog.density;
    }

    /**
     * @deprecated Use Scene#prefilteredCubemaps instead.
     * @ignore
     */
    set skyboxPrefiltered128(value) {
        Debug.deprecated('Scene#skyboxPrefiltered128 is deprecated. Use Scene#prefilteredCubemaps instead.');
        this._prefilteredCubemaps[0] = value;
        this.updateShaders = true;
    }

    /**
     * @deprecated Use Scene#prefilteredCubemaps instead.
     * @ignore
     */
    get skyboxPrefiltered128() {
        Debug.deprecated('Scene#skyboxPrefiltered128 is deprecated. Use Scene#prefilteredCubemaps instead.');
        return this._prefilteredCubemaps[0];
    }

    /**
     * @deprecated Use Scene#prefilteredCubemaps instead.
     * @ignore
     */
    set skyboxPrefiltered64(value) {
        Debug.deprecated('Scene#skyboxPrefiltered64 is deprecated. Use Scene#prefilteredCubemaps instead.');
        this._prefilteredCubemaps[1] = value;
        this.updateShaders = true;
    }

    /**
     * @deprecated Use Scene#prefilteredCubemaps instead.
     * @ignore
     */
    get skyboxPrefiltered64() {
        Debug.deprecated('Scene#skyboxPrefiltered64 is deprecated. Use Scene#prefilteredCubemaps instead.');
        return this._prefilteredCubemaps[1];
    }

    /**
     * @deprecated Use Scene#prefilteredCubemaps instead.
     * @ignore
     */
    set skyboxPrefiltered32(value) {
        Debug.deprecated('Scene#skyboxPrefiltered32 is deprecated. Use Scene#prefilteredCubemaps instead.');
        this._prefilteredCubemaps[2] = value;
        this.updateShaders = true;
    }

    /**
     * @deprecated Use Scene#prefilteredCubemaps instead.
     * @ignore
     */
    get skyboxPrefiltered32() {
        Debug.deprecated('Scene#skyboxPrefiltered32 is deprecated. Use Scene#prefilteredCubemaps instead.');
        return this._prefilteredCubemaps[2];
    }

    /**
     * @deprecated Use Scene#prefilteredCubemaps instead.
     * @ignore
     */
    set skyboxPrefiltered16(value) {
        Debug.deprecated('Scene#skyboxPrefiltered16 is deprecated. Use Scene#prefilteredCubemaps instead.');
        this._prefilteredCubemaps[3] = value;
        this.updateShaders = true;
    }

    /**
     * @deprecated Use Scene#prefilteredCubemaps instead.
     * @ignore
     */
    get skyboxPrefiltered16() {
        Debug.deprecated('Scene#skyboxPrefiltered16 is deprecated. Use Scene#prefilteredCubemaps instead.');
        return this._prefilteredCubemaps[3];
    }

    /**
     * @deprecated Use Scene#prefilteredCubemaps instead.
     * @ignore
     */
    set skyboxPrefiltered8(value) {
        Debug.deprecated('Scene#skyboxPrefiltered8 is deprecated. Use Scene#prefilteredCubemaps instead.');
        this._prefilteredCubemaps[4] = value;
        this.updateShaders = true;
    }

    /**
     * @deprecated Use Scene#prefilteredCubemaps instead.
     * @ignore
     */
    get skyboxPrefiltered8() {
        Debug.deprecated('Scene#skyboxPrefiltered8 is deprecated. Use Scene#prefilteredCubemaps instead.');
        return this._prefilteredCubemaps[4];
    }

    /**
     * @deprecated Use Scene#prefilteredCubemaps instead.
     * @ignore
     */
    set skyboxPrefiltered4(value) {
        Debug.deprecated('Scene#skyboxPrefiltered4 is deprecated. Use Scene#prefilteredCubemaps instead.');
        this._prefilteredCubemaps[5] = value;
        this.updateShaders = true;
    }

    /**
     * @deprecated Use Scene#prefilteredCubemaps instead.
     * @ignore
     */
    get skyboxPrefiltered4() {
        Debug.deprecated('Scene#skyboxPrefiltered4 is deprecated. Use Scene#prefilteredCubemaps instead.');
        return this._prefilteredCubemaps[5];
    }

    get models() {
        this._models ??= [];
        return this._models;
    }

    // ---- deprecated block end ----
}

export { Scene };
