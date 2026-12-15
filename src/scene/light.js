import { Debug } from '../core/debug.js';
import { math } from '../core/math/math.js';
import { Color } from '../core/math/color.js';
import { Mat4 } from '../core/math/mat4.js';
import { Quat } from '../core/math/quat.js';
import { Vec2 } from '../core/math/vec2.js';
import { Vec3 } from '../core/math/vec3.js';
import { Vec4 } from '../core/math/vec4.js';
import {
    BLUR_GAUSSIAN,
    LIGHTTYPE_DIRECTIONAL, LIGHTTYPE_OMNI, LIGHTTYPE_SPOT,
    MASK_BAKE, MASK_AFFECT_DYNAMIC,
    SHADOW_PCF1_32F, SHADOW_PCF3_32F, SHADOW_VSM_16F, SHADOW_VSM_32F, SHADOW_PCSS_32F,
    SHADOWUPDATE_NONE, SHADOWUPDATE_REALTIME, SHADOWUPDATE_THISFRAME,
    LIGHTSHAPE_PUNCTUAL, LIGHTFALLOFF_LINEAR,
    shadowTypeInfo,
    SHADOW_PCF1_16F, SHADOW_PCF3_16F, SHADOW_PCF_VOGEL_32F, SHADOW_PCF_VOGEL_16F,
    MASK_AFFECT_LIGHTMAPPED,
    LIGHT_COLOR_DIVIDER
} from './constants.js';
import { LightCamera } from './renderer/light-camera.js';
import { FEATURE_AREA_LIGHTS, FEATURE_DIRECTIONAL_PCSS, FEATURE_DIRECTIONAL_SHADOWS, FEATURE_DIRECTIONAL_VSM, FEATURE_LOCAL_SHADOWS, FEATURE_VSM, hasFeature } from './features/constants.js';
import { DepthState } from '../platform/graphics/depth-state.js';
import { FloatPacking } from '../core/math/float-packing.js';

/**
 * @import { BoundingBox } from '../core/shape/bounding-box.js'
 * @import { Culler } from './renderer/culler.js'
 * @import { GraphicsDevice } from '../platform/graphics/graphics-device.js'
 * @import { EventHandle } from '../core/event-handle.js';
 */

/**
 * @import { Layer } from './layer.js'
 */

const tmpVec = new Vec3();
const tmpQuat = new Quat();
const tmpNodeRotation = new Quat();
const tmpMat4 = new Mat4();
const tmpBiases = {
    bias: 0,
    normalBias: 0,
    vsmBias: 0
};

// The slope-scaled depth bias at a shadowDepthBias of 1, in multiples of the depth change over a
// shadow map texel, per texel of the radius of the filter kernel.
const DEPTH_BIAS_SLOPE_SCALE = 4;

// The constant part of the depth bias, in the units of the depth buffer, for shadows using the
// hardware depth bias. A whole number, as WebGPU only supports integer values.
const DEPTH_BIAS_CONSTANT = 1;

// The constant part of the depth bias, in normalized depth, for shadows writing their own depth,
// which the hardware depth bias does not apply to. One step of a 16-bit depth buffer.
const DEPTH_BIAS_CONSTANT_SHADER = 1 / 65535;

// The fixed depth offset of the receivers of spot VSM shadows, in normalized depth.
const VSM_SPOT_DEPTH_OFFSET = -0.0002;

// The highest number of samples of the PCF Vogel filter, the bound of the loop in its shader.
const PCF_VOGEL_MAX_SAMPLES = 64;
const tmpColor = new Color();

const chanId = { r: 0, g: 1, b: 2, a: 3 };

const lightTypes = {
    'directional': LIGHTTYPE_DIRECTIONAL,
    'omni': LIGHTTYPE_OMNI,
    'point': LIGHTTYPE_OMNI,
    'spot': LIGHTTYPE_SPOT
};

// viewport in shadows map for cascades for directional light
const directionalCascades = [
    [new Vec4(0, 0, 1, 1)],
    [new Vec4(0, 0, 0.5, 0.5), new Vec4(0, 0.5, 0.5, 0.5)],
    [new Vec4(0, 0, 0.5, 0.5), new Vec4(0, 0.5, 0.5, 0.5), new Vec4(0.5, 0, 0.5, 0.5)],
    [new Vec4(0, 0, 0.5, 0.5), new Vec4(0, 0.5, 0.5, 0.5), new Vec4(0.5, 0, 0.5, 0.5), new Vec4(0.5, 0.5, 0.5, 0.5)]
];

const channelMap = {
    'rrr': 0b0001,
    'ggg': 0b0010,
    'bbb': 0b0100,
    'aaa': 0b1000,
    'rgb': 0b0111
};

let id = 0;

/**
 * Class storing shadow rendering related private information.
 *
 * @ignore
 */
class LightRenderData {
    constructor(camera, face, light) {

        // light this data belongs to
        this.light = light;

        // camera this applies to. Only used by directional light, as directional shadow map
        // is culled and rendered for each camera. Local lights' shadow is culled and rendered one time
        // and shared between cameras (even though it's not strictly correct and we can get shadows
        // from a mesh that is not visible by the camera)
        this.camera = camera;

        // camera used to cull / render the shadow map
        this.shadowCamera = LightCamera.createShadowCamera(light.device, light._shadowType, light._type, face);

        // shadow view-projection matrix
        this.shadowMatrix = new Mat4();

        // viewport for the shadow rendering to the texture (x, y, width, height)
        this.shadowViewport = new Vec4(0, 0, 1, 1);

        // scissor rectangle for the shadow rendering to the texture (x, y, width, height)
        this.shadowScissor = new Vec4(0, 0, 1, 1);

        // depth range compensation for PCSS with directional lights
        this.projectionCompensation = 0;

        // face index, value is based on light type:
        // - spot: always 0
        // - omni: cubemap face, 0..5
        // - directional: 0 for simple shadows, cascade index for cascaded shadow map
        this.face = face;

        // Face 0 stores the cull request: per camera for directional lights, or with a null camera
        // for local lights. Retained until the next frame so mesh and splat culling share requests.
        this.shadowCullRequested = false;

        // On directional face 0, the cascades requested by this camera's scheduled shadow passes.
        this.shadowCascadeMask = 0;

        // On directional face 0, the cascade split distances the cull fitted to this camera. All
        // cameras are culled before any of them renders, so the camera's shadow pass copies them to
        // the light when it renders the shared shadow map, as it does with the cascade matrices.
        /** @type {Float32Array|null} */
        this.shadowCascadeDistances = null;

        // Retain PCSS caster bounds so cached cascades remain part of the depth-fitting union.
        /** @type {BoundingBox|null} */
        this.shadowCasterAabb = null;
        this.shadowCasterAabbValid = false;

        // visible shadow casters
        this.visibleCasters = [];
    }

    // returns shadow buffer currently attached to the shadow camera
    get shadowBuffer() {
        const rt = this.shadowCamera.renderTarget;
        if (rt) {
            return this.light._isPcf ? rt.depthBuffer : rt.colorBuffer;
        }

        return null;
    }
}

