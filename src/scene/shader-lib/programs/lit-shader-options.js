import {
    BLEND_NONE, DITHER_NONE, FOG_NONE, GAMMA_NONE, LIGHTSHAPE_DISK, LIGHTSHAPE_RECT, LIGHTSHAPE_SPHERE,
    REFLECTIONSRC_NONE
} from '../../constants.js';

/**
 * @import { ShaderChunks } from '../shader-chunks.js';
 * @import { Sky } from '../../sky/sky.js';
 */

/**
 * The lit shader options determines how the lit-shader gets generated. It specifies a set of
 * parameters which triggers different fragment and vertex shader generation in the backend.
 *
 * You do not create one. The engine fills a LitShaderOptions from the material and scene state
 * each time a {@link StandardMaterial} needs a shader variant, and every distinct set of values
 * produces a distinct compiled shader. Developers rarely need to touch it: the material properties
 * such as `useFog`, `useLighting` and `useSkybox` on {@link StandardMaterial} cover the usual
 * cases, and the values here mirror them together with the scene state. It is exposed for the
 * rare case of customizing shader generation through {@link StandardMaterial#onUpdateShader}.
 *
 * @category Graphics
 */
class LitShaderOptions {
    hasTangents = false;

    /**
     * Custom shader chunks that will replace default ones.
     *
     * @type {ShaderChunks|null}
     */
    shaderChunks = null;

    // one of the SHADER_ constants
    pass = 0;

    /**
     * Enable alpha testing. See {@link Material#alphaTest}.
     */
    alphaTest = false;

    /**
     * The value of {@link Material#blendType}.
     *
     * @type {number}
     */
    blendType = BLEND_NONE;

    separateAmbient = false;

    screenSpace = false;

    skin = false;

    batch = false;

    /**
     * If hardware instancing compatible shader should be generated. Transform is read from
     * per-instance {@link VertexBuffer} instead of shader's uniforms.
     */
    useInstancing = false;

    /**
     * If morphing code should be generated to morph positions.
     */
    useMorphPosition = false;

    /**
     * If morphing code should be generated to morph normals.
     */
    useMorphNormal = false;

    useMorphTextureBasedInt = false;

    nineSlicedMode = 0;

    clusteredLightingEnabled = true;

    clusteredLightingCookiesEnabled = false;

    clusteredLightingShadowsEnabled = false;

    clusteredLightingShadowType = 0;

    clusteredLightingAreaLightsEnabled = false;

    /**
     * Bit mask (1 << shape) of the area light shapes the clustered lighting compiles code for.
     * Defaults to all shapes.
     *
     * @type {number}
     * @ignore
     */
    clusteredLightingAreaLightShapes = (1 << LIGHTSHAPE_RECT) | (1 << LIGHTSHAPE_DISK) | (1 << LIGHTSHAPE_SPHERE);

    vertexColors = false;

    useVertexColorGamma = false;

    lightMapEnabled = false;

    dirLightMapEnabled = false;

    useHeights = false;

    useNormals = false;

    useClearCoatNormals = false;

    useAo = false;

    pixelSnap = false;

    /**
     * If ambient spherical harmonics are used. Ambient SH replace prefiltered cubemap ambient on
     * certain platforms (mostly Android) for performance reasons.
     */
    ambientSH = false;

    /**
     * Apply SSAO during the lighting.
     */
    ssao = false;

    /**
     * The value of {@link StandardMaterial#occludeSpecular}.
     */
    occludeSpecular = 0;

    /**
     * Defines if {@link StandardMaterial#occludeSpecularIntensity} constant should affect specular
     * occlusion.
     */
    occludeSpecularFloat = false;

    useMsdf = false;

    msdfTextAttribute = false;

    /**
     * Enable alpha to coverage. See {@link Material#alphaToCoverage}.
     */
    alphaToCoverage = false;

    /**
     * Enable specular fade. See {@link StandardMaterial#opacityFadesSpecular}.
     */
    opacityFadesSpecular = false;

