import { Debug } from '../core/debug.js';
import { EventHandler } from '../core/event-handler.js';
import { Color } from '../core/math/color.js';
import { Vec3 } from '../core/math/vec3.js';
import { math } from '../core/math/math.js';
import { PIXELFORMAT_RGBA8 } from '../platform/graphics/constants.js';
import { BAKE_COLORDIR, LAYERID_IMMEDIATE } from './constants.js';
import { LightingParams } from './lighting/lighting-params.js';
import { Background } from './sky/background.js';
import { Environment } from './sky/environment.js';
import { ENVATLAS_LEVELS } from './sky/sky.js';
import { Immediate } from './immediate/immediate.js';
import { FogParams } from './fog-params.js';
import { legacySkyAccessors, skyReplacement } from './scene-legacy-hints.js';

/**
 * @import { Entity } from '../framework/entity.js'
 * @import { ImageSky } from './sky/image-sky.js'
 * @import { SkySettings } from './skybox/sky-settings.js'
 * @import { GraphicsDevice } from '../platform/graphics/graphics-device.js'
 * @import { LayerComposition } from './composition/layer-composition.js'
 * @import { Layer } from './layer.js'
 * @import { Quat } from '../core/math/quat.js'
 * @import { Renderer } from './renderer/renderer.js'
 * @import { Sky } from './sky/sky.js'
 * @import { Texture } from '../platform/graphics/texture.js'
 * @import { GSplatParams } from './gsplat-unified/gsplat-params.js'
 */