/**
 * A light.
 *
 * @ignore
 */
class Light {
    /**
     * The Layers the light is on.
     *
     * @type {Set<Layer>}
     */
    layers = new Set();

    /**
     * True if the clustered lighting is enabled.
     *
     * @type {boolean}
     */
    clusteredLighting;

    /**
     * The depth state used when rendering the shadow map. Its depth bias is set up from
     * {@link Light#shadowDepthBias} each time the shadow map renders.
     *
     * @type {DepthState}
     */
    shadowDepthState = DepthState.DEFAULT.clone();

    /**
     * A multiplier of the light's contribution to the volumetric fog. Only used by omni and spot
     * lights, when the volumetric fog renders local lights.
     *
     * @type {number}
     */
    volumetricScattering = 1;

    /**
     * The flags used for clustered lighting. Stored as a bitfield, updated as properties change to
     * avoid those being updated each frame.
     *
     * @ignore
     */
    clusteredFlags = 0;

    /**
     * Storage data for light properties encoded as a Uint32Array.
     *
     * @type {Uint32Array}
     * @ignore
     */
    clusteredData = new Uint32Array(3);

    /**
     * Alias for clusteredData using 16bit unsigned integers.
     *
     * @type {Uint16Array}
     * @ignore
     */
    clusteredData16 = new Uint16Array(this.clusteredData.buffer);

    /**
     * Event handle for device restored event.
     *
     * @type {EventHandle|null}
     * @private
     */
    _evtDeviceRestored = null;

    /**
     * The rotation from the frame of the light to its node, or null when they are the same. The
     * light shines down the negative z-axis of its frame, and the shadow and cookie cameras and
     * the shape of an area light are oriented by the frame. See {@link Scene#_lightFrame}.
     *
     * @type {Quat|null}
     * @ignore
     */
    _frame;

    /**
     * @param {GraphicsDevice} graphicsDevice - The graphics device.
     * @param {boolean} clusteredLighting - True if the clustered lighting is enabled.
     * @param {Quat|null} [frame] - The rotation from the frame of the light to its node, from
     * {@link Scene#_lightFrame}. Defaults to null, so the light shines down the negative z-axis of
     * its node.
     */
    constructor(graphicsDevice, clusteredLighting, frame = null) {
        this.device = graphicsDevice;
        this.clusteredLighting = clusteredLighting;
        this._frame = frame;
        this.id = id++;

        this._evtDeviceRestored = graphicsDevice.on('devicerestored', this.onDeviceRestored, this);

        // Light properties (defaults)
        this._type = LIGHTTYPE_DIRECTIONAL;
        this._color = new Color(0.8, 0.8, 0.8);     // color in sRGB space
        this._intensity = 1;
        this._affectSpecularity = true;
        this._luminance = 0;
        this._castShadows = false;
        this._enabled = false;
        this._mask = MASK_AFFECT_DYNAMIC;
        this.isStatic = false;
        this.key = 0;
        this.bakeDir = true;
        this.bakeNumSamples = 1;
        this.bakeArea = 0;

        // Omni and spot properties
        this.attenuationStart = 10;
        this.attenuationEnd = 10;
        this._falloffMode = LIGHTFALLOFF_LINEAR;
        this._shadowType = SHADOW_PCF3_32F;
        this._vsmBlurSize = 11;
        this.vsmBlurMode = BLUR_GAUSSIAN;
        this.vsmBias = 0.01 * 0.25;
        this._cookie = null; // light cookie texture (2D for spot, cubemap for omni)
        this.cookieIntensity = 1;
        this._cookieFalloff = true;
        this._cookieChannel = 'rgb';
        this._cookieTransform = null; // 2d rotation/scale matrix (spot only)
        this._cookieTransformUniform = new Float32Array(4);
        this._cookieOffset = null; // 2d position offset (spot only)
        this._cookieOffsetUniform = new Float32Array(2);
        this._cookieTransformSet = false;
        this._cookieOffsetSet = false;

        // Spot properties
        this._innerConeAngle = 40;
        this._outerConeAngle = 45;

        // Directional properties
        this.cascades = null;               // an array of Vec4 viewports per cascade
        this._shadowMatrixPalette = null;   // a float array, 16 floats per cascade
        this._shadowCascadeDistances = null;
        this.numCascades = 1;
        this._cascadeBlend = 0;
        this.cascadeDistribution = 0.5;

        /**
         * The world space bounds the directional shadow covers, or null for cascades fitted to
         * each camera.
         *
         * @type {BoundingBox|null}
         */
        this._shadowBounds = null;

        // Light source shape properties
        this._shape = LIGHTSHAPE_PUNCTUAL;

        // light color and intensity in the linear space
        this._colorLinear = new Float32Array(3);
        this._updateLinearColor();

        this._position = new Vec3(0, 0, 0);
        this._direction = new Vec3(0, 0, 0);
        this._innerConeAngleCos = Math.cos(this._innerConeAngle * math.DEG_TO_RAD);
        this._updateOuterAngle(this._outerConeAngle);

        this._usePhysicalUnits = undefined;

        // Shadow mapping resources
        this._shadowMap = null;

        // Keep a recreated directional map's refresh pending even when the application replaces
        // shadowUpdateOverrides each frame. Cleared only after all cascades have rendered.
        this._shadowCascadesInvalidated = false;
        this._shadowRenderParams = [];
        this._shadowCameraParams = [];

        // Per-cascade camera parameters for directional PCSS, packed into four vec4s.
        // Lazily allocated by the renderer only for directional lights that use PCSS.
        this._shadowCascadeParams = null;

        // Shadow mapping properties
        this.shadowDistance = 40;
        this._shadowResolution = 1024;
        this._shadowDepthBias = 0.5;
        this._shadowIntensity = 1.0;
        this._shadowNormalBias = 1.0;
        this.shadowUpdateMode = SHADOWUPDATE_REALTIME;
        this.shadowUpdateOverrides = null;
        this._isVsm = false;
        this._isPcf = true;
        this._isPcss = false;
        this._isPcfVogel = false;

        this._softShadowParams = new Float32Array(4);
        this.shadowSamples = 16;

        // the sample count and the radius in texels of the PCF Vogel filter, as the shader takes them
        this._shadowFilterParams = new Float32Array(2);
        this._shadowFilterRadius = 3;
        this.shadowBlockerSamples = 16;
        this.penumbraSize = 1.0;
        this.penumbraFalloff = 1.0;

        // cookie matrix (used in case the shadow mapping is disabled and so the shadow matrix cannot be used)
        this._cookieMatrix = null;

        // viewport of the cookie texture / shadow in the atlas
        this._atlasViewport = null;
        this.atlasViewportAllocated = false;    // if true, atlas slot is allocated for the current frame
        this.atlasVersion = 0;      // version of the atlas for the allocated slot, allows invalidation when atlas recreates slots
        this.atlasSlotIndex = 0;    // allocated slot index, used for more persistent slot allocation
        this.atlasSlotUpdated = false;  // true if the atlas slot was reassigned this frame (and content needs to be updated)
        this.cookieRenderVersion = -1;  // cookie texture's uploadVersion last rendered into the atlas, used to re-render dynamic (e.g. video) cookies

        this._node = null;

        // private rendering data
        this._renderData = [];

        // true if the light is visible by any camera within a frame
        this.visibleThisFrame = false;

        // maximum size of the light bounding sphere on the screen by any camera within a frame
        // (used to estimate shadow resolution), range [0..1]
        this.maxScreenSize = 0;
    }

