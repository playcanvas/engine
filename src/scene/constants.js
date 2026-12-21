import { PIXELFORMAT_DEPTH, PIXELFORMAT_DEPTH16, PIXELFORMAT_R32F, PIXELFORMAT_RGBA16F, PIXELFORMAT_RGBA32F } from '../platform/graphics/constants.js';
import { SceneDepthMapHandle } from '../platform/graphics/scene-depth-map-handle.js';

/**
 * Subtract the color of the source fragment from the destination fragment and write the result to
 * the frame buffer.
 *
 * @category Graphics
 */
export const BLEND_SUBTRACTIVE = 0;

/**
 * Add the color of the source fragment to the destination fragment and write the result to the
 * frame buffer.
 *
 * @category Graphics
 */
export const BLEND_ADDITIVE = 1;

/**
 * Enable simple translucency for materials such as glass. This is equivalent to enabling a source
 * blend mode of {@link BLENDMODE_SRC_ALPHA} and a destination blend mode of
 * {@link BLENDMODE_ONE_MINUS_SRC_ALPHA}.
 *
 * @category Graphics
 */
export const BLEND_NORMAL = 2;

/**
 * Disable blending.
 *
 * @category Graphics
 */
export const BLEND_NONE = 3;

/**
 * Similar to {@link BLEND_NORMAL} expect the source fragment is assumed to have already been
 * multiplied by the source alpha value.
 *
 * @category Graphics
 */
export const BLEND_PREMULTIPLIED = 4;

/**
 * Multiply the color of the source fragment by the color of the destination fragment and write the
 * result to the frame buffer.
 *
 * @category Graphics
 */
export const BLEND_MULTIPLICATIVE = 5;

/**
 * Same as {@link BLEND_ADDITIVE} except the source RGB is multiplied by the source alpha.
 *
 * @category Graphics
 */
export const BLEND_ADDITIVEALPHA = 6;

/**
 * Multiplies colors and doubles the result.
 *
 * @category Graphics
 */
export const BLEND_MULTIPLICATIVE2X = 7;

/**
 * Softer version of additive.
 *
 * @category Graphics
 */
export const BLEND_SCREEN = 8;

/**
 * Minimum color.
 *
 * @category Graphics
 */
export const BLEND_MIN = 9;

/**
 * Maximum color.
 *
 * @category Graphics
 */
export const BLEND_MAX = 10;

export const blendNames = {
    [BLEND_SUBTRACTIVE]: 'SUBTRACTIVE',
    [BLEND_ADDITIVE]: 'ADDITIVE',
    [BLEND_NORMAL]: 'NORMAL',
    [BLEND_NONE]: 'NONE',
    [BLEND_PREMULTIPLIED]: 'PREMULTIPLIED',
    [BLEND_MULTIPLICATIVE]: 'MULTIPLICATIVE',
    [BLEND_ADDITIVEALPHA]: 'ADDITIVEALPHA',
    [BLEND_MULTIPLICATIVE2X]: 'MULTIPLICATIVE2X',
    [BLEND_SCREEN]: 'SCREEN',
    [BLEND_MIN]: 'MIN',
    [BLEND_MAX]: 'MAX'
};

/**
 * No fog is applied to the scene.
 *
 * @category Graphics
 */
export const FOG_NONE = 'none';

/**
 * Fog rises linearly from zero to 1 between a start and end depth.
 *
 * @category Graphics
 */
export const FOG_LINEAR = 'linear';

/**
 * Fog rises according to an exponential curve controlled by a density value.
 *
 * @category Graphics
 */
export const FOG_EXP = 'exp';

/**
 * Fog rises according to an exponential curve controlled by a density value.
 *
 * @category Graphics
 */
export const FOG_EXP2 = 'exp2';

// Legacy
export const LAYER_HUD = 0;
export const LAYER_GIZMO = 1;
// 3 - 14 are custom user layers
export const LAYER_WORLD = 15;

// New layers
/**
 * The world layer.
 *
 * @category Graphics
 */
export const LAYERID_WORLD = 0;

/**
 * The depth layer.
 *
 * @category Graphics
 */
export const LAYERID_DEPTH = 1;

/**
 * The skybox layer.
 *
 * @category Graphics
 */
export const LAYERID_SKYBOX = 2;

/**
 * The immediate layer.
 *
 * @category Graphics
 */
export const LAYERID_IMMEDIATE = 3;

/**
 * The UI layer.
 *
 * @category Graphics
 */
export const LAYERID_UI = 4;

/**
 * Directional (global) light source.
 *
 * @category Graphics
 */
export const LIGHTTYPE_DIRECTIONAL = 0;

/**
 * Omni-directional (local) light source.
 *
 * @category Graphics
 */
export const LIGHTTYPE_OMNI = 1;

/**
 * Point (local) light source.
 *
 * @ignore
 * @category Graphics
 */
export const LIGHTTYPE_POINT = LIGHTTYPE_OMNI;

/**
 * Spot (local) light source.
 *
 * @category Graphics
 */
export const LIGHTTYPE_SPOT = 2;

// private - the number of light types
export const LIGHTTYPE_COUNT = 3;

export const lightTypeNames = {
    [LIGHTTYPE_DIRECTIONAL]: 'DIRECTIONAL',
    [LIGHTTYPE_OMNI]: 'OMNI',
    [LIGHTTYPE_SPOT]: 'SPOT'
};

// a divider clustered lights use to bring physical light intensity to half-float range
export const LIGHT_COLOR_DIVIDER = 100;

