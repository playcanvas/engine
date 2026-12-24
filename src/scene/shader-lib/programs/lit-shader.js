import {
    SEMANTIC_ATTR8, SEMANTIC_ATTR9, SEMANTIC_ATTR12, SEMANTIC_ATTR11, SEMANTIC_ATTR14, SEMANTIC_ATTR15,
    SEMANTIC_BLENDINDICES, SEMANTIC_BLENDWEIGHT, SEMANTIC_COLOR, SEMANTIC_NORMAL, SEMANTIC_POSITION, SEMANTIC_TANGENT,
    SEMANTIC_TEXCOORD0, SEMANTIC_TEXCOORD1, SEMANTIC_TEXCOORD2, SEMANTIC_TEXCOORD3,
    SEMANTIC_TEXCOORD4, SEMANTIC_TEXCOORD5, SEMANTIC_TEXCOORD6, SEMANTIC_TEXCOORD7,
    SHADERLANGUAGE_GLSL,
    SHADERLANGUAGE_WGSL,
    primitiveGlslToWgslTypeMap,
    semanticToLocation
} from '../../../platform/graphics/constants.js';
import {
    LIGHTSHAPE_PUNCTUAL, LIGHTSHAPE_RECT, LIGHTSHAPE_DISK, LIGHTSHAPE_SPHERE,
    LIGHTTYPE_DIRECTIONAL, LIGHTTYPE_OMNI, LIGHTTYPE_SPOT,
    SHADER_PICK,
    SPRITE_RENDERMODE_SLICED, SPRITE_RENDERMODE_TILED, shadowTypeInfo, SHADER_PREPASS,
    lightTypeNames, lightShapeNames, spriteRenderModeNames, blendNames, lightFalloffNames,
    cubemaProjectionNames, specularOcclusionNames, reflectionSrcNames, ambientSrcNames,
    ditherNames, DITHER_NONE,
    AMBIENTSRC_SKY, REFLECTIONSRC_NONE
} from '../../constants.js';
import { ChunkUtils } from '../chunk-utils.js';
import { ShaderPass } from '../../shader-pass.js';
import { validateUserChunks } from '../chunk-validation.js';
import { Debug } from '../../../core/debug.js';
import { ShaderChunks } from '../shader-chunks.js';
import { ENVIRONMENT_SKY_PREFIX, MATERIAL_SKY_PREFIX } from '../../sky/sky.js';
import { FEATURE_AREA_LIGHTS, FEATURE_LIGHTS, FEATURE_LOCAL_SHADOWS, hasFeature } from '../../features/constants.js';

/**
 * @import { GraphicsDevice } from '../../../platform/graphics/graphics-device.js'
 * @import { LitShaderOptions } from './lit-shader-options.js'
 * @import { Sky } from '../../sky/sky.js'
 */

const builtinAttributes = {
    vertex_normal: SEMANTIC_NORMAL,
    vertex_tangent: SEMANTIC_TANGENT,
    vertex_texCoord0: SEMANTIC_TEXCOORD0,
    vertex_texCoord1: SEMANTIC_TEXCOORD1,
    vertex_texCoord2: SEMANTIC_TEXCOORD2,
    vertex_texCoord3: SEMANTIC_TEXCOORD3,
    vertex_texCoord4: SEMANTIC_TEXCOORD4,
    vertex_texCoord5: SEMANTIC_TEXCOORD5,
    vertex_texCoord6: SEMANTIC_TEXCOORD6,
    vertex_texCoord7: SEMANTIC_TEXCOORD7,
    vertex_color: SEMANTIC_COLOR,
    vertex_boneWeights: SEMANTIC_BLENDWEIGHT,
    vertex_boneIndices: SEMANTIC_BLENDINDICES
};

class LitShader {
    /**
     * Shader code representing varyings.
     */
    varyingsCode = '';

    /**
     * The graphics device.
     *
     * @type {GraphicsDevice}
     */
    device;

    /**
     * The lit options.
     *
     * @type {LitShaderOptions}
     */
    options;

    /**
     * The shader language, {@link SHADERLANGUAGE_GLSL} or {@link SHADERLANGUAGE_WGSL}.
     *
     * @type {string}
     */
    shaderLanguage;

    /**
     * The vertex shader defines needed for the shader compilation.
     *
     * @type {Map<string, string|number|boolean>}
     */
    vDefines = new Map();