    destroy() {
        this._evtDeviceRestored?.off();
        this._evtDeviceRestored = null;

        this._destroyShadowMap();

        this.releaseRenderData();
        this._renderData = null;
    }

    onDeviceRestored() {
        // when context is restored, re-render shadow map
        if (this.shadowUpdateMode === SHADOWUPDATE_NONE) {
            this.shadowUpdateMode = SHADOWUPDATE_THISFRAME;
        }
    }

    releaseRenderData() {

        if (this._renderData) {
            this._renderData.length = 0;
        }
    }

    addLayer(layer) {
        this.layers.add(layer);
    }

    removeLayer(layer) {
        this.layers.delete(layer);
    }

    set shadowSamples(value) {
        this._softShadowParams[0] = value;
    }

    get shadowSamples() {
        return this._softShadowParams[0];
    }

    set shadowBlockerSamples(value) {
        this._softShadowParams[1] = value;
    }

    get shadowBlockerSamples() {
        return this._softShadowParams[1];
    }

    /**
     * Sets the radius of the disk the {@link SHADOW_PCF_VOGEL_32F} and {@link SHADOW_PCF_VOGEL_16F}
     * filters sample, in shadow map texels. Defaults to 3.
     *
     * @type {number}
     */
    set shadowFilterRadius(value) {
        value = Math.max(0, value);
        if (this._shadowFilterRadius === value) {
            return;
        }
        this._shadowFilterRadius = value;

        // the radius sets the fit of the cascades, the border of the shadow bounds and the depth
        // bias of the shadow map, so a cached shadow renders once for the new radius, including a
        // cascade cached by shadowUpdateOverrides
        if (this._type === LIGHTTYPE_DIRECTIONAL && this._isPcfVogel) {
            this._shadowCascadesInvalidated = true;
            if (this.shadowUpdateMode === SHADOWUPDATE_NONE) {
                this.shadowUpdateMode = SHADOWUPDATE_THISFRAME;
            }
        }
    }

    /**
     * Gets the radius of the disk the PCF Vogel filters sample, in shadow map texels.
     *
     * @type {number}
     */
    get shadowFilterRadius() {
        return this._shadowFilterRadius;
    }

    /**
     * Returns the sample count (x) and the radius in shadow map texels (y) of the PCF Vogel filter,
     * as the shader takes them.
     *
     * @returns {Float32Array} The filter parameters, owned by the light.
     * @ignore
     */
    getShadowFilterParams() {
        const params = this._shadowFilterParams;
        params[0] = math.clamp(Math.round(this.shadowSamples), 1, PCF_VOGEL_MAX_SAMPLES);
        params[1] = this._shadowFilterRadius;
        return params;
    }

    /**
     * Sets the slope-scaled depth bias of the shadow map, in the range 0 to 1. The depth bias
     * grows with the slope of the surface relative to the light, and with the size of the filter
     * of the shadow type.
     *
     * @type {number}
     */
    set shadowDepthBias(value) {
        this._shadowDepthBias = value;
    }

    /**
     * Gets the slope-scaled depth bias of the shadow map.
     *
     * @type {number}
     */
    get shadowDepthBias() {
        return this._shadowDepthBias;
    }

    /**
     * Sets the normal bias of the shadow map, in shadow map texels. The shadow map is sampled at
     * a position moved off the surface along its normal by this many texels, scaled by the size
     * of the filter of the shadow type.
     *
     * @type {number}
     */
    set shadowNormalBias(value) {
        this._shadowNormalBias = value;
    }

    /**
     * Gets the normal bias of the shadow map, in shadow map texels.
     *
     * @type {number}
     */
    get shadowNormalBias() {
        return this._shadowNormalBias;
    }

    set numCascades(value) {
        if (!this.cascades || this.numCascades !== value) {
            this.cascades = directionalCascades[value - 1];
            this._shadowMatrixPalette = new Float32Array(4 * 16);   // always 4
            this._shadowCascadeDistances = new Float32Array(4);     // always 4
            this._destroyShadowMap();
            this.updateKey();
        }
    }

    get numCascades() {
        return this.cascades.length;
    }

    set cascadeBlend(value) {
        if (this._cascadeBlend !== value) {
            this._cascadeBlend = value;
            this.updateKey();
        }
    }

    get cascadeBlend() {
        return this._cascadeBlend;
    }

    /**
     * Sets the world space bounds enclosing the shadow casters of a directional light. When set,
     * the light renders a single shadow map fitted to the bounds, used by all cameras, instead of
     * cascades fitted to each camera. The bounds are copied. Null to render the cascades.
     *
     * @type {BoundingBox|null}
     */
    set shadowBounds(value) {
        if (value) {
            if (!this._shadowBounds) {
                this._shadowBounds = value.clone();
                this._destroyShadowMap();
                this.updateKey();

            // the bounds returned by the getter could have been modified before they are set again,
            // so setting them is a change too
            } else if (value === this._shadowBounds || !this._shadowBounds.equals(value)) {
                this._shadowBounds.copy(value);

                // a cached shadow renders once for the new bounds, including a cascade cached by
                // shadowUpdateOverrides
                this._shadowCascadesInvalidated = true;
                if (this.shadowUpdateMode === SHADOWUPDATE_NONE) {
                    this.shadowUpdateMode = SHADOWUPDATE_THISFRAME;
                }
            }
        } else if (this._shadowBounds) {
            this._shadowBounds = null;
            this._destroyShadowMap();
            this.updateKey();
        }
    }

    /**
     * Gets the world space bounds enclosing the shadow casters of a directional light.
     *
     * @type {BoundingBox|null}
     */
    get shadowBounds() {
        return this._shadowBounds;
    }

    /**
     * The number of cascades the shadow of a directional light renders: one with shadow bounds,
     * which render a single shadow map, else {@link Light#numCascades}.
     *
     * @type {number}
     */
    get shadowCascadeCount() {
        return this._shadowBounds ? 1 : this.numCascades;
    }

    /**
     * True if the shadow of a directional light blends between its cascades and fades out at the
     * shadow distance. A shadow with shadow bounds does neither, as it covers the bounds at any
     * distance.
     *
     * @type {boolean}
     */
    get usesCascadeBlend() {
        return this._cascadeBlend > 0 && !this._shadowBounds;
    }