/**
 * Infinitesimally small point light source shape.
 *
 * @category Graphics
 */
export const LIGHTSHAPE_PUNCTUAL = 0;

/**
 * Rectangle shape of light source.
 *
 * @category Graphics
 */
export const LIGHTSHAPE_RECT = 1;

/**
 * Disk shape of light source.
 *
 * @category Graphics
 */
export const LIGHTSHAPE_DISK = 2;

/**
 * Sphere shape of light source.
 *
 * @category Graphics
 */
export const LIGHTSHAPE_SPHERE = 3;

export const lightShapeNames = {
    [LIGHTSHAPE_PUNCTUAL]: 'PUNCTUAL',
    [LIGHTSHAPE_RECT]: 'RECT',
    [LIGHTSHAPE_DISK]: 'DISK',
    [LIGHTSHAPE_SPHERE]: 'SPHERE'
};

/**
 * Linear distance falloff model for light attenuation.
 *
 * @category Graphics
 */
export const LIGHTFALLOFF_LINEAR = 0;

/**
 * Inverse squared distance falloff model for light attenuation.
 *
 * @category Graphics
 */
export const LIGHTFALLOFF_INVERSESQUARED = 1;

export const lightFalloffNames = {
    [LIGHTFALLOFF_LINEAR]: 'LINEAR',
    [LIGHTFALLOFF_INVERSESQUARED]: 'INVERSESQUARED'
};

/**
 * A shadow sampling technique using 32bit shadow map that averages depth comparisons from a 3x3
 * grid of texels for softened shadow edges.
 *
 * @category Graphics
 */
export const SHADOW_PCF3_32F = 0;

/**
 * @deprecated
 * @ignore
 */
export const SHADOW_PCF3 = 0; // alias for SHADOW_PCF3_32F for backwards compatibility

/**
 * A shadow sampling technique using a 16-bit exponential variance shadow map that leverages
 * variance to approximate shadow boundaries, enabling soft shadows. Only supported when
 * {@link GraphicsDevice#textureHalfFloatRenderable} is true. Falls back to {@link SHADOW_PCF3_32F},
 * if not supported.
 *
 * @category Graphics
 */
export const SHADOW_VSM_16F = 2;

/**
 * @deprecated
 * @ignore
 */
export const SHADOW_VSM16 = 2; // alias for SHADOW_VSM_16F for backwards compatibility

/**
 * A shadow sampling technique using a 32-bit exponential variance shadow map that leverages
 * variance to approximate shadow boundaries, enabling soft shadows. Only supported when
 * {@link GraphicsDevice#textureFloatRenderable} is true. Falls back to {@link SHADOW_VSM_16F}, if
 * not supported.
 *
 * @category Graphics
 */
export const SHADOW_VSM_32F = 3;

/**
 * @deprecated
 * @ignore
 */
export const SHADOW_VSM32 = 3; // alias for SHADOW_VSM_32F for backwards compatibility

/**
 * A shadow sampling technique using 32bit shadow map that averages depth comparisons from a 5x5
 * grid of texels for softened shadow edges.
 *
 * @category Graphics
 */
export const SHADOW_PCF5_32F = 4;

/**
 * @deprecated
 * @ignore
 */
export const SHADOW_PCF5 = 4;  // alias for SHADOW_PCF5_32F for backwards compatibility

/**
 * A shadow sampling technique using a 32-bit shadow map that performs a single depth comparison for
 * sharp shadow edges.
 *
 * @category Graphics
 */
export const SHADOW_PCF1_32F = 5;

/**
 * @deprecated
 * @ignore
 */
export const SHADOW_PCF1 = 5;  // alias for SHADOW_PCF1_32F for backwards compatibility

/**
 * A shadow sampling technique using a 32-bit shadow map that adjusts filter size based on blocker
 * distance, producing realistic, soft shadow edges that vary with the light's occlusion. Note that
 * this technique requires both {@link GraphicsDevice#textureFloatRenderable} and
 * {@link GraphicsDevice#textureFloatFilterable} to be true, and falls back to
 * {@link SHADOW_PCF3_32F} otherwise.
 *
 * @category Graphics
 */
export const SHADOW_PCSS_32F = 6;

/**
 * A shadow sampling technique using a 16-bit shadow map that performs a single depth comparison for
 * sharp shadow edges.
 *
 * @category Graphics
 */
export const SHADOW_PCF1_16F = 7;

/**
 * A shadow sampling technique using 16-bit shadow map that averages depth comparisons from a 3x3
 * grid of texels for softened shadow edges.
 *
 * @category Graphics
 */
export const SHADOW_PCF3_16F = 8;

/**
 * A shadow sampling technique using 16-bit shadow map that averages depth comparisons from a 3x3
 * grid of texels for softened shadow edges.
 *
 * @category Graphics
 */
export const SHADOW_PCF5_16F = 9;

/**
 * A shadow sampling technique using a 32-bit shadow map that averages depth comparisons over a
 * disk of samples in a Vogel (golden angle spiral) pattern, rotated differently for each pixel.
 * The number of samples is set by {@link LightComponent#shadowSamples} and the radius of the disk
 * by {@link LightComponent#shadowFilterRadius}. The rotation turns the banding of a fixed pattern
 * into fine noise, which changes every frame while the camera jitters, so that temporal
 * anti-aliasing (TAA) resolves it into smooth shadow edges. Supported by directional lights only,
 * other lights fall back to {@link SHADOW_PCF3_32F}.
 * @category Graphics
 */
export const SHADOW_PCF_VOGEL_32F = 10;