    /**
     * The fragment shader defines needed for the shader compilation.
     *
     * @type {Map<string, string|number|boolean>}
     */
    fDefines = new Map();

    /**
     * The vertex and fragment shader includes needed for the shader compilation.
     *
     * @type {Map<string, string>}
     */
    includes = new Map();

    /**
     * The shader chunks to use for the shader generation.
     *
     * @type {Map<string, string>}
     */
    chunks = null;

    /**
     * @param {GraphicsDevice} device - The graphics device.
     * @param {LitShaderOptions} options - The lit options.
     */
    constructor(device, options) {
        this.device = device;
        this.options = options;

        // shader language - the device's own language. User chunk overrides are only used in the
        // language they are provided in
        const userChunks = options.shaderChunks;
        this.shaderLanguage = device.shaderLanguage;

        // resolve custom chunk attributes
        this.attributes = {
            vertex_position: SEMANTIC_POSITION
        };

        if (options.userAttributes) {
            for (const [semantic, name] of Object.entries(options.userAttributes)) {
                this.attributes[name] = semantic;
            }
        }

        // start with the default engine chunks
        const engineChunks = ShaderChunks.get(device, this.shaderLanguage);
        this.chunks = new Map(engineChunks);

        // optionally add user chunks
        if (userChunks) {
            const userChunkMap = this.shaderLanguage === SHADERLANGUAGE_GLSL ? userChunks.glsl : userChunks.wgsl;

            Debug.call(() => {
                validateUserChunks(userChunkMap, userChunks.version);
            });

            userChunkMap.forEach((chunk, chunkName) => {

                // extract attribute names from the used chunk. An empty chunk is valid - it is how a
                // chunk gets blanked out - so only a missing one is a mistake
                Debug.assert(typeof chunk === 'string', `Shader chunk [${chunkName}] is not a string.`);
                for (const a in builtinAttributes) {
                    if (builtinAttributes.hasOwnProperty(a) && chunk.indexOf(a) >= 0) {
                        this.attributes[a] = builtinAttributes[a];
                    }
                }

                // add user chunk
                this.chunks.set(chunkName, chunk);
            });
        }

        this.shaderPassInfo = ShaderPass.get(this.device).getByIndex(options.pass);
        this.shadowPass = this.shaderPassInfo.isShadow;

        this.lighting = (options.lights.length > 0) || options.dirLightMapEnabled || options.clusteredLightingEnabled;
        Debug.assert(!this.lighting || hasFeature(device, FEATURE_LIGHTS), 'Lights, and lightmaps baked with the direction of lights, need featureLights, listed in AppOptions#features.');
        this.reflections = options.reflectionSource !== REFLECTIONSRC_NONE;
        this.needsNormal =
            this.lighting ||
            this.reflections ||
            options.useRefraction ||
            options.useSpecular ||
            options.ambientSH ||
            options.ambientSource === AMBIENTSRC_SKY ||
            options.useHeights ||
            options.enableGGXSpecular ||
            (options.clusteredLightingEnabled && !this.shadowPass) ||
            options.useClearCoatNormals;
        this.needsNormal = this.needsNormal && !this.shadowPass;
        this.needsSceneColor = options.useDynamicRefraction;
        this.needsScreenSize = options.useDynamicRefraction;
        this.needsTransforms = options.useDynamicRefraction;

        // generated by vshader
        this.vshader = null;

        // generated by fshader
        this.fshader = null;
    }

    /**
     * Helper function to define a value in the fragment shader.
     *
     * @param {boolean} condition - The define is added if the condition is true.
     * @param {string} name - The define name.
     * @param {string} [value] - The define value.
     */
    fDefineSet(condition, name, value = '') {
        if (condition) {
            this.fDefines.set(name, value);
        }
    }

    /**
     * Helper function to define a value in both the vertex and fragment shaders. This is used for
     * object / mesh level defines (derived from {@link MeshInstance} shader defines), which describe
     * properties of the rendered mesh and so are made available to both shader stages.
     *
     * @param {boolean} condition - The define is added if the condition is true.
     * @param {string} name - The define name.
     * @param {string|boolean} [value] - The define value.
     */
    sharedDefineSet(condition, name, value = '') {
        if (condition) {
            this.vDefines.set(name, value);
            this.fDefines.set(name, value);
        }
    }