    set shadowMap(shadowMap) {
        if (this._shadowMap !== shadowMap) {
            this._destroyShadowMap();
            this._shadowMap = shadowMap;
        }
    }

    get shadowMap() {
        return this._shadowMap;
    }

    set mask(value) {

        // a mesh instance only holds these values of a mask, so only they can match, see
        // MeshInstance#mask
        const all = MASK_AFFECT_DYNAMIC | MASK_AFFECT_LIGHTMAPPED | MASK_BAKE;
        Debug.assert((value & ~all) === 0, `Light#mask ${value} has bits other than MASK_AFFECT_DYNAMIC, MASK_AFFECT_LIGHTMAPPED and MASK_BAKE`);
        value &= all;

        if (this._mask !== value) {
            this._mask = value;
            this.updateKey();
            this.updateClusteredFlags();
        }
    }

    get mask() {
        return this._mask;
    }

    // returns number of render targets to render the shadow map
    get numShadowFaces() {
        const type = this._type;
        if (type === LIGHTTYPE_DIRECTIONAL) {
            return this.shadowCascadeCount;
        } else if (type === LIGHTTYPE_OMNI) {
            return 6;
        }

        return 1;
    }

    set type(value) {
        if (this._type === value) {
            return;
        }

        Debug.call(() => {
            if (this._castShadows) assertShadowsFeature(this.device, value);
        });

        this._type = value;
        this._destroyShadowMap();
        this.updateKey();
        this.updateClusteredFlags();

        const stype = this._shadowType;
        this._shadowType = null;
        this.shadowUpdateOverrides = null;
        this.shadowType = stype; // refresh shadow type; switching from direct/spot to omni and back may change it
    }

    get type() {
        return this._type;
    }

    set shape(value) {
        if (this._shape === value) {
            return;
        }

        Debug.assert(value === LIGHTSHAPE_PUNCTUAL || hasFeature(this.device, FEATURE_AREA_LIGHTS), 'A light of an area shape needs featureAreaLights, listed in AppOptions#features.');

        this._shape = value;
        this._destroyShadowMap();
        this.updateKey();
        this.updateClusteredFlags();

        const stype = this._shadowType;
        this._shadowType = null;
        this.shadowType = stype; // refresh shadow type; switching shape and back may change it
    }

    get shape() {
        return this._shape;
    }

    set usePhysicalUnits(value) {
        if (this._usePhysicalUnits !== value) {
            this._usePhysicalUnits = value;
            this._updateLinearColor();
        }
    }

    get usePhysicalUnits() {
        return this._usePhysicalUnits;
    }

    set shadowType(value) {
        if (this._shadowType === value) {
            return;
        }

        // unsupported shadow type
        let shadowInfo = shadowTypeInfo.get(value);
        if (!shadowInfo) {
            value = SHADOW_PCF3_32F;
        }

        const device = this.device;

        // PCSS requires filterable F32 render targets
        if (value === SHADOW_PCSS_32F && (!device.textureFloatRenderable || !device.textureFloatFilterable)) {
            value = SHADOW_PCF3_32F;
        }

        // PCF Vogel is supported by directional lights only
        if (this._type !== LIGHTTYPE_DIRECTIONAL) {
            if (value === SHADOW_PCF_VOGEL_32F) {
                value = SHADOW_PCF3_32F;
            } else if (value === SHADOW_PCF_VOGEL_16F) {
                value = SHADOW_PCF3_16F;
            }
        }

        // omni light supports PCF1, PCF3 and PCSS only
        if (this._type === LIGHTTYPE_OMNI && value !== SHADOW_PCF1_32F && value !== SHADOW_PCF3_32F &&
            value !== SHADOW_PCF1_16F && value !== SHADOW_PCF3_16F && value !== SHADOW_PCSS_32F) {
            value = SHADOW_PCF3_32F;
        }

        // fallback from vsm32 to vsm16
        if (value === SHADOW_VSM_32F && (!device.textureFloatRenderable || !device.textureFloatFilterable)) {
            value = SHADOW_VSM_16F;
        }

        // fallback from vsm16 to pcf3
        if (value === SHADOW_VSM_16F && !device.textureHalfFloatRenderable) {
            value = SHADOW_PCF3_32F;
        }

        shadowInfo = shadowTypeInfo.get(value);
        this._isVsm = shadowInfo?.vsm ?? false;
        this._isPcf = shadowInfo?.pcf ?? false;
        this._isPcss = shadowInfo?.pcss ?? false;
        this._isPcfVogel = shadowInfo?.kind === 'PCF_VOGEL';

        Debug.assert(!this._isPcss || this._type !== LIGHTTYPE_DIRECTIONAL || hasFeature(device, FEATURE_DIRECTIONAL_PCSS), 'PCSS shadows of a directional light need featureDirectionalPcss, listed in AppOptions#features.');
        Debug.assert(!this._isVsm || this._type !== LIGHTTYPE_DIRECTIONAL || hasFeature(device, FEATURE_DIRECTIONAL_VSM), 'VSM shadows of a directional light need featureDirectionalVsm, listed in AppOptions#features.');
        // clustered lighting ignores the shadow type of spot lights, so only non-clustered ones use VSM
        Debug.assert(!this._isVsm || this._type === LIGHTTYPE_DIRECTIONAL || this.clusteredLighting || hasFeature(device, FEATURE_VSM), 'VSM shadows of a non-clustered spot light need featureLocalShadows, listed in AppOptions#features.');

        this._shadowType = value;

        this._destroyShadowMap();
        this.updateKey();
    }

    get shadowType() {
        return this._shadowType;
    }

    set enabled(value) {
        if (this._enabled !== value) {
            this._enabled = value;
            this.layersDirty();
        }
    }

    get enabled() {
        return this._enabled;
    }

    set castShadows(value) {
        Debug.call(() => {
            if (value) assertShadowsFeature(this.device, this._type);
        });
        if (this._castShadows !== value) {
            this._castShadows = value;
            this._destroyShadowMap();
            this.layersDirty();
            this.updateKey();
        }
    }

    get castShadows() {
        return this._castShadows && this._mask !== MASK_BAKE && this._mask !== 0;
    }

    set shadowIntensity(value) {
        if (this._shadowIntensity !== value) {
            this._shadowIntensity = value;
            this.updateKey();
        }
    }

    get shadowIntensity() {
        return this._shadowIntensity;
    }

    get bakeShadows() {
        return this._castShadows && this._mask === MASK_BAKE;
    }

    set shadowResolution(value) {
        if (this._shadowResolution !== value) {
            if (this._type === LIGHTTYPE_OMNI) {
                value = Math.min(value, this.device.maxCubeMapSize);
            } else {
                value = Math.min(value, this.device.maxTextureSize);
            }
            this._shadowResolution = value;
            this._destroyShadowMap();
        }
    }

    get shadowResolution() {
        return this._shadowResolution;
    }

    set vsmBlurSize(value) {
        if (this._vsmBlurSize === value) {
            return;
        }

        if (value % 2 === 0) value++; // don't allow even size
        this._vsmBlurSize = value;
    }