/**
 * A shadow sampling technique using a 16-bit shadow map that averages depth comparisons over a
 * rotated disk of samples, see {@link SHADOW_PCF_VOGEL_32F}. Supported by directional lights only,
 * other lights fall back to {@link SHADOW_PCF3_16F}.
 * @category Graphics
 */
export const SHADOW_PCF_VOGEL_16F = 11;

/**
 * Information about shadow types.
 *
 * @type {Map<number, { name: string, format: number, pcf?: boolean, vsm?: boolean }>}
 * @ignore
 */
export const shadowTypeInfo = new Map([
    [SHADOW_PCF1_32F,       { name: 'PCF1_32F', kind: 'PCF1', format: PIXELFORMAT_DEPTH, pcf: true }],
    [SHADOW_PCF3_32F,       { name: 'PCF3_32F', kind: 'PCF3', format: PIXELFORMAT_DEPTH, pcf: true }],
    [SHADOW_PCF5_32F,       { name: 'PCF5_32F', kind: 'PCF5', format: PIXELFORMAT_DEPTH, pcf: true }],
    [SHADOW_PCF1_16F,       { name: 'PCF1_16F', kind: 'PCF1', format: PIXELFORMAT_DEPTH16, pcf: true }],
    [SHADOW_PCF3_16F,       { name: 'PCF3_16F', kind: 'PCF3', format: PIXELFORMAT_DEPTH16, pcf: true }],
    [SHADOW_PCF5_16F,       { name: 'PCF5_16F', kind: 'PCF5', format: PIXELFORMAT_DEPTH16, pcf: true }],
    [SHADOW_VSM_16F,        { name: 'VSM_16F', kind: 'VSM', format: PIXELFORMAT_RGBA16F, vsm: true }],
    [SHADOW_VSM_32F,        { name: 'VSM_32F', kind: 'VSM', format: PIXELFORMAT_RGBA32F, vsm: true }],
    [SHADOW_PCSS_32F,       { name: 'PCSS_32F', kind: 'PCSS', format: PIXELFORMAT_R32F, pcss: true }],
    [SHADOW_PCF_VOGEL_32F,  { name: 'PCF_VOGEL_32F', kind: 'PCF_VOGEL', format: PIXELFORMAT_DEPTH, pcf: true }],
    [SHADOW_PCF_VOGEL_16F,  { name: 'PCF_VOGEL_16F', kind: 'PCF_VOGEL', format: PIXELFORMAT_DEPTH16, pcf: true }]
]);

/**
 * The flag that controls shadow rendering for the 0 cascade
 *
 * @category Graphics
 */
export const SHADOW_CASCADE_0 = 1;

/**
 * The flag that controls shadow rendering for the 1 cascade
 *
 * @category Graphics
 */
export const SHADOW_CASCADE_1 = 2;

/**
 * The flag that controls shadow rendering for the 2 cascade
 *
 * @category Graphics
 */
export const SHADOW_CASCADE_2 = 4;

/**
 * The flag that controls shadow rendering for the 3 cascade
 *
 * @category Graphics
 */
export const SHADOW_CASCADE_3 = 8;

/**
 * The flag that controls shadow rendering for the all cascades
 *
 * @category Graphics
 */
export const SHADOW_CASCADE_ALL = 255;

/**
 * Box filter.
 *
 * @category Graphics
 */
export const BLUR_BOX = 0;

/**
 * Gaussian filter. May look smoother than box, but requires more samples.
 *
 * @category Graphics
 */
export const BLUR_GAUSSIAN = 1;

/**
 * No sorting, particles are drawn in arbitrary order. Can be simulated on GPU.
 *
 * @category Graphics
 */
export const PARTICLESORT_NONE = 0;

/**
 * Sorting based on distance to the camera. CPU only.
 *
 * @category Graphics
 */
export const PARTICLESORT_DISTANCE = 1;

/**
 * Newer particles are drawn first. CPU only.
 *
 * @category Graphics
 */
export const PARTICLESORT_NEWER_FIRST = 2;

/**
 * Older particles are drawn first. CPU only.
 *
 * @category Graphics
 */
export const PARTICLESORT_OLDER_FIRST = 3;

export const PARTICLEMODE_GPU = 0;
export const PARTICLEMODE_CPU = 1;

/**
 * Box shape parameterized by emitterExtents. Initial velocity is directed towards local Z axis.
 *
 * @category Graphics
 */
export const EMITTERSHAPE_BOX = 0;

/**
 * Sphere shape parameterized by emitterRadius. Initial velocity is directed outwards from the
 * center.
 *
 * @category Graphics
 */
export const EMITTERSHAPE_SPHERE = 1;

/**
 * Particles are facing camera.
 *
 * @category Graphics
 */
export const PARTICLEORIENTATION_SCREEN = 0;

/**
 * User defines world space normal (particleNormal) to set planes orientation.
 *
 * @category Graphics
 */
export const PARTICLEORIENTATION_WORLD = 1;

/**
 * Similar to previous, but the normal is affected by emitter(entity) transformation.
 *
 * @category Graphics
 */
export const PARTICLEORIENTATION_EMITTER = 2;

/**
 * A perspective camera projection where the frustum shape is essentially pyramidal.
 *
 * @category Graphics
 */
export const PROJECTION_PERSPECTIVE = 0;

/**
 * An orthographic camera projection where the frustum shape is essentially a cuboid.
 *
 * @category Graphics
 */
export const PROJECTION_ORTHOGRAPHIC = 1;

/**
 * Render mesh instance as solid geometry.
 *
 * @category Graphics
 */