    /**
     * The function generates defines for the lit vertex shader, and handles required attributes and
     * varyings. The source code of the shader is supplied by litMainVS chunk. This vertex shader is
     * used for all render passes.
     *
     * @param {any} useUv - Info about used UVs.
     * @param {any} useUnmodifiedUv - Info about used unmodified UVs.
     * @param {any} mapTransforms - Info about used texture transforms.
     */
    generateVertexShader(useUv, useUnmodifiedUv, mapTransforms) {

        const { options, vDefines, attributes } = this;

        // varyings
        const varyings = new Map();
        varyings.set('vPositionW', 'vec3');

        if (options.nineSlicedMode === SPRITE_RENDERMODE_SLICED || options.nineSlicedMode === SPRITE_RENDERMODE_TILED) {
            vDefines.set('NINESLICED', true);
        }

        if (this.options.linearDepth) {
            vDefines.set('LINEAR_DEPTH', true);
            varyings.set('vLinearDepth', 'float');
        }

        // dynamic refraction, evaluated by the forward pass, scales the refraction by the scale of
        // the model matrix
        if (options.useRefraction && options.useDynamicRefraction && this.shaderPassInfo.isForward) {
            vDefines.set('LIT_DYNAMIC_REFRACTION', true);
            varyings.set('vModelScale', 'vec3');
        }

        // opacity dithering, which uses a per-mesh value derived from the model matrix to offset the
        // dither pattern, so that overlapping meshes do not all discard the same pixels
        const ditherMode = this.shaderPassInfo.isForward ? options.opacityDither : options.opacityShadowDither;
        if (ditherMode !== DITHER_NONE) {
            this.sharedDefineSet(true, 'LIT_DITHER_ID', true);
            varyings.set('vDitherId', 'float');
        }

        if (this.needsNormal) vDefines.set('NORMALS', true);

        if (this.options.useInstancing) {

            // only attach these if the default instancing chunk is used, otherwise it is expected
            // for the user to provide required attributes using material.setAttribute
            const languageChunks = ShaderChunks.get(this.device, this.shaderLanguage);
            if (this.chunks.get('transformInstancingVS') === languageChunks.get('transformInstancingVS')) {
                attributes.instance_line1 = SEMANTIC_ATTR11;
                attributes.instance_line2 = SEMANTIC_ATTR12;
                attributes.instance_line3 = SEMANTIC_ATTR14;
                attributes.instance_line4 = SEMANTIC_ATTR15;
            }
        }

        if (this.needsNormal) {
            attributes.vertex_normal = SEMANTIC_NORMAL;
            varyings.set('vNormalW', 'vec3');

            if (options.hasTangents && (options.useHeights || options.useNormals || options.useClearCoatNormals || options.enableGGXSpecular)) {

                vDefines.set('TANGENTS', true);
                attributes.vertex_tangent = SEMANTIC_TANGENT;
                varyings.set('vTangentW', 'vec3');
                varyings.set('vBinormalW', 'vec3');

            } else if (options.enableGGXSpecular) {

                vDefines.set('GGX_SPECULAR', true);
                varyings.set('vObjectSpaceUpW', 'vec3');
            }
        }

        // uv sets 0 and 1 have dedicated chunks (uv0VS handles nine-slicing), the additional sets
        // are expanded by looped includes indexed through the UV_SET defines
        let numUvSets = 0;
        let numUvVaryings = 0;
        for (let i = 0; i < useUv.length; i++) {
            if (useUv[i]) {
                vDefines.set(`UV${i}`, true);
                attributes[`vertex_texCoord${i}`] = `TEXCOORD${i}`;
                if (i >= 2) {
                    vDefines.set(`{UV_SET_${numUvSets++}}`, i);
                }
            }
            if (useUnmodifiedUv[i]) {
                vDefines.set(`UV${i}_UNMODIFIED`, true);
                varyings.set(`vUv${i}`, 'vec2');
                if (i >= 2) {
                    vDefines.set(`{UV_VARYING_SET_${numUvVaryings++}}`, i);
                }
            }
        }

        // number of additional uv sets, these drive the looped includes
        vDefines.set('UV_SET_COUNT', numUvSets);
        vDefines.set('UV_VARYING_SET_COUNT', numUvVaryings);

        // prepare defines for texture transforms
        let numTransforms = 0;
        const transformDone = new Set();
        mapTransforms.forEach((mapTransform) => {

            const { id, uv, name } = mapTransform;
            const checkId = id + uv * 100; // make sure each UV set is transformed by each unique transform only once

            if (!transformDone.has(checkId)) {
                transformDone.add(checkId);

                // register the varying
                varyings.set(`vUV${uv}_${id}`, 'vec2');

                // defines used by the included chunks
                const varName = `texture_${name}MapTransform`;
                vDefines.set(`{TRANSFORM_NAME_${numTransforms}}`, varName);
                vDefines.set(`{TRANSFORM_UV_${numTransforms}}`, uv);
                vDefines.set(`{TRANSFORM_ID_${numTransforms}}`, id);

                numTransforms++;
            }
        });

        // number of transforms, this drives the looped includes
        vDefines.set('UV_TRANSFORMS_COUNT', numTransforms);

        if (options.vertexColors) {
            attributes.vertex_color = SEMANTIC_COLOR;
            vDefines.set('VERTEX_COLOR', true);
            varyings.set('vVertexColor', 'vec4');
            if (options.useVertexColorGamma) {
                vDefines.set('STD_VERTEX_COLOR_GAMMA', '');
            }
        }

        if (options.useMsdf && options.msdfTextAttribute) {
            attributes.vertex_outlineParameters = SEMANTIC_ATTR8;
            attributes.vertex_shadowParameters = SEMANTIC_ATTR9;
            vDefines.set('MSDF', true);
        }

        // morphing - object level define, exposed to both vertex and fragment shaders
        if (options.useMorphPosition || options.useMorphNormal) {

            this.sharedDefineSet(true, 'MORPHING', true);
            this.sharedDefineSet(options.useMorphTextureBasedInt, 'MORPHING_INT', true);
            this.sharedDefineSet(options.useMorphPosition, 'MORPHING_POSITION', true);
            this.sharedDefineSet(options.useMorphNormal, 'MORPHING_NORMAL', true);

            // vertex ids attributes
            attributes.morph_vertex_id = SEMANTIC_ATTR15;
        }

        if (options.skin) {

            attributes.vertex_boneIndices = SEMANTIC_BLENDINDICES;

            // skinning / batching - object level define, exposed to both vertex and fragment shaders
            if (options.batch) {
                this.sharedDefineSet(true, 'BATCH', true);
            } else {
                attributes.vertex_boneWeights = SEMANTIC_BLENDWEIGHT;
                this.sharedDefineSet(true, 'SKIN', true);
            }
        }

        // attribute locations are fixed per semantic, so two attributes on one location cannot share
        // a shader. UV sets 6 and 7 sit on the locations of the default instancing format and UV
        // sets 3 and 4 on those of the MSDF text attributes.
        Debug.call(() => {
            const used = new Map();
            for (const name in attributes) {
                const location = semanticToLocation[attributes[name]];
                Debug.assert(!used.has(location),
                    `Vertex attributes ${used.get(location)} and ${name} both use attribute location ${location} and cannot be combined in one shader. UV sets 6 and 7 share their locations with the default instancing vertex format, UV sets 3 and 4 with the MSDF text attributes - use a custom instancing vertex format or a different UV set.`);
                used.set(location, name);
            }
        });

        // object level defines, exposed to both vertex and fragment shaders
        this.sharedDefineSet(options.useInstancing, 'INSTANCING', true);
        this.sharedDefineSet(options.screenSpace, 'SCREENSPACE', true);

        // vertex transform only define
        if (options.pixelSnap) vDefines.set('PIXELSNAP', true);

        // generate varyings code
        varyings.forEach((type, name) => {
            this.varyingsCode += `#define VARYING_${name.toUpperCase()}\n`;
            this.varyingsCode += this.shaderLanguage === SHADERLANGUAGE_WGSL ?
                `varying ${name}: ${primitiveGlslToWgslTypeMap.get(type)};\n` :
                `varying ${type} ${name};\n`;
        });

        // varyings code exposed as an include
        this.includes.set('varyingsVS', this.varyingsCode);
        this.includes.set('varyingsPS', this.varyingsCode);

        this.vshader = `
            #include "litMainVS"
        `;
    }

