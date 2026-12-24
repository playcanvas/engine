import { litChunks } from '#chunks/lit';
import { Debug } from '../../core/debug.js';
import { UNIFORMTYPE_FLOAT } from '../../platform/graphics/constants.js';
import { ShaderProcessorOptions } from '../../platform/graphics/shader-processor-options.js';
import { DITHER_NONE, SPECOCC_AO } from '../constants.js';
import { Material } from './material.js';
import { LitMaterialOptions } from './lit-material-options.js';
import { LitMaterialOptionsBuilder } from './lit-material-options-builder.js';
import { MaterialEnvironmentUpdater } from './material-environment-updater.js';
// #if _DEBUG
import { environmentReplacement, legacyLitEnvironmentProperties } from './material-environment-legacy-hints.js';
// #endif
import { getProgramLibrary } from '../shader-lib/get-program-library.js';
import { lit } from '../shader-lib/programs/lit.js';
import { ShaderUtils } from '../shader-lib/shader-utils.js';
import { addMaterialChunks } from '../shader-lib/add-material-chunks.js';
import { getViewTextures } from '../renderer/view-textures.js';

/**
 * @import { Environment } from '../sky/environment.js'
 */

const options = new LitMaterialOptions();

/**
 * LitMaterial comprises a shader chunk implementing the material "front end" (the shader program
 * providing the material surface properties like diffuse, opacity, normals etc) and a set of
 * flags which control the material "back end" (the shader program calculating the lighting,
 * shadows, reflections, fogging etc).
 *
 * The front end and back end together form a complete PBR shader.
 *
 * @ignore
 */
class LitMaterial extends Material {
    /** @ignore */
    _usesViewTextures = true;

    usedUvs = [true];

    shaderChunkGLSL = null;

    shaderChunkWGSL = null;

    useLighting = true;

    useFog = true;

    useTonemap = true;

    useEnvironment = true;

    /**
     * The own environment of the material, see {@link StandardMaterial#environment}.
     *
     * @type {Environment|null}
     */
    environment = null;

    /**
     * Applies {@link environment} to the shader and the parameters, created when first needed.
     *
     * @type {MaterialEnvironmentUpdater|null}
     * @private
     */
    _environmentUpdater = null;

    pixelSnap = false;

    nineSlicedMode = null;

    twoSidedLighting = false;

    occludeDirect = false;

    occludeSpecular = SPECOCC_AO;

    occludeSpecularIntensity = 1;

    opacityFadesSpecular = true;

    opacityDither = DITHER_NONE;

    opacityShadowDither = DITHER_NONE;

    shadowCatcher = false;

    ggxSpecular = false;

    dynamicRefraction = false;

    // has members
    hasAo = false;

    hasSpecular = false;

    hasSpecularityFactor = false;

    hasLighting = false;

    dirLightMap = false;

    hasHeights = false;

    hasNormals = false;

    hasSheen = false;

    hasRefraction = false;

    hasDispersion = false;

    hasIridescence = false;

    hasDiffuseTransmission = false;

    hasMetalness = false;

    hasClearCoat = false;

    hasClearCoatNormals = false;

    /** @ignore */
    update() {
        // the environment is not tracked, and can need a different shader
        const environment = this.useEnvironment ? this.environment : null;
        if (environment) {
            this._environmentUpdater ??= new MaterialEnvironmentUpdater(this);
        }
        if (this._environmentUpdater?.updateShaderKey(environment)) {
            this._dirtyShader = true;
        }

        super.update();
    }

    /** @ignore */
    updateUniforms(device, scene) {
        super.updateUniforms(device, scene);

        const environment = this.useEnvironment ? this.environment : null;
        if (environment) {
            this._environmentUpdater ??= new MaterialEnvironmentUpdater(this);
        }
        this._environmentUpdater?.updateParameters(environment, scene);

        // a uniform, the shader always contains both ways of applying the ambient occlusion
        this.setParameter('material_occludeDirect', this.occludeDirect ? 1 : 0, UNIFORMTYPE_FLOAT);

        // a uniform, the shader always contains the flip of the normals of the back faces
        this.setParameter('material_twoSidedLighting', this.twoSidedLighting ? 1 : 0, UNIFORMTYPE_FLOAT);

        // a uniform, the shader always applies the intensity of the specular occlusion
        this.setParameter('material_occludeSpecularIntensity', this.occludeSpecularIntensity, UNIFORMTYPE_FLOAT);
    }

    /** @ignore */
    getShaderVariant(params) {

        // the shader chunks of the material, added to the device when it is first rendered
        addMaterialChunks(params.device, litChunks);

        options.usedUvs = this.usedUvs.slice();
        options.shaderChunkGLSL = this.shaderChunkGLSL;
        options.shaderChunkWGSL = this.shaderChunkWGSL;
        options.defines = ShaderUtils.getCoreDefines(this, params);

        LitMaterialOptionsBuilder.update(options.litOptions, this, params.scene, params.cameraShaderParams, params.objDefs, params.pass, params.lightList);
        const processingOptions = new ShaderProcessorOptions(params.viewUniformFormat, params.vertexFormat, getViewTextures(params.viewUniformFormat));
        this._setLayoutFormats(params.device, processingOptions);
        const library = getProgramLibrary(params.device);
        library.register('lit', lit);
        const shader = library.getProgram('lit', options, processingOptions, this.userId);
        return shader;
    }
}

// #if _DEBUG
// The environment properties of engine V2 are only defined by featureLegacyMaterials, which replaces
// these stubs, so they are configurable.
legacyLitEnvironmentProperties.forEach((name) => {
    const message = `LitMaterial#${name} is deprecated and ignored. ${environmentReplacement(name)} Or add featureLegacyMaterials to AppOptions#features to keep using the environment API.`;
    Object.defineProperty(LitMaterial.prototype, name, {
        get: function () {
            Debug.errorOnce(message);
            return undefined;
        },
        set: function (value) {
            Debug.errorOnce(message);
        },
        configurable: true
    });
});

Object.defineProperty(LitMaterial.prototype, 'fresnelModel', {
    get: function () {
        Debug.removed('LitMaterial#fresnelModel was removed. The material always uses Schlick\'s approximation of Fresnel.');
        return undefined;
    },
    set: function (value) {
        Debug.removed('LitMaterial#fresnelModel was removed. The material always uses Schlick\'s approximation of Fresnel.');
    }
});
// #endif

export { LitMaterial };