export const RENDERSTYLE_SOLID = 0;

/**
 * Render mesh instance as wireframe.
 *
 * @category Graphics
 */
export const RENDERSTYLE_WIREFRAME = 1;

/**
 * Render mesh instance as points.
 *
 * @category Graphics
 */
export const RENDERSTYLE_POINTS = 2;

/**
 * The cube map is treated as if it is infinitely far away.
 *
 * @category Graphics
 */
export const CUBEPROJ_NONE = 0;

/**
 * The cube map is box-projected based on a world space axis-aligned bounding box.
 *
 * @category Graphics
 */
export const CUBEPROJ_BOX = 1;

// names of the cubemap projection
export const cubemaProjectionNames = {
    [CUBEPROJ_NONE]: 'NONE',
    [CUBEPROJ_BOX]: 'BOX'
};

/**
 * Multiply together the primary and secondary colors.
 *
 * @category Graphics
 */
export const DETAILMODE_MUL = 'mul';

/**
 * Add together the primary and secondary colors.
 *
 * @category Graphics
 */
export const DETAILMODE_ADD = 'add';

/**
 * Softer version of {@link DETAILMODE_ADD}.
 *
 * @category Graphics
 */
export const DETAILMODE_SCREEN = 'screen';

/**
 * Multiplies or screens the colors, depending on the primary color.
 *
 * @category Graphics
 */
export const DETAILMODE_OVERLAY = 'overlay';

/**
 * Select whichever of the primary and secondary colors is darker, component-wise.
 *
 * @category Graphics
 */
export const DETAILMODE_MIN = 'min';

/**
 * Select whichever of the primary and secondary colors is lighter, component-wise.
 *
 * @category Graphics
 */
export const DETAILMODE_MAX = 'max';

/**
 * No gamma correction.
 *
 * @category Graphics
 */
export const GAMMA_NONE = 0;

/**
 * Apply sRGB gamma correction.
 *
 * @category Graphics
 */
export const GAMMA_SRGB = 1;

// names of the gamma correction modes
export const gammaNames = {
    [GAMMA_NONE]: 'NONE',
    [GAMMA_SRGB]: 'SRGB'
};

/**
 * Linear tonemapping. The colors are preserved, but the exposure is applied.
 *
 * @category Graphics
 */
export const TONEMAP_LINEAR = 0;

/**
 * Filmic tonemapping curve.
 *
 * @category Graphics
 */
export const TONEMAP_FILMIC = 1;

/**
 * Hejl filmic tonemapping curve.
 *
 * @category Graphics
 */
export const TONEMAP_HEJL = 2;

/**
 * ACES filmic tonemapping curve, using Krzysztof Narkowicz's fit. A single curve is applied to each
 * color channel, without the color space conversions of the ACES transforms. See
 * {@link TONEMAP_ACES2} for a fit that includes them.
 *
 * @category Graphics
 */
export const TONEMAP_ACES = 3;

/**
 * ACES filmic tonemapping curve, using Stephen Hill's fit of the ACES 1.x Reference Rendering
 * Transform (RRT) and Output Device Transform (ODT), including their color space conversions. It
 * follows the ACES reference more closely than {@link TONEMAP_ACES}. Despite the name, this is not
 * ACES 2.0.
 *
 * @category Graphics
 */
export const TONEMAP_ACES2 = 4;

/**
 * Khronos PBR Neutral tonemapping curve.
 *
 * @category Graphics
 */
export const TONEMAP_NEUTRAL = 5;

/**
 * No tonemapping or exposure is applied. Used for HDR rendering.
 *
 * @category Graphics
 */
export const TONEMAP_NONE = 6;

/**
 * AgX tonemapping curve, the default view transform of Blender since version 4.0. Bright,
 * saturated colors desaturate towards white, and the result is lower in contrast and saturation
 * than {@link TONEMAP_ACES2}. This neutral, flat look is often used as a base for color grading.
 * See {@link TONEMAP_AGX_PUNCHY} for a higher contrast version. Based on Filament's implementation
 * of Blender's AgX.
 *
 * @category Graphics
 */
export const TONEMAP_AGX = 7;

/**
 * AgX tonemapping curve with its Punchy look, which raises the contrast and saturation of
 * {@link TONEMAP_AGX}. Uses the parameters of Filament's Punchy look.
 *
 * @category Graphics
 */
export const TONEMAP_AGX_PUNCHY = 8;

// names of the tonemaps
export const tonemapNames = [
    'LINEAR',
    'FILMIC',
    'HEJL',
    'ACES',
    'ACES2',
    'NEUTRAL',
    'NONE',
    'AGX',
    'AGX_PUNCHY'
];

/**
 * No specular occlusion.
 *
 * @category Graphics
 */
export const SPECOCC_NONE = 0;

/**
 * Use AO directly to occlude specular.
 *
 * @category Graphics
 */
export const SPECOCC_AO = 1;

/**
 * Modify AO based on material glossiness/view angle to occlude specular.
 *
 * @category Graphics
 */
export const SPECOCC_GLOSSDEPENDENT = 2;

export const specularOcclusionNames = {
    [SPECOCC_NONE]: 'NONE',
    [SPECOCC_AO]: 'AO',
    [SPECOCC_GLOSSDEPENDENT]: 'GLOSSDEPENDENT'
};