    /**
     * Generate defines for lighting environment as well as individual lights.
     *
     * @param {boolean} hasAreaLights - Whether any of the lights are area lights.
     * @param {boolean} clusteredLightingEnabled - Whether clustered lighting is enabled.
     */
    _setupLightingDefines(hasAreaLights, clusteredLightingEnabled) {

        const fDefines = this.fDefines;
        const options = this.options;

        this.fDefines.set('LIGHT_COUNT', options.lights.length);
        if (hasAreaLights) fDefines.set('AREA_LIGHTS', true);

        // clustered lights defines
        if (clusteredLightingEnabled && this.lighting) {
            fDefines.set('LIT_CLUSTERED_LIGHTS', true);
            if (options.clusteredLightingCookiesEnabled) fDefines.set('CLUSTER_COOKIES', true);
            if (options.clusteredLightingAreaLightsEnabled) {
                fDefines.set('CLUSTER_AREALIGHTS', true);

                // only the code of the area light shapes enabled in the LightingParams
                const shapes = options.clusteredLightingAreaLightShapes;
                if (shapes & (1 << LIGHTSHAPE_RECT)) fDefines.set('CLUSTER_AREALIGHT_RECT', true);
                if (shapes & (1 << LIGHTSHAPE_DISK)) fDefines.set('CLUSTER_AREALIGHT_DISK', true);
                if (shapes & (1 << LIGHTSHAPE_SPHERE)) fDefines.set('CLUSTER_AREALIGHT_SPHERE', true);
            }
            if (options.lightMaskDynamic) fDefines.set('CLUSTER_MESH_DYNAMIC_LIGHTS', true);

            // shadows
            if (options.clusteredLightingShadowsEnabled && !options.noShadow) {
                Debug.assert(hasFeature(this.device, FEATURE_LOCAL_SHADOWS), 'Clustered lighting with shadows needs featureLocalShadows, listed in AppOptions#features, or scene.lighting.shadowsEnabled set to false.');
                const clusteredShadowInfo = shadowTypeInfo.get(options.clusteredLightingShadowType);
                fDefines.set('CLUSTER_SHADOWS', true);
                fDefines.set(`SHADOW_KIND_${clusteredShadowInfo.kind}`, true);
                fDefines.set(`CLUSTER_SHADOW_TYPE_${clusteredShadowInfo.kind}`, true);
            }
        }

        // generate defines for all non-clustered lights. options.lights is indexed by light slot
        // and is sparse: a slot reserved by a light this mask does not select is a hole, and gets
        // no defines, so the `#if defined(LIGHT<N>)` in the repeated light chunks compiles that
        // slot out of both the declarations and the lighting code.
        for (let i = 0; i < options.lights.length; i++) {
            const light = options.lights[i];
            if (!light) continue;

            const lightType = light._type;

            // when clustered lighting is enabled, skip non-directional lights
            if (clusteredLightingEnabled && lightType !== LIGHTTYPE_DIRECTIONAL) {
                continue;
            }

            const lightShape = (hasAreaLights && light._shape) ? light._shape : LIGHTSHAPE_PUNCTUAL;
            const shadowType = light._shadowType;
            const castShadow = light.castShadows && !options.noShadow;
            const shadowInfo = shadowTypeInfo.get(shadowType);
            Debug.assert(shadowInfo);

            // per light defines
            fDefines.set(`LIGHT${i}`, true);
            fDefines.set(`LIGHT${i}TYPE`, `${lightTypeNames[lightType]}`);
            fDefines.set(`LIGHT${i}SHADOWTYPE`, `${shadowInfo.name}`);
            fDefines.set(`LIGHT${i}SHAPE`, `${lightShapeNames[lightShape]}`);
            fDefines.set(`LIGHT${i}FALLOFF`, `${lightFalloffNames[light._falloffMode]}`);
            if (light.affectSpecularity) fDefines.set(`LIGHT${i}AFFECT_SPECULARITY`, true);

            if (light._cookie) {
                if (lightType === LIGHTTYPE_SPOT && !light._cookie._cubemap ||
                    lightType === LIGHTTYPE_OMNI && light._cookie._cubemap) {
                    fDefines.set(`LIGHT${i}COOKIE`, true);
                    fDefines.set(`{LIGHT${i}COOKIE_CHANNEL}`, light._cookieChannel);
                    if (lightType === LIGHTTYPE_SPOT) {
                        if (light._cookieTransform) fDefines.set(`LIGHT${i}COOKIE_TRANSFORM`, true);
                        if (light._cookieFalloff) fDefines.set(`LIGHT${i}COOKIE_FALLOFF`, true);
                    }
                }
            }

            if (castShadow) {
                fDefines.set(`LIGHT${i}CASTSHADOW`, true);
                if (shadowInfo.pcf) fDefines.set(`LIGHT${i}SHADOW_PCF`, true);

                // shadow addressing defines, used by lightFunctionShadowPS
                if (lightType === LIGHTTYPE_DIRECTIONAL) {
                    fDefines.set(`LIGHT${i}_SHADOW_SAMPLE_ORTHO`, true);
                    if (light.usesCascadeBlend) fDefines.set(`LIGHT${i}_SHADOW_CASCADE_BLEND`, true);
                    if (light.shadowCascadeCount > 1) fDefines.set(`LIGHT${i}_SHADOW_CASCADES`, true);
                }
                if (shadowInfo.pcf || shadowInfo.pcss || this.device.isWebGPU) fDefines.set(`LIGHT${i}_SHADOW_SAMPLE_SOURCE_ZBUFFER`, true);
                if (lightType === LIGHTTYPE_OMNI) fDefines.set(`LIGHT${i}_SHADOW_SAMPLE_POINT`, true);
            }

            // global lighting defines
            if (castShadow) {
                fDefines.set(`SHADOW_KIND_${shadowInfo.kind}`, true);
                if (lightType === LIGHTTYPE_DIRECTIONAL) fDefines.set('SHADOW_DIRECTIONAL', true);

                // directional and local lights use different PCSS code, which is included separately
                if (light._isPcss) {
                    fDefines.set(lightType === LIGHTTYPE_DIRECTIONAL ? 'SHADOW_KIND_PCSS_DIRECTIONAL' : 'SHADOW_KIND_PCSS_LOCAL', true);
                }
            }
        }
    }