/**
 * A scene is a graphical representation of an environment. It manages the scene hierarchy, all
 * graphical objects, lights, and scene-wide properties.
 *
 * Each application has one at {@link AppBase#scene}. The scene owns the rendering setup that is
 * not tied to a single entity: the {@link layers} composition that decides render order; the
 * lighting environment through {@link environment} and {@link ambientLight}; the sky drawn behind
 * the scene, {@link background}; the {@link lighting} parameter object; {@link exposure}, or
 * {@link physicalUnits} in its place, for overall brightness; the lightmapping settings; and the fog described below.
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
 * app.scene.environment.sky = new ImageSky({ envLighting: envLightingAsset.resource });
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
     * Fired when the {@link background} starts drawing a texture, before it is rendered: when its
     * sky is first drawn, or drawn again after its projection changes, and when the texture its sky
     * displays changes. The handler is passed the {@link Texture}: for an {@link ImageSky} its sharp
     * cubemap or, when the background is blurred or there is no cubemap, its environment lighting.
     * The sky is only drawn, and the event fired, with {@link featureBackground}.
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
     * If enabled, the ambient lighting will be baked into lightmaps. This will be the
     * light of the {@link environment} if it has a sky, otherwise {@link ambientLight}. Defaults to
     * false.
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
     * The root entity of the scene, which is usually the only child to the {@link AppBase}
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
     * @type {Environment}
     * @private
     */
    _environment = new Environment();

    /**
     * @type {Background}
     * @private
     */
    _background = new Background();

    /**
     * The sky made of the skybox of the scene settings, or of the skybox properties of
     * {@link featureLegacySky}, which create it.
     *
     * @type {ImageSky|null}
     * @ignore
     */
    _skyboxSky = null;

    /**
     * The settings of the drawn sky by the API of engine V2, created by {@link featureLegacySky}.
     *
     * @type {SkySettings|null}
     * @ignore
     */
    _sky = null;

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
     * The rotation from the frame of a light, which shines down its negative z-axis, to the light's
     * entity. Null when lights shine down the negative z-axis of their entity, along its
     * {@link GraphNode#forward}. {@link featureLegacyLightDirection} sets it, to keep the negative
     * y-axis direction of engine V2.
     *
     * @type {Quat|null}
     * @ignore
     */
    _lightFrame = null;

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

        // ambient light lightmapping properties
        this._ambientBakeNumSamples = 1;
        this._ambientBakeSpherePart = 0.4;

        this._lightmapFilterRange = 10;
        this._lightmapFilterSmoothness = 0.2;

        // clustered lighting, enabled by featureClusteredLights when it is installed
        this._clusteredLightingEnabled = false;

        // set by featureLocalShadows, which brings the shader chunks of the shadows of omni and
        // spot lights. Without it, lit shaders evaluate no clustered shadows
        this._localShadowsEnabled = false;
        this._lightingParams = new LightingParams(this.device.supportsAreaLights, this.device.maxTextureSize, () => {
            this.updateShaders = true;
        });

        /**
         * When true (default), loaded gsplat assets include the extra data needed for
         * {@link GSPLAT_RENDERER_RASTER_CPU_SORT}. Set to false **before** you start loading a gsplat
         * asset (e.g. before {@link AppBase#assets}.load) to use less memory if you only need
         * rendering with GPU sorting. Each load uses the value in effect when that load begins.
         *
         * @type {boolean}
         * @ignore
         */
        this.gsplatCentersEnabled = true;

        // gsplat params are initialized by GSplatComponentSystem, which featureGsplat installs
        /**
         * @type {GSplatParams|null}
         * @ignore
         */
        this._gsplatParams = null;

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

    // #if _DEBUG
    /**
     * @type {boolean}
     * @ignore
     */
    set clusteredLightingEnabled(value) {
        Debug.removed('Scene#clusteredLightingEnabled can no longer be set. Clustered lighting is enabled by featureClusteredLights, listed in AppOptions#features, and without it omni and spot lights are not clustered.');
    }
    // #endif

    /**
     * Gets whether clustered lighting is enabled: true when featureClusteredLights is installed.
     * Without it, omni and spot lights use non-clustered lighting on WebGL, and are not rendered
     * on WebGPU.
     *
     * @type {boolean}
     * @ignore
     */
    get clusteredLightingEnabled() {
        return this._clusteredLightingEnabled;
    }

    /**
     * Gets the {@link Environment} that lights the scene.
     *
     * @type {Environment}
     */
    get environment() {
        return this._environment;
    }

    /**
     * Gets the {@link Background}, the sky drawn behind the scene.
     *
     * @type {Background}
     */
    get background() {
        return this._background;
    }

    /**
     * The sky to draw, or null when there is none, or it has nothing to draw.
     *
     * @type {Sky|null}
     * @ignore
     */
    get _drawnSky() {
        const { sky } = this._background;
        return sky?.drawn ? sky : null;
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
        Debug.assert(this._gsplatParams, 'Scene#gsplat requires featureGsplat, listed in AppOptions#features.');
        return /** @type {GSplatParams} */ (this._gsplatParams);
    }

    /**
     * Gets the GSplat parameters, or null when featureGsplat is not installed.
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

    destroy() {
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

        // the settings of the skybox are those of both the lighting and the drawn sky
        const { _environment, _background } = this;
        for (const slot of [_environment, _background]) {
            slot.intensity = render.skyboxIntensity ?? 1;
            slot.luminance = render.skyboxLuminance ?? 20000;
            if (render.skyboxRotation) {
                slot.rotation.setFromEulerAngles(render.skyboxRotation[0], render.skyboxRotation[1], render.skyboxRotation[2]);
            }
        }
        _background.blur = (render.skyboxMip ?? 0) / ENVATLAS_LEVELS;
        _background.applySettings(render);

        // the API of engine V2 places the drawn sky by a node instead
        this._sky?.applySettings(render);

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

        this.updateShaders = true;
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

    get models() {
        this._models ??= [];
        return this._models;
    }

    // ---- deprecated block end ----
}

// #if _DEBUG
// The sky API of engine V2 is only defined by featureLegacySky, on the scene of its application.
// Without it, debug builds define these stubs, which point at the current API and at the feature.
(() => {
    const report = (name) => {
        Debug.errorOnce(`Scene#${name} is deprecated and ignored. ${skyReplacement(name)} Or add featureLegacySky to AppOptions#features to keep using the sky API of engine V2.`);
    };

    legacySkyAccessors.forEach((name) => {
        Object.defineProperty(Scene.prototype, name, {
            get: () => {
                report(name);
                return undefined;
            },
            set: () => {
                report(name);
            },
            configurable: true
        });
    });

    Scene.prototype.setSkybox = () => report('setSkybox');
})();
// #endif

export { Scene };