// reflection source used by the shader generation
export const REFLECTIONSRC_NONE = 'none';
export const REFLECTIONSRC_ENVATLAS = 'envAtlas';
export const REFLECTIONSRC_ENVATLASHQ = 'envAtlasHQ';
export const REFLECTIONSRC_CUBEMAP = 'cubeMap';
export const REFLECTIONSRC_SPHEREMAP = 'sphereMap';
export const REFLECTIONSRC_PLANAR = 'planar';
// the reflections of the sky of the scene environment, through its skyReflection
export const REFLECTIONSRC_SKY = 'sky';

export const reflectionSrcNames = {
    [REFLECTIONSRC_NONE]: 'NONE',
    [REFLECTIONSRC_ENVATLAS]: 'ENVATLAS',
    [REFLECTIONSRC_ENVATLASHQ]: 'ENVATLASHQ',
    [REFLECTIONSRC_CUBEMAP]: 'CUBEMAP',
    [REFLECTIONSRC_SPHEREMAP]: 'SPHEREMAP',
    [REFLECTIONSRC_PLANAR]: 'PLANAR',
    [REFLECTIONSRC_SKY]: 'SKY'
};

// ambient source used by the shader generation
export const AMBIENTSRC_AMBIENTSH = 'ambientSH';
export const AMBIENTSRC_ENVALATLAS = 'envAtlas';
export const AMBIENTSRC_CONSTANT = 'constant';
// the ambient light of the sky of the scene environment, through its skyAmbient
export const AMBIENTSRC_SKY = 'sky';

export const ambientSrcNames = {
    [AMBIENTSRC_AMBIENTSH]: 'AMBIENTSH',
    [AMBIENTSRC_ENVALATLAS]: 'ENVALATLAS',
    [AMBIENTSRC_CONSTANT]: 'CONSTANT',
    [AMBIENTSRC_SKY]: 'SKY'
};

// the shader defines of a mesh instance
export const SHADERDEF_NOSHADOW = 1;
export const SHADERDEF_SKIN = 2;
export const SHADERDEF_UV0 = 4;
export const SHADERDEF_UV1 = 8;
export const SHADERDEF_VCOLOR = 16;
export const SHADERDEF_INSTANCING = 32;
export const SHADERDEF_LM = 64;
export const SHADERDEF_DIRLM = 128;
export const SHADERDEF_SCREENSPACE = 256;
export const SHADERDEF_TANGENTS = 512;
export const SHADERDEF_MORPH_POSITION = 1024;
export const SHADERDEF_MORPH_NORMAL = 2048;
export const SHADERDEF_LMAMBIENT = 4096; // lightmaps contain ambient
export const SHADERDEF_MORPH_TEXTURE_BASED_INT = 8192;
export const SHADERDEF_BATCH = 16384;
export const SHADERDEF_INSTANCEINDEX = 32768; // the draws use the instance index themselves

// the light mask of a mesh instance, a flag for each of its values, see MeshInstance#mask
export const SHADERDEF_AFFECT_DYNAMIC = 65536;
export const SHADERDEF_AFFECT_LIGHTMAPPED = 131072;
export const SHADERDEF_BAKE = 262144;

// the texture coordinate sets of the mesh above SHADERDEF_UV0 and SHADERDEF_UV1
export const SHADERDEF_UV2 = 524288;
export const SHADERDEF_UV3 = 1048576;
export const SHADERDEF_UV4 = 2097152;
export const SHADERDEF_UV5 = 4194304;
export const SHADERDEF_UV6 = 8388608;
export const SHADERDEF_UV7 = 16777216;

// the mesh instance has clipping planes, see MeshInstance#clippingPlanes
export const SHADERDEF_CLIP = 33554432;

/**
 * The shadow map is not to be updated.
 *
 * @category Graphics
 */
export const SHADOWUPDATE_NONE = 0;

/**
 * The shadow map is regenerated this frame and not on subsequent frames.
 *
 * @category Graphics
 */
export const SHADOWUPDATE_THISFRAME = 1;

/**
 * The shadow map is regenerated every frame.
 *
 * @category Graphics
 */
export const SHADOWUPDATE_REALTIME = 2;

/**
 * Light mask bit: on a light, it lights mesh instances that are lit at runtime rather than from a
 * lightmap; on a mesh instance, it is lit at runtime by such lights. This is the default mask
 * value of both {@link LightComponent#mask} and {@link MeshInstance#mask}.
 *
 * @ignore
 */
export const MASK_AFFECT_DYNAMIC = 1;

/**
 * Light mask bit: on a light, it lights mesh instances that are lightmapped; on a mesh instance,
 * it receives its lighting from a lightmap and is lit at runtime only by lights carrying this bit.
 * See {@link LightComponent#mask} and {@link MeshInstance#mask}.
 *
 * @ignore
 */
export const MASK_AFFECT_LIGHTMAPPED = 2;

/**
 * Light mask bit: on a light, it is baked into lightmaps by the {@link Lightmapper}; on a mesh
 * instance, it is a lightmap target that such lights bake into. See {@link LightComponent#mask}
 * and {@link MeshInstance#mask}.
 *
 * @ignore
 */
export const MASK_BAKE = 4;

/**
 * The light mask bits under which a light is applied at runtime. A light carrying none of them
 * contributes only to lightmaps, reaches no mesh instance while rendering, and so takes no light
 * slot in a shader. See {@link MASK_AFFECT_DYNAMIC} and {@link MASK_AFFECT_LIGHTMAPPED}.
 *
 * @ignore
 */
export const MASK_AFFECT_RUNTIME = MASK_AFFECT_DYNAMIC | MASK_AFFECT_LIGHTMAPPED;

/**
 * Render shaded materials using forward rendering.
 *
 * @category Graphics
 */
export const SHADER_FORWARD = 0;