    get vsmBlurSize() {
        return this._vsmBlurSize;
    }

    set falloffMode(value) {
        if (this._falloffMode === value) {
            return;
        }

        this._falloffMode = value;
        this.updateKey();
        this.updateClusteredFlags();
    }

    get falloffMode() {
        return this._falloffMode;
    }

    set innerConeAngle(value) {
        if (this._innerConeAngle === value) {
            return;
        }

        this._innerConeAngle = value;
        this._innerConeAngleCos = Math.cos(value * math.DEG_TO_RAD);
        this.updateClusterData(false, true);

        if (this._usePhysicalUnits) {
            this._updateLinearColor();
        }
    }

    get innerConeAngle() {
        return this._innerConeAngle;
    }

    set outerConeAngle(value) {
        if (this._outerConeAngle === value) {
            return;
        }

        this._outerConeAngle = value;
        this._updateOuterAngle(value);

        if (this._usePhysicalUnits) {
            this._updateLinearColor();
        }
    }

    get outerConeAngle() {
        return this._outerConeAngle;
    }

    set penumbraSize(value) {
        this._penumbraSize = value;
        this._softShadowParams[2] = value;
    }

    get penumbraSize() {
        return this._penumbraSize;
    }

    set penumbraFalloff(value) {
        this._softShadowParams[3] = value;
    }

    get penumbraFalloff() {
        return this._softShadowParams[3];
    }

    _updateOuterAngle(angle) {
        const radAngle = angle * math.DEG_TO_RAD;
        this._outerConeAngleCos = Math.cos(radAngle);
        this._outerConeAngleSin = Math.sin(radAngle);
        this.updateClusterData(false, true);
    }

    set intensity(value) {
        if (this._intensity !== value) {
            this._intensity = value;
            this._updateLinearColor();
        }
    }

    get intensity() {
        return this._intensity;
    }

    set affectSpecularity(value) {
        if (this._type === LIGHTTYPE_DIRECTIONAL) {
            this._affectSpecularity = value;
            this.updateKey();
        }
    }

    get affectSpecularity() {
        return this._affectSpecularity;
    }

    set luminance(value) {
        if (this._luminance !== value) {
            this._luminance = value;
            this._updateLinearColor();
        }
    }

    get luminance() {
        return this._luminance;
    }

    get cookieMatrix() {
        if (!this._cookieMatrix) {
            this._cookieMatrix = new Mat4();
        }
        return this._cookieMatrix;
    }

    get atlasViewport() {
        if (!this._atlasViewport) {
            this._atlasViewport = new Vec4(0, 0, 1, 1);
        }
        return this._atlasViewport;
    }

    set cookie(value) {
        if (this._cookie === value) {
            return;
        }

        this._cookie = value;
        this.updateKey();
    }

    get cookie() {
        return this._cookie;
    }

    set cookieFalloff(value) {
        if (this._cookieFalloff === value) {
            return;
        }

        this._cookieFalloff = value;
        this.updateKey();
    }

    get cookieFalloff() {
        return this._cookieFalloff;
    }

    set cookieChannel(value) {
        if (this._cookieChannel === value) {
            return;
        }

        if (value.length < 3) {
            const chr = value.charAt(value.length - 1);
            const addLen = 3 - value.length;
            for (let i = 0; i < addLen; i++) {
                value += chr;
            }
        }
        this._cookieChannel = value;
        this.updateKey();
        this.updateClusteredFlags();
    }

    get cookieChannel() {
        return this._cookieChannel;
    }

    set cookieTransform(value) {
        if (this._cookieTransform === value) {
            return;
        }

        this._cookieTransform = value;
        this._cookieTransformSet = !!value;
        if (value && !this._cookieOffset) {
            this.cookieOffset = new Vec2(); // using transform forces using offset code
            this._cookieOffsetSet = false;
        }
        this.updateKey();
    }

    get cookieTransform() {
        return this._cookieTransform;
    }

    set cookieOffset(value) {
        if (this._cookieOffset === value) {
            return;
        }

        const xformNew = !!(this._cookieTransformSet || value);
        if (xformNew && !value && this._cookieOffset) {
            this._cookieOffset.set(0, 0);
        } else {
            this._cookieOffset = value;
        }
        this._cookieOffsetSet = !!value;
        if (value && !this._cookieTransform) {
            this.cookieTransform = new Vec4(1, 1, 0, 0); // using offset forces using matrix code
            this._cookieTransformSet = false;
        }
        this.updateKey();
    }

    get cookieOffset() {
        return this._cookieOffset;
    }

    // prepares light for the frame rendering
    beginFrame() {
        this.visibleThisFrame = this._type === LIGHTTYPE_DIRECTIONAL && this._enabled;
        this.maxScreenSize = 0;
        this.atlasViewportAllocated = false;
        this.atlasSlotUpdated = false;
    }

    // destroys shadow map related resources, called when shadow properties change and resources
    // need to be recreated
    _destroyShadowMap() {

        this.releaseRenderData();

        if (this._shadowMap) {
            if (this._type === LIGHTTYPE_DIRECTIONAL) {
                this._shadowCascadesInvalidated = true;
            }
            if (!this._shadowMap.cached) {
                this._shadowMap.destroy();
            }
            this._shadowMap = null;
        }

        if (this.shadowUpdateMode === SHADOWUPDATE_NONE) {
            this.shadowUpdateMode = SHADOWUPDATE_THISFRAME;
        }

        if (this.shadowUpdateOverrides) {
            for (let i = 0; i < this.shadowUpdateOverrides.length; i++) {
                if (this.shadowUpdateOverrides[i] === SHADOWUPDATE_NONE) {
                    this.shadowUpdateOverrides[i] = SHADOWUPDATE_THISFRAME;
                }
            }
        }
    }

    // returns LightRenderData with matching camera and face
    getRenderData(camera, face) {

        // returns existing
        for (let i = 0; i < this._renderData.length; i++) {
            const current = this._renderData[i];
            if (current.camera === camera && current.face === face) {
                return current;
            }
        }

        // create new one
        const rd = new LightRenderData(camera, face, this);
        this._renderData.push(rd);
        return rd;
    }