    prepareForwardPass(lightingUv) {
        const { options } = this;

        // area lights are used when clustered area lights are enabled or any lights have area shape
        const clusteredAreaLights = options.clusteredLightingEnabled && options.clusteredLightingAreaLightsEnabled;
        const hasAreaLights = clusteredAreaLights || options.lights.some((light) => {
            return light._shape && light._shape !== LIGHTSHAPE_PUNCTUAL;
        });
        Debug.assert(!hasAreaLights || hasFeature(this.device, FEATURE_AREA_LIGHTS), 'Area lights need featureAreaLights, listed in AppOptions#features, or scene.lighting.areaLightsEnabled set to false.');
        const addAmbient = !options.lightMapEnabled || options.lightMapWithoutAmbient;
        // parallax mapping transforms the view direction to tangent space, so it needs the TBN matrix
        // as well
        const hasTBN = this.needsNormal && (options.useNormals || options.useClearCoatNormals || options.useHeights || options.enableGGXSpecular);

        if (options.useSpecular) {
            this.fDefineSet(true, 'LIT_SPECULAR');
            this.fDefineSet(this.reflections, 'LIT_REFLECTIONS');
            this.fDefineSet(options.useClearCoat, 'LIT_CLEARCOAT');
            this.fDefineSet(options.useSheen, 'LIT_SHEEN');
            this.fDefineSet(options.useIridescence, 'LIT_IRIDESCENCE');
        }
        this.fDefineSet((this.lighting && options.useSpecular) || this.reflections, 'LIT_SPECULAR_OR_REFLECTION');
        this.fDefineSet(this.needsSceneColor, 'LIT_SCENE_COLOR');
        this.fDefineSet(this.needsScreenSize, 'LIT_SCREEN_SIZE');
        this.fDefineSet(this.needsTransforms, 'LIT_TRANSFORMS');
        this.fDefineSet(this.needsNormal, 'LIT_NEEDS_NORMAL');
        this.fDefineSet(this.lighting, 'LIT_LIGHTING');
        this.fDefineSet(options.useMetalness, 'LIT_METALNESS');
        this.fDefineSet(options.enableGGXSpecular, 'LIT_GGX_SPECULAR');
        this.fDefineSet(options.useAnisotropy, 'LIT_ANISOTROPY');
        this.fDefineSet(options.useSpecularityFactor, 'LIT_SPECULARITY_FACTOR');
        this.fDefineSet(options.useSceneReflections, 'LIT_SCENE_REFLECTIONS');
        this.fDefineSet(options.useSceneAmbient, 'LIT_SCENE_AMBIENT');
        this.fDefineSet(options.reflectionSky && !options.useSceneReflections, 'LIT_MATERIAL_REFLECTIONS');
        this.fDefineSet(options.ambientSky && !options.useSceneAmbient, 'LIT_MATERIAL_AMBIENT');
        this.fDefineSet(options.occludeSpecularFloat, 'LIT_OCCLUDE_SPECULAR_FLOAT');
        this.fDefineSet(options.separateAmbient, 'LIT_SEPARATE_AMBIENT');
        this.fDefineSet(options.lightMapEnabled, 'LIT_LIGHTMAP');
        this.fDefineSet(options.dirLightMapEnabled, 'LIT_DIR_LIGHTMAP');
        this.fDefineSet(options.clusteredLightingShadowsEnabled, 'LIT_CLUSTERED_SHADOWS');
        this.fDefineSet(options.clusteredLightingAreaLightsEnabled, 'LIT_CLUSTERED_AREA_LIGHTS');
        this.fDefineSet(hasTBN, 'LIT_TBN');
        this.fDefineSet(addAmbient, 'LIT_ADD_AMBIENT');
        this.fDefineSet(options.hasTangents, 'LIT_TANGENTS');
        this.fDefineSet(options.useNormals, 'LIT_USE_NORMALS');
        this.fDefineSet(options.useClearCoatNormals, 'LIT_USE_CLEARCOAT_NORMALS');
        this.fDefineSet(options.useRefraction, 'LIT_REFRACTION');
        this.fDefineSet(options.useDynamicRefraction, 'LIT_DYNAMIC_REFRACTION');
        this.fDefineSet(options.dispersion, 'LIT_DISPERSION');
        this.fDefineSet(options.useDiffuseTransmission, 'LIT_DIFFUSE_TRANSMISSION');
        this.fDefineSet(options.useHeights, 'LIT_HEIGHTS');
        this.fDefineSet(options.opacityFadesSpecular, 'LIT_OPACITY_FADES_SPECULAR');
        this.fDefineSet(options.alphaToCoverage, 'LIT_ALPHA_TO_COVERAGE');
        this.fDefineSet(options.alphaTest, 'LIT_ALPHA_TEST');
        this.fDefineSet(options.useMsdf, 'LIT_MSDF');
        this.fDefineSet(options.ssao, 'LIT_SSAO');
        this.fDefineSet(options.useAo, 'LIT_AO');
        this.fDefineSet(options.msdfTextAttribute, 'LIT_MSDF_TEXT_ATTRIBUTE');
        this.fDefineSet(options.shadowCatcher, 'LIT_SHADOW_CATCHER');
        this.fDefineSet(true, 'LIT_NONE_SLICE_MODE', spriteRenderModeNames[options.nineSlicedMode]);
        this.fDefineSet(true, 'LIT_BLEND_TYPE', blendNames[options.blendType]);
        this.fDefineSet(true, 'LIT_CUBEMAP_PROJECTION', cubemaProjectionNames[options.cubeMapProjection]);
        this.fDefineSet(options.useEnvironmentBox, 'LIT_ENVIRONMENT_BOX');
        this.fDefineSet(options.useEnvironmentBox, '{ENVIRONMENT_BOX}', options.useSceneReflections ? 'environmentBox' : 'material_environmentBox');
        this.fDefineSet(true, 'LIT_OCCLUDE_SPECULAR', specularOcclusionNames[options.occludeSpecular]);
        this.fDefineSet(true, 'LIT_REFLECTION_SOURCE', reflectionSrcNames[options.reflectionSource]);
        this.fDefineSet(true, 'LIT_AMBIENT_SOURCE', ambientSrcNames[options.ambientSource]);

        // injection defines
        this.fDefineSet(true, '{lightingUv}', lightingUv ?? ''); // example: vUV0_1
        this.fDefineSet(true, '{reflectionDecode}', ChunkUtils.decodeFunc(options.reflectionEncoding));

        // a cubemap reflected alone is owned by the scene or by the material, under different uniform names
        this.fDefineSet(true, '{LIT_ENV_CUBEMAP}', options.useSceneReflections ? 'scene_skybox' : 'texture_cubeMap');

        this._setupSkies();

        // lighting defines
        this._setupLightingDefines(hasAreaLights, options.clusteredLightingEnabled);
    }