export const SHADER_PREPASS = 1;

// shadow pass used by the shadow rendering code
export const SHADER_SHADOW = 2;

// shader pass used by the Picker class to render mesh ID
export const SHADER_PICK = 3;

// shader pass used by the Picker class to render mesh ID and depth
export const SHADER_DEPTH_PICK = 4;

/**
 * Shader that performs forward rendering.
 *
 * @category Graphics
 */
export const SHADERPASS_FORWARD = 'forward';

/**
 * Shader used for debug rendering of albedo.
 *
 * @category Graphics
 */
export const SHADERPASS_ALBEDO = 'debug_albedo';

/**
 * Shader used for debug rendering of world normal.
 *
 * @category Graphics
 */
export const SHADERPASS_WORLDNORMAL = 'debug_world_normal';

/**
 * Shader used for debug rendering of opacity.
 *
 * @category Graphics
 */
export const SHADERPASS_OPACITY = 'debug_opacity';

/**
 * Shader used for debug rendering of specularity.
 *
 * @category Graphics
 */
export const SHADERPASS_SPECULARITY = 'debug_specularity';

/**
 * Shader used for debug rendering of roughness.
 *
 * @category Graphics
 */
export const SHADERPASS_ROUGHNESS = 'debug_roughness';

/**
 * Shader used for debug rendering of roughness.
 *
 * @category Graphics
 * @deprecated Use {@link SHADERPASS_ROUGHNESS} instead.
 * @ignore
 */
export const SHADERPASS_GLOSS = SHADERPASS_ROUGHNESS;

/**
 * Shader used for debug rendering of metalness.
 *
 * @category Graphics
 */
export const SHADERPASS_METALNESS = 'debug_metalness';

/**
 * Shader used for debug rendering of ao.
 *
 * @category Graphics
 */
export const SHADERPASS_AO = 'debug_ao';

/**
 * Shader used for debug rendering of emission.
 *
 * @category Graphics
 */
export const SHADERPASS_EMISSION = 'debug_emission';

/**
 * Shader used for debug rendering of lighting.
 *
 * @category Graphics
 */
export const SHADERPASS_LIGHTING = 'debug_lighting';

/**
 * Shader used for debug rendering of UV0 texture coordinates.
 *
 * @category Graphics
 */
export const SHADERPASS_UV0 = 'debug_uv0';

/**
 * This mode renders a sprite as a simple quad.
 *
 * @category Graphics
 */
export const SPRITE_RENDERMODE_SIMPLE = 0;

/**
 * This mode renders a sprite using 9-slicing in 'sliced' mode. Sliced mode stretches the top and
 * bottom regions of the sprite horizontally, the left and right regions vertically and the middle
 * region both horizontally and vertically.
 *
 * @category Graphics
 */
export const SPRITE_RENDERMODE_SLICED = 1;

/**
 * This mode renders a sprite using 9-slicing in 'tiled' mode. Tiled mode tiles the top and bottom
 * regions of the sprite horizontally, the left and right regions vertically and the middle region
 * both horizontally and vertically.
 *
 * @category Graphics
 */
export const SPRITE_RENDERMODE_TILED = 2;

export const spriteRenderModeNames = {
    [SPRITE_RENDERMODE_SIMPLE]: 'SIMPLE',
    [SPRITE_RENDERMODE_SLICED]: 'SLICED',
    [SPRITE_RENDERMODE_TILED]: 'TILED'
};

/**
 * Single color lightmap.
 *
 * @category Graphics
 */
export const BAKE_COLOR = 0;

/**
 * Single color lightmap + dominant light direction (used for bump/specular).
 *
 * @category Graphics
 */
export const BAKE_COLORDIR = 1;

/**
 * Center of view.
 *
 * @category Graphics
 */
export const VIEW_CENTER = 0;

/**
 * Left of view. Only used in stereo rendering.
 *
 * @category Graphics
 */
export const VIEW_LEFT = 1;

/**
 * Right of view. Only used in stereo rendering.
 *
 * @category Graphics
 */
export const VIEW_RIGHT = 2;

/**
 * No sorting is applied. Mesh instances are rendered in the same order they were added to a layer.
 *
 * @category Graphics
 */
export const SORTMODE_NONE = 0;

/**
 * Mesh instances are sorted based on {@link MeshInstance#drawOrder}.
 *
 * @category Graphics
 */
export const SORTMODE_MANUAL = 1;

/**
 * Mesh instances are sorted to minimize switching between materials and meshes to improve
 * rendering performance.
 *
 * @category Graphics
 */
export const SORTMODE_MATERIALMESH = 2;

/**
 * Mesh instances are sorted back to front. This is the way to properly render many
 * semi-transparent objects on different depth, one is blended on top of another.
 *
 * @category Graphics
 */
export const SORTMODE_BACK2FRONT = 3;

/**
 * Mesh instances are sorted front to back. Depending on GPU and the scene, this option may give
 * better performance than {@link SORTMODE_MATERIALMESH} due to reduced overdraw.
 *
 * @category Graphics
 */
export const SORTMODE_FRONT2BACK = 4;

/**
 * Provide custom functions for sorting drawcalls and calculating distance.
 *
 * @ignore
 * @category Graphics
 */
export const SORTMODE_CUSTOM = 5;

/**
 * Automatically set aspect ratio to current render target's width divided by height.
 *
 * @category Graphics
 */
export const ASPECT_AUTO = 0;

/**
 * Use the manual aspect ratio value.
 *
 * @category Graphics
 */
export const ASPECT_MANUAL = 1;