    /**
     * Duplicates a light node but does not 'deep copy' the hierarchy.
     *
     * @returns {Light} A cloned Light.
     */
    clone() {
        const clone = new Light(this.device, this.clusteredLighting, this._frame);

        // Clone Light properties
        clone.type = this._type;
        clone.setColor(this._color);
        clone.intensity = this._intensity;
        clone.affectSpecularity = this._affectSpecularity;
        clone.luminance = this._luminance;
        clone.castShadows = this.castShadows;
        clone._enabled = this._enabled;

        // Omni and spot properties
        clone.attenuationStart = this.attenuationStart;
        clone.attenuationEnd = this.attenuationEnd;
        clone.falloffMode = this._falloffMode;
        clone.shadowType = this._shadowType;
        clone.vsmBlurSize = this._vsmBlurSize;
        clone.vsmBlurMode = this.vsmBlurMode;
        clone.vsmBias = this.vsmBias;
        clone.shadowUpdateMode = this.shadowUpdateMode;
        clone.mask = this.mask;

        if (this.shadowUpdateOverrides) {
            clone.shadowUpdateOverrides = this.shadowUpdateOverrides.slice();
        }

        // Spot properties
        clone.innerConeAngle = this._innerConeAngle;
        clone.outerConeAngle = this._outerConeAngle;

        // Directional properties
        clone.numCascades = this.numCascades;
        clone.cascadeDistribution = this.cascadeDistribution;
        clone.cascadeBlend = this._cascadeBlend;
        clone.shadowBounds = this._shadowBounds;

        // shape properties
        clone.shape = this._shape;

        // Shadow properties
        clone.shadowDepthState.copy(this.shadowDepthState);
        clone.shadowDepthBias = this._shadowDepthBias;
        clone.shadowNormalBias = this._shadowNormalBias;
        clone.shadowResolution = this._shadowResolution;
        clone.shadowDistance = this.shadowDistance;
        clone.shadowIntensity = this.shadowIntensity;

        clone.shadowSamples = this.shadowSamples;
        clone.shadowBlockerSamples = this.shadowBlockerSamples;
        clone.shadowFilterRadius = this._shadowFilterRadius;
        clone.penumbraSize = this.penumbraSize;
        clone.penumbraFalloff = this.penumbraFalloff;

        // volumetric properties
        clone.volumetricScattering = this.volumetricScattering;

        // Cookies properties
        // clone.cookie = this._cookie;
        // clone.cookieIntensity = this.cookieIntensity;
        // clone.cookieFalloff = this._cookieFalloff;
        // clone.cookieChannel = this._cookieChannel;
        // clone.cookieTransform = this._cookieTransform;
        // clone.cookieOffset = this._cookieOffset;

        return clone;
    }

    /**
     * Get conversion factor for luminance -> light specific light unit.
     *
     * @param {number} type - The type of light.
     * @param {number} [outerAngle] - The outer angle of a spot light.
     * @param {number} [innerAngle] - The inner angle of a spot light.
     * @returns {number} The scaling factor to multiply with the luminance value.
     */
    static getLightUnitConversion(type, outerAngle = Math.PI / 4, innerAngle = 0) {
        switch (type) {
            case LIGHTTYPE_SPOT: {
                const falloffEnd = Math.cos(outerAngle);
                const falloffStart = Math.cos(innerAngle);

                // https://github.com/mmp/pbrt-v4/blob/faac34d1a0ebd24928828fe9fa65b65f7efc5937/src/pbrt/lights.cpp#L1463
                return (2 * Math.PI * ((1 - falloffStart) + (falloffStart - falloffEnd) / 2.0));
            }
            case LIGHTTYPE_OMNI:
                // https://google.github.io/filament/Filament.md.html#lighting/directlighting/punctuallights/pointlights
                return (4 * Math.PI);
            case LIGHTTYPE_DIRECTIONAL:
                // https://google.github.io/filament/Filament.md.html#lighting/directlighting/directionallights
                return 1;
        }
    }

    /**
     * Returns the radius of the filter kernel of the shadow of this light with a shadow type, in
     * shadow map texels. The biases scale with it, as a wider filter samples the shadow map farther
     * from the receiver.
     *
     * @param {number} shadowType - The shadow type.
     * @returns {number} The radius of the filter kernel.
     * @ignore
     */
    getShadowKernelRadius(shadowType) {
        switch (shadowTypeInfo.get(shadowType)?.kind) {
            case 'PCF3': return 1.5;
            case 'PCF5': return 2.5;
            case 'PCSS': return 2.5;

            // the disk, plus the half texel of the bilinear comparison of each of its samples
            case 'PCF_VOGEL': return Math.max(1, this._shadowFilterRadius + 0.5);
            default: return 1;  // PCF1 (a single bilinear comparison) and VSM
        }
    }

    /**
     * Returns the slope-scaled depth bias of the shadow map of this light, in multiples of the
     * depth change over a shadow map texel.
     *
     * @param {number} shadowType - The shadow type the shadow map is rendered with.
     * @returns {number} The slope-scaled depth bias.
     * @ignore
     */
    getShadowDepthBiasSlope(shadowType) {
        return this._shadowDepthBias * DEPTH_BIAS_SLOPE_SCALE * this.getShadowKernelRadius(shadowType);
    }

    /**
     * Sets up the depth bias of the given depth state for rendering the shadow map of this light.
     * The hardware depth bias is used only by the shadows sampled by depth comparison of the depth
     * the rasterizer generates. The other shadows write their own depth, which the hardware bias
     * does not apply to, and apply the bias in the shader, see {@link Light#getShadowDepthBiasSlope}.
     *
     * @param {DepthState} depthState - The depth state to set up.
     * @param {number} shadowType - The shadow type the shadow map is rendered with.
     * @ignore
     */
    setupShadowDepthBias(depthState, shadowType) {
        const pcf = shadowTypeInfo.get(shadowType)?.pcf ?? false;

        // omni lights write the distance to the light as their depth
        if (pcf && this._type !== LIGHTTYPE_OMNI) {
            depthState.depthBias = DEPTH_BIAS_CONSTANT;
            depthState.depthBiasSlope = this.getShadowDepthBiasSlope(shadowType);
        } else {
            depthState.depthBias = 0;
            depthState.depthBiasSlope = 0;
        }
    }

    /**
     * Returns the slope-scaled (x) and constant (y) depth bias the shadow pass shader applies to
     * the depth it writes itself, see {@link Light#setupShadowDepthBias}.
     *
     * @param {number} shadowType - The shadow type the shadow map is rendered with.
     * @param {Float32Array|number[]} out - The array to receive the two values.
     * @ignore
     */
    getShadowShaderDepthBias(shadowType, out) {
        const info = shadowTypeInfo.get(shadowType);
        const shaderDepth = info && !info.vsm && (info.pcss || this._type === LIGHTTYPE_OMNI);
        out[0] = shaderDepth ? this.getShadowDepthBiasSlope(shadowType) : 0;
        out[1] = shaderDepth ? DEPTH_BIAS_CONSTANT_SHADER : 0;
    }