    /**
     * Adds the chunks of the skies providing the reflections and the ambient light: the sky of the
     * scene environment, with its values under the names the renderer sets, the own sky of the
     * material, with its values set by the material, or one for each.
     */
    _setupSkies() {
        const { reflectionSky, ambientSky, useSceneReflections, useSceneAmbient } = this.options;
        const sky = reflectionSky ?? ambientSky;
        if (!sky) {
            return;
        }

        const useScene = reflectionSky ? useSceneReflections : useSceneAmbient;
        this.chunks.set('environmentSkyPS', this._addSky(sky));
        this.fDefineSet(true, 'LIT_ENVIRONMENT_SKY');
        this.fDefineSet(true, 'SKY_LIGHTING');
        this.fDefineSet(true, '{SKY}', useScene ? ENVIRONMENT_SKY_PREFIX : MATERIAL_SKY_PREFIX);
        this.fDefineSet(true, '{skyAmbient}', 'skyAmbient');

        // each environment has one sky, so these are two skies when they are of two environments. Every
        // sky defines the same functions, so those of the second one are renamed, and its prefix is
        // replaced here, as a define has one value in the whole shader
        if (reflectionSky && ambientSky && useSceneReflections !== useSceneAmbient) {
            const prefix = useSceneAmbient ? ENVIRONMENT_SKY_PREFIX : MATERIAL_SKY_PREFIX;
            this.chunks.set('ambientSkyPS', this._addSky(ambientSky)
            .replaceAll('{SKY}', prefix)
            .replace(/\bsky(Radiance|Ambient|Reflection)\b/g, `${prefix}Sky$1`));
            this.fDefineSet(true, 'LIT_AMBIENT_SKY');
            this.fDefineSet(true, '{skyAmbient}', `${prefix}SkyAmbient`);
        }
    }