/**
 * Horizontal orientation.
 *
 * @category Graphics
 */
export const ORIENTATION_HORIZONTAL = 0;

/**
 * Vertical orientation.
 *
 * @category Graphics
 */
export const ORIENTATION_VERTICAL = 1;

/**
 * A sky texture is rendered using an infinite projection.
 *
 * @category Graphics
 */
export const SKYTYPE_INFINITE = 'infinite';

/**
 * A sky texture is rendered using a box projection. This is generally suitable for interior
 * environments.
 *
 * @category Graphics
 */
export const SKYTYPE_BOX = 'box';

/**
 *  A sky texture is rendered using a dome projection. This is generally suitable for exterior
 * environments.
 *
 * @category Graphics
 */
export const SKYTYPE_DOME = 'dome';

/**
 * Opacity dithering is disabled.
 *
 * @category Graphics
 */
export const DITHER_NONE = 'none';

/**
 * Opacity is dithered using a Bayer 2 matrix.
 *
 * @category Graphics
 */
export const DITHER_BAYER2 = 'bayer2';

/**
 * Opacity is dithered using a Bayer 4 matrix.
 *
 * @category Graphics
 */
export const DITHER_BAYER4 = 'bayer4';

/**
 * Opacity is dithered using a Bayer 8 matrix.
 *
 * @category Graphics
 */
export const DITHER_BAYER8 = 'bayer8';

/**
 * Opacity is dithered using a Bayer 16 matrix.
 *
 * @category Graphics
 */
export const DITHER_BAYER16 = 'bayer16';

/**
 * Opacity is dithered using a blue noise.
 *
 * @category Graphics
 */
export const DITHER_BLUENOISE = 'bluenoise';

/**
 * Opacity is dithered using an interleaved gradient noise.
 *
 * @category Graphics
 */
export const DITHER_IGNNOISE = 'ignnoise';

/**
 * Parallax mapping computes the uv offset from a single tap of the height map. This is the cheapest
 * option, and suits shallow surface detail.
 *
 * @category Graphics
 */
export const PARALLAX_OFFSET = 'offset';

/**
 * Parallax occlusion mapping marches the view ray through the height field to find where it meets
 * the displaced surface. This costs more than {@link PARALLAX_OFFSET}, but represents deeper
 * displacement without smearing the texture.
 *
 * @category Graphics
 */
export const PARALLAX_OCCLUSION = 'occlusion';

export const parallaxNames = {
    [PARALLAX_OFFSET]: 'OFFSET',
    [PARALLAX_OCCLUSION]: 'OCCLUSION'
};

export const ditherNames = {
    [DITHER_NONE]: 'NONE',
    [DITHER_BAYER2]: 'BAYER2',
    [DITHER_BAYER4]: 'BAYER4',
    [DITHER_BAYER8]: 'BAYER8',
    [DITHER_BAYER16]: 'BAYER16',
    [DITHER_BLUENOISE]: 'BLUENOISE',
    [DITHER_IGNNOISE]: 'IGNNOISE'
};

/**
 * Name of event fired before the camera renders the scene.
 *
 * @ignore
 */
export const EVENT_PRERENDER = 'prerender';

/**
 * Name of event fired after the camera renders the scene.
 *
 * @ignore
 */
export const EVENT_POSTRENDER = 'postrender';

/**
 * Name of event fired before a layer is rendered by a camera.
 *
 * @ignore
 */
export const EVENT_PRERENDER_LAYER = 'prerender:layer';

/**
 * Name of event fired after a layer is rendered by a camera.
 *
 * @ignore
 */
export const EVENT_POSTRENDER_LAYER = 'postrender:layer';

/**
 * Name of event fired before visibility culling is performed for the camera.
 *
 * @ignore
 */
export const EVENT_PRECULL = 'precull';

/**
 * Name of event after visibility culling is performed for the camera.
 *
 * @ignore
 */
export const EVENT_POSTCULL = 'postcull';

/**
 * Name of event after the engine has finished culling all cameras.
 *
 * @ignore
 */
export const EVENT_CULL_END = 'cull:end';

/** @ignore */
export const GSPLAT_FORWARD = 1;

/** @ignore */
export const GSPLAT_SHADOW = 2;

/** @ignore */
export const SHADOWCAMERA_NAME = 'pcShadowCamera';

/**
 * Work buffer is updated only when needed (transform, format, LOD changes, new gsplat etc).
 *
 * @type {number}
 * @category Graphics
 */
export const WORKBUFFER_UPDATE_AUTO = 0;

/**
 * Work buffer is updated once on the next frame, then automatically switches to
 * {@link WORKBUFFER_UPDATE_AUTO}.
 *
 * @type {number}
 * @category Graphics
 */
export const WORKBUFFER_UPDATE_ONCE = 1;

/**
 * Work buffer is updated every frame. Useful for custom shader code via
 * {@link GSplatComponent#setWorkBufferModifier} that depends on time or animated uniforms.
 *
 * @type {number}
 * @category Graphics
 */
export const WORKBUFFER_UPDATE_ALWAYS = 2;

/**
 * Stream texture is stored at resource level, shared across all component instances.
 *
 * @type {number}
 * @category Graphics
 */
export const GSPLAT_STREAM_RESOURCE = 0;

/**
 * Stream texture is stored per gsplat component instance.
 *
 * @type {number}
 * @category Graphics
 */
export const GSPLAT_STREAM_INSTANCE = 1;

/**
 * Large work buffer data format with full precision. Uses RGBA16F color, float16
 * rotation and float16 scale. 32 bytes per splat.
 *
 * @type {string}
 * @category Graphics
 */