    /**
     * Enable opacity dithering. See {@link StandardMaterial#opacityDither}.
     *
     * @type {string}
     */
    opacityDither = DITHER_NONE;

    /**
     * Enable opacity shadow dithering. See {@link StandardMaterial#opacityShadowDither}.
     *
     * @type {string}
     */
    opacityShadowDither = DITHER_NONE;

    /**
     * The value of {@link StandardMaterial#cubeMapProjection}.
     */
    cubeMapProjection = 0;

    /**
     * If any specular or reflections are needed at all.
     */
    useSpecular = false;

    useSpecularityFactor = false;

    enableGGXSpecular = false;

    /**
     * If refraction is used.
     */
    useRefraction = false;

    useClearCoat = false;

    useSheen = false;

    useIridescence = false;

    /**
     * If some of the diffuse light is transmitted through the surface. See
     * {@link StandardMaterial#diffuseTransmission}.
     */
    useDiffuseTransmission = false;

    /**
     * The value of {@link StandardMaterial#useMetalness}.
     */
    useMetalness = false;

    useDynamicRefraction = false;

    dispersion = false;

    /**
     * The type of fog being applied in the shader. See {@link Scene#fog} for the list of possible
     * values.
     *
     * @type {string}
     */
    fog = FOG_NONE;

    /**
     * The type of gamma correction being applied in the shader. See
     * {@link CameraComponent#gammaCorrection} for the list of possible values.
     *
     * @type {number}
     */
    gamma = GAMMA_NONE;

    /**
     * The type of tone mapping being applied in the shader. See {@link CameraComponent#toneMapping}
     * for the list of possible values.
     */
    toneMap = -1;

    /**
     * One of REFLECTIONSRC_*** constants.
     *
     * @type {string}
     */
    reflectionSource = REFLECTIONSRC_NONE;

    reflectionEncoding = null;

    /**
     * One of AMBIENTSRC_*** constants.
     */
    ambientSource = 'constant';

    // TODO: add a test for if non skybox cubemaps have rotation (when this is supported) - for now
    // assume no non-skybox cubemap rotation

    /**
     * Skybox intensity factor.
     */
    skyboxIntensity = 1.0;

    /**
     * If the rotation of the scene environment is applied, which is whenever the environment
     * lighting comes from the scene.
     */
    useCubeMapRotation = false;

    /**
     * If the environment chunks sample the scene environment, published by the renderer as
     * `scene_envAtlas` and `scene_skybox`, instead of the textures owned by the material
     * (`texture_envAtlas`, `texture_cubeMap`).
     */
    useSceneEnv = false;

    /**
     * If the reflections of the scene environment are projected onto {@link Environment#projectionBox}.
     */
    useEnvironmentBox = false;

    /**
     * The sky lighting the material, when its reflections or its ambient light come from a sky,
     * see REFLECTIONSRC_SKY and AMBIENTSRC_SKY: the sky of the scene environment with
     * {@link useSceneEnv}, otherwise the own sky of the material. Its shader key is part of the key
     * of the options.
     *
     * @type {Sky|null}
     */
    environmentSky = null;

    lightMapWithoutAmbient = false;

    lights = [];

    noShadow = false;

    lightMaskDynamic = 0x0;

    /**
     * Object containing a map of user defined vertex attributes to attached shader semantics.
     *
     * @type {Object<string, string>}
     */
    userAttributes = {};

    /**
     * Make vLinearDepth available in the shader.
     */
    linearDepth = false;

    /**
     * Shader outputs the accumulated shadow value, used for shadow catcher materials.
     */
    shadowCatcher = false;

    /**
     * Discard the fragments the clipping planes of the mesh instance clip. See
     * {@link MeshInstance#clippingPlanes}. The clipping planes of the camera are enabled by the
     * camera, see {@link CameraComponent#clippingPlanes}.
     */
    useClipPlanes = false;
}

export { LitShaderOptions };