    /**
     * Adds the defines of a sky, and returns its chunk.
     *
     * @param {Sky} sky - The sky.
     * @returns {string} The chunk.
     */
    _addSky(sky) {
        sky.defines.forEach((value, name) => {
            Debug.assert(!this.fDefines.has(name) || this.fDefines.get(name) === value, `Two skies lighting a material need different values of the shader define [${name}].`, sky);
            this.fDefineSet(true, name, value);
        });
        return sky.getChunk(this.device, this.shaderLanguage) ?? '';
    }

    preparePrepassPass() {
        const { options } = this;
        this.fDefineSet(options.alphaTest, 'LIT_ALPHA_TEST');
        this.fDefineSet(true, 'STD_OPACITY_DITHER', ditherNames[options.opacityShadowDither]);
    }

    prepareShadowPass() {

        // Note: LIGHT_TYPE, SHADOW_TYPE and PERSPECTIVE_DEPTH defines are generated by the
        // ShaderPassInfo of the shadow pass, and are supplied by the material options.defines

        const { options } = this;
        this.fDefineSet(options.alphaTest, 'LIT_ALPHA_TEST');
    }

    /**
     * Generates a fragment shader.
     *
     * @param {string} frontendDecl - Frontend declarations like `float dAlpha;`
     * @param {string} frontendCode - Frontend code containing `getOpacity()` etc.
     * @param {string} lightingUv - E.g. `vUv0`
     */
    generateFragmentShader(frontendDecl, frontendCode, lightingUv) {
        const options = this.options;

        // generated code is exposed as an include
        this.includes.set('frontendDeclPS', frontendDecl ?? '');
        this.includes.set('frontendCodePS', frontendCode ?? '');

        // the planes of the mesh instance clip all passes, so that what they clip neither renders,
        // casts shadows, writes depth nor gets picked. The planes of the camera are enabled by
        // the defines of the camera shader params instead, so they do not clip the shadow passes,
        // which render with the shadow camera
        this.fDefineSet(options.useClipPlanes, 'CLIP_PLANES');
        this.fDefineSet(options.useClipPlanes, 'CLIP_PLANES_MESH');

        if (options.pass === SHADER_PICK) {
            // nothing to prepare currently
        } else if (options.pass === SHADER_PREPASS) {
            this.preparePrepassPass();
        } else if (this.shadowPass) {
            this.prepareShadowPass();
        } else {
            this.prepareForwardPass(lightingUv);
        }

        this.fshader = `
            #include "litMainPS"
        `;
    }
}

export { LitShader };