export const GSPLATDATA_LARGE = 'large';

/**
 * Compact work buffer data format optimized for reduced memory and bandwidth. Uses 11+11+10 bit
 * RGB color, half-angle quaternion rotation and log-encoded scale. 20 bytes per splat.
 *
 * @type {string}
 * @category Graphics
 */
export const GSPLATDATA_COMPACT = 'compact';

/**
 * Automatically selects the best rendering pipeline for the current platform.
 *
 * @type {number}
 * @category Graphics
 */
export const GSPLAT_RENDERER_AUTO = 0;

/**
 * Rasterization-based rendering with CPU-side sorting.
 *
 * @type {number}
 * @category Graphics
 */
export const GSPLAT_RENDERER_RASTER_CPU_SORT = 1;

/**
 * Rasterization-based rendering with GPU-side culling and sorting. WebGPU only.
 *
 * @type {number}
 * @category Graphics
 */
export const GSPLAT_RENDERER_RASTER_GPU_SORT = 2;

// deprecated
export const GSPLAT_RENDERER_COMPUTE = 3;

/**
 * The splat budget is a target: LOD detail is raised until {@link GSplatParams#splatBudget} is
 * used up, wherever the camera is. The LOD distances of each GSplat still shape how detail falls
 * off with distance and how it divides between GSplats, but not how much of it there is. The
 * default.
 *
 * @category Graphics
 */
export const GSPLAT_BUDGET_TARGET = 'target';

/**
 * The splat budget is a limit: the LOD distances of each GSplat decide the detail, and
 * {@link GSplatParams#splatBudget} only lowers it when they would ask for more splats than it
 * allows. A distant GSplat uses only the few splats its distance calls for, leaving the rest of
 * the budget unused.
 *
 * @category Graphics
 */
export const GSPLAT_BUDGET_LIMIT = 'limit';

// deprecated
export const GSPLAT_LODMODE_ERROR = 'error';
export const GSPLAT_LODMODE_DISTANCE = 'distance';

/**
 * No debug rendering for Gaussian splats. Normal rendering mode.
 *
 * @type {number}
 * @category Graphics
 */
export const GSPLAT_DEBUG_NONE = 0;

/**
 * Debug rendering that colorizes Gaussian splats by their selected LOD level.
 *
 * @type {number}
 * @category Graphics
 */
export const GSPLAT_DEBUG_LOD = 1;

/**
 * Debug rendering that assigns a random color per spherical harmonics update pass,
 * visualizing when SH color updates occur.
 *
 * @type {number}
 * @category Graphics
 */
export const GSPLAT_DEBUG_SH_UPDATE = 2;

// deprecated
export const GSPLAT_DEBUG_HEATMAP = 3;

/**
 * Debug rendering that draws world-space AABBs for each GSplat, colorized by LOD.
 *
 * @type {number}
 * @category Graphics
 */
export const GSPLAT_DEBUG_AABBS = 4;

/**
 * Debug rendering that draws world-space AABBs for the octree nodes streamed GSplats currently
 * render, colorized by their LOD, and in gray the nodes still loading for the current view.
 *
 * @type {number}
 * @category Graphics
 */
export const GSPLAT_DEBUG_NODE_AABBS = 5;

/**
 * Automatically selects the best radix sort backend for the current WebGPU device:
 * OneSweep on supported hardware (NVIDIA), the portable backend elsewhere. See
 * `ComputeRadixSort`.
 *
 * @type {number}
 * @ignore
 */
export const RADIX_SORT_AUTO = 0;

/**
 * Portable radix sort backend. Runs on every WebGPU device (no subgroup
 * intrinsics required) and is chosen by {@link RADIX_SORT_AUTO} when no
 * faster hardware-specific backend is available. See `ComputeRadixSort`.
 *
 * @type {number}
 * @ignore
 */
export const RADIX_SORT_PORTABLE = 1;

/**
 * Single-sweep 8-bit radix sort (OneSweep). Requires subgroup support, 32-lane
 * subgroups, and forward-thread-progress guarantees — currently enabled only on
 * NVIDIA. See `ComputeRadixSort`.
 *
 * @type {number}
 * @ignore
 */
export const RADIX_SORT_ONESWEEP = 2;

/**
 * The name of the scene depth texture - a scene texture storing the linear depth of the scene,
 * rendered by the scene pass alongside the scene color. See
 * {@link CameraShaderParams#sceneTextures}.
 *
 * @type {string}
 * @ignore
 */
export const SCENETEXTURE_DEPTH = 'depth';

/**
 * The uniform each scene texture is published under by the render pass which rendered it. Note that
 * the depth uses the same uniform as the depth prepass, as those are two producers of the same thing,
 * and the consumers sample whichever of them ran later in the frame.
 *
 * @type {Object<string, string>}
 * @ignore
 */
export const sceneTextureUniformNames = {
    [SCENETEXTURE_DEPTH]: SceneDepthMapHandle.uniformName
};

/**
 * The uniforms a mesh instance publishes its own lightmaps under, the color lightmap first and the
 * directional one second, matching the order of the lightmapper's bake passes. The color one is
 * deliberately not `texture_lightMap`, the uniform of a lightmap assigned to a material, so that a
 * mesh instance keeping a lightmap of its own leaves the material's lightmap alone. A mesh instance
 * lightmap takes priority when both are present.
 *
 * @type {string[]}
 * @ignore
 */
export const instanceLightmapUniformNames = ['instance_lightMap', 'texture_dirLightMap'];