    /**
     * Returns the bias values of the shadow of this light, as the shaders sampling the shadow map
     * take them by uniforms:
     *
     * - normalBias: the normal bias. For a directional light in shadow map texels, as the shader
     * derives the world size of a texel of each cascade from its shadow matrix. For spot and omni
     * lights the world size of the bias at a unit of distance from the light, which the shader
     * scales by the distance.
     * - bias: the depth offset of the receiver, in normalized depth.
     * - vsmBias: the VSM bias, in normalized depth.
     *
     * @param {LightRenderData} lightRenderData - The render data of the light.
     * @param {number} shadowType - The shadow type the shadow map is rendered with.
     * @param {number} resolution - The resolution of the shadow map (of a face of an omni light),
     * in texels.
     * @returns {{ normalBias: number, bias: number, vsmBias: number }} The bias values, valid until
     * the next call.
     * @ignore
     */
    _getUniformBiasValues(lightRenderData, shadowType, resolution) {

        const isVsm = shadowTypeInfo.get(shadowType)?.vsm ?? false;
        const normalBiasTexels = this._shadowNormalBias * this.getShadowKernelRadius(shadowType);

        switch (this._type) {
            case LIGHTTYPE_OMNI:
                // a cube face covers a 90 degree field of view, two units wide at a unit distance
                tmpBiases.normalBias = normalBiasTexels * 2 / resolution;
                tmpBiases.bias = 0;
                tmpBiases.vsmBias = 0;
                break;
            case LIGHTTYPE_SPOT: {
                const fov = lightRenderData.shadowCamera._fov * math.DEG_TO_RAD;
                tmpBiases.normalBias = normalBiasTexels * 2 * Math.tan(fov * 0.5) / resolution;
                tmpBiases.bias = isVsm ? VSM_SPOT_DEPTH_OFFSET : 0;
                tmpBiases.vsmBias = this.vsmBias / (this.attenuationEnd / 7.0);
                break;
            }
            case LIGHTTYPE_DIRECTIONAL:
                tmpBiases.normalBias = normalBiasTexels;
                tmpBiases.bias = 0;
                tmpBiases.vsmBias = this.vsmBias / (lightRenderData.shadowCamera._farClip / 7.0);
                break;
        }

        return tmpBiases;
    }

    getColor() {
        return this._color;
    }

    /**
     * Gets the world space direction the light shines in: the negative z-axis of its frame. Only
     * directional and spot lights shine in a direction.
     *
     * @param {Vec3} [out] - The vector to receive the direction.
     * @returns {Vec3} The normalized direction.
     */
    getDirection(out = new Vec3()) {
        return this._node.getWorldTransform().transformVector(this._frameAxis(Vec3.FORWARD, out), out).normalize();
    }

    /**
     * Converts a vector from the space of the light's frame to the space of its node.
     *
     * @param {Vec3} axis - The vector in the space of the frame.
     * @param {Vec3} out - The vector to receive the result.
     * @returns {Vec3} The vector in the space of the node.
     * @ignore
     */
    _frameAxis(axis, out) {
        return this._frame ? this._frame.transformVector(axis, out) : out.copy(axis);
    }

    /**
     * Converts a rotation of the light's node to the rotation of its frame, in the same space.
     *
     * @param {Quat} rotation - The rotation of the node.
     * @param {Quat} out - The quaternion to receive the rotation of the frame.
     * @returns {Quat} The rotation of the frame.
     * @ignore
     */
    _nodeToFrameRotation(rotation, out) {
        return this._frame ? out.mul2(rotation, this._frame) : out.copy(rotation);
    }

    /**
     * Converts a rotation of the light's frame to the rotation of its node, in the same space.
     *
     * @param {Quat} rotation - The rotation of the frame.
     * @param {Quat} out - The quaternion to receive the rotation of the node.
     * @returns {Quat} The rotation of the node.
     * @ignore
     */
    _frameToNodeRotation(rotation, out) {
        return this._frame ? out.mul2(rotation, tmpQuat.copy(this._frame).invert()) : out.copy(rotation);
    }

    /**
     * Gets the world space rotation of the light's frame, which shadow and cookie cameras use: they
     * look down its negative z-axis, as the light shines.
     *
     * @param {Quat} out - The quaternion to receive the rotation.
     * @returns {Quat} The rotation.
     * @ignore
     */
    _getFrameRotation(out) {
        return this._nodeToFrameRotation(this._node.getRotation(), out);
    }

    /**
     * Rotates the light's node so its frame has the given world space rotation, aiming the light
     * down the negative z-axis of the rotation.
     *
     * @param {Quat} rotation - The world space rotation of the frame.
     * @ignore
     */
    _setFrameRotation(rotation) {
        this._node.setRotation(this._frameToNodeRotation(rotation, tmpNodeRotation));
    }

    getBoundingSphere(sphere) {
        if (this._type === LIGHTTYPE_SPOT) {

            // based on https://bartwronski.com/2017/04/13/cull-that-cone/
            const size = this.attenuationEnd;
            const angle = this._outerConeAngle;
            const cosAngle = this._outerConeAngleCos;
            const node = this._node;
            this.getDirection(tmpVec);

            if (angle > 45) {
                sphere.radius = size * this._outerConeAngleSin;
                tmpVec.mulScalar(size * cosAngle);
            } else {
                sphere.radius = size / (2 * cosAngle);
                tmpVec.mulScalar(sphere.radius);
            }

            sphere.center.add2(node.getPosition(), tmpVec);

        } else if (this._type === LIGHTTYPE_OMNI) {
            sphere.center.copy(this._node.getPosition());
            sphere.radius = this.attenuationEnd;
        }
    }

    getBoundingBox(box) {
        if (this._type === LIGHTTYPE_SPOT) {
            const range = this.attenuationEnd;
            const angle = this._outerConeAngle;
            const node = this._node;

            const scl = Math.abs(Math.sin(angle * math.DEG_TO_RAD) * range);

            // the cone along the negative z-axis of the light's frame
            box.center.set(0, 0, -range * 0.5);
            box.halfExtents.set(scl, scl, range * 0.5);

            const frame = this._frame;
            if (frame) {
                box.setFromTransformedAabb(box, tmpMat4.setTRS(Vec3.ZERO, frame, Vec3.ONE));
            }

            box.setFromTransformedAabb(box, node.getWorldTransform(), true);

        } else if (this._type === LIGHTTYPE_OMNI) {
            box.center.copy(this._node.getPosition());
            box.halfExtents.set(this.attenuationEnd, this.attenuationEnd, this.attenuationEnd);
        }
    }

    _updateLinearColor() {

        let intensity = this._intensity;

        // To calculate the lux, which is lm/m^2, we need to convert from luminous power
        if (this._usePhysicalUnits) {
            intensity = this._luminance / Light.getLightUnitConversion(this._type, this._outerConeAngle * math.DEG_TO_RAD, this._innerConeAngle * math.DEG_TO_RAD);
        }

        // the color is in sRGB space, the intensity scales it in linear space
        const colorLinear = this._colorLinear;
        tmpColor.linear(this._color).mulScalar(intensity);

        colorLinear[0] = tmpColor.r;
        colorLinear[1] = tmpColor.g;
        colorLinear[2] = tmpColor.b;

        this.updateClusterData(true);
    }

    setColor() {
        if (arguments.length === 1) {
            this._color.set(arguments[0].r, arguments[0].g, arguments[0].b);
        } else if (arguments.length === 3) {
            this._color.set(arguments[0], arguments[1], arguments[2]);
        }

        this._updateLinearColor();
    }

    layersDirty() {
        this.layers.forEach((layer) => {
            if (layer.hasLight(this)) {
                layer.markLightsDirty();
            }
        });
    }

    /**
     * Updates an integer key for the light. The key is used to identify all shader related features
     * of the light, and so needs to have all properties that modify the generated shader encoded.
     * Properties without an effect on the shader (color, shadow intensity) should not be encoded.
     */
    updateKey() {
        // Key definition:
        // Bit
        // 31      : sign bit (leave)
        // 29 - 30 : type
        // 25 - 28 : shadow type
        // 23 - 24 : falloff mode
        // 22      : unused
        // 21      : cookie
        // 20      : cookie falloff
        // 18 - 19 : cookie channel R
        // 16 - 17 : cookie channel G
        // 14 - 15 : cookie channel B
        // 12      : cookie transform
        // 10 - 11 : light source shape
        //  9      : use cascades (never with shadow bounds, which render a single shadow map)
        //  8      : cascade blend (never with shadow bounds, as it fades at the shadow distance)
        //  7      : disable specular
        //  6 -  4 : mask
        //  3      : cast shadows
        let key =
               (this._type                                << 29) |
               (this._shadowType                          << 25) |
               (this._falloffMode                         << 23) |
               ((this._cookie ? 1 : 0)                    << 21) |
               ((this._cookieFalloff ? 1 : 0)             << 20) |
               (chanId[this._cookieChannel.charAt(0)]     << 18) |
               ((this._cookieTransform ? 1 : 0)           << 12) |
               ((this._shape)                             << 10) |
               ((this.shadowCascadeCount > 1 ? 1 : 0)     <<  9) |
               ((this.usesCascadeBlend ? 1 : 0)           <<  8) |
               ((this.affectSpecularity ? 1 : 0)          <<  7) |
               ((this.mask)                               <<  6) |
               ((this._castShadows ? 1 : 0)               <<  3);

        if (this._cookieChannel.length === 3) {
            key |= (chanId[this._cookieChannel.charAt(1)] << 16);
            key |= (chanId[this._cookieChannel.charAt(2)] << 14);
        }

        if (key !== this.key) {
            // The layer maintains lights split and sorted by the key, notify it when the key changes
            this.layersDirty();
        }

        this.key = key;
    }

    /**
     * Updates 32bit flags used by the clustered lighting. This only stores constant data.
     * Note: this needs to match shader code in clusteredLight.js
     */
    updateClusteredFlags() {

        const isDynamic = !!(this.mask & MASK_AFFECT_DYNAMIC);
        const isLightmapped = !!(this.mask & MASK_AFFECT_LIGHTMAPPED);

        this.clusteredFlags =
            ((this.type === LIGHTTYPE_SPOT ? 1 : 0)         << 30) |        // bits 30
            ((this._shape & 0x3)                            << 28) |        // bits 29 - 28
            ((this._falloffMode & 0x1)                      << 27) |        // bits 27
            ((channelMap[this._cookieChannel] ?? 0)         << 23) |        // bits 26 - 23
            ((isDynamic ? 1 : 0)                            << 22) |        // bits 22
            ((isLightmapped ? 1 : 0)                        << 21);         // bits 21
    }

    /**
     * Adds per-frame dynamic data to the 32bit flags used by the clustered lighting.
     */
    getClusteredFlags(castShadows, useCookie) {
        return this.clusteredFlags |
            ((castShadows ? Math.floor(this.shadowIntensity * 255) : 0) & 0xFF) << 0 |   // bits 7 - 0
            ((useCookie ? Math.floor(this.cookieIntensity * 255) : 0) & 0xFF) << 8;      // bits 15 - 8
    }

    updateClusterData(updateColor, updateAngles) {
        const { clusteredData16 } = this;
        const float2Half = FloatPacking.float2Half;

        if (updateColor) {
            // bring HDR color to half-float range, as those values can be over 65K
            clusteredData16[0] = float2Half(math.clamp(this._colorLinear[0] / LIGHT_COLOR_DIVIDER, 0, 65504));
            clusteredData16[1] = float2Half(math.clamp(this._colorLinear[1] / LIGHT_COLOR_DIVIDER, 0, 65504));
            clusteredData16[2] = float2Half(math.clamp(this._colorLinear[2] / LIGHT_COLOR_DIVIDER, 0, 65504));
            // unused 16bits here
        }

        if (updateAngles) {
            // To store cone angles with full precision in half-floats, we use a hybrid encoding.
            // For small angles, cos(angle) is close to 1.0, where half-float precision is low.
            // For these, we store 1.0 - cos(angle) (versine), which is close to 0.0 and has high precision.
            // For larger angles, we store cos(angle) directly. Two flag bits indicate the format.
            const cosThreshold = 0.5;
            let flags = 0;

            // Shrink angles slightly (~1%) to prevent light leaking outside shadow boundaries
            const angleShrinkFactor = 0.99;
            let innerCos = Math.cos(this._innerConeAngle * angleShrinkFactor * math.DEG_TO_RAD);
            if (innerCos > cosThreshold) {
                innerCos = 1.0 - innerCos;
                flags |= 1; // Use bit 0 for inner angle: 1 = versine, 0 = cosine
            }

            let outerCos = Math.cos(this._outerConeAngle * angleShrinkFactor * math.DEG_TO_RAD);
            if (outerCos > cosThreshold) {
                outerCos = 1.0 - outerCos;
                flags |= 2; // Use bit 1 for outer angle: 1 = versine, 0 = cosine
            }

            // Store flags as integer bits
            clusteredData16[3] = flags;

            // Store encoded inner and outer values
            clusteredData16[4] = float2Half(innerCos);
            clusteredData16[5] = float2Half(outerCos);
        }
    }
}

/**
 * Tests whether a light needs its shadow rendered this frame without consuming one-shot updates.
 * Shadow-pass scheduling and splat caster culling share this predicate. One-shot requests are
 * consumed by {@link Culler#consumeOneShotShadows} after both have read the update mode.
 * Per-face overrides and atlas allocation are checked separately by callers.
 *
 * @param {Light} light - The light to test.
 * @returns {boolean} Whether the light needs a shadow update.
 * @ignore
 */
function needsShadowRendering(light) {
    return light.enabled && light.castShadows && light.shadowUpdateMode !== SHADOWUPDATE_NONE && light.visibleThisFrame;
}

/**
 * Asserts that the shadows feature of a light type is installed. Only called from debug builds.
 *
 * @param {GraphicsDevice} device - The graphics device.
 * @param {number} type - The light type.
 */
function assertShadowsFeature(device, type) {
    if (type === LIGHTTYPE_DIRECTIONAL) {
        Debug.assert(hasFeature(device, FEATURE_DIRECTIONAL_SHADOWS), 'A directional light casting shadows needs featureDirectionalShadows, or the feature of its shadow type, listed in AppOptions#features.');
    } else {
        Debug.assert(hasFeature(device, FEATURE_LOCAL_SHADOWS), 'An omni or spot light casting shadows needs featureLocalShadows, listed in AppOptions#features.');
    }
}

export { Light, LightRenderData, lightTypes, needsShadowRendering };
