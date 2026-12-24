import { Debug } from '../../core/debug.js';
import { Mat4 } from '../../core/math/mat4.js';
import { BoundingBox } from '../../core/shape/bounding-box.js';
import { OrientedBox } from '../../core/shape/oriented-box.js';
import {
    AMBIENTSRC_NONE, AMBIENTSRC_SKY, CUBEPROJ_BOX, CUBEPROJ_NONE, REFLECTIONSRC_NONE, SKYTYPE_BOX
} from '../constants.js';
import { ConstantSky } from '../sky/constant-sky.js';
import { Environment } from '../sky/environment.js';
import { LegacyImageSky } from '../sky/legacy-image-sky.js';
import { ShSky } from '../sky/sh-sky.js';
import { SphereMapSky } from '../sky/sphere-map-sky.js';
import { legacyEnvironmentHooks } from './legacy-environment-hooks.js';
import { LitMaterial } from './lit-material.js';
import { environmentReplacement, legacyEnvironmentProperties, legacyLitEnvironmentProperties } from './material-environment-legacy-hints.js';
import {
    standardMaterialCubemapParameters, standardMaterialParameterTypes, standardMaterialTextureParameters
} from './standard-material-parameters.js';
import { StandardMaterial } from './standard-material.js';

// The environment properties of the materials of engine V2, which featureLegacyMaterials installs.
// Only the feature imports this module, so applications without the feature do not bundle it.
//
// The properties give the material an environment of its own, so the last one set is used, whichever
// API it is set through.

const _mat4 = new Mat4();

// the properties, with their default values
const defaults = {
    envAtlas: null,
    cubeMap: null,
    sphereMap: null,
    ambientSH: null,
    cubeMapProjection: CUBEPROJ_NONE,
    cubeMapProjectionBox: null,
    useSkybox: true
};

/**
 * The own environment of a material, which lights it as engine V2 did: a cubemap without an atlas is
 * reflected sharp, the spherical harmonics replace only the ambient light, a cubemap or a sphere map
 * turns off the environment of the scene, also for the ambient light, and the projection also applies
 * to the reflections of the scene.
 *
 * The values do not change once it is created. Setting a property gives the material another one, so
 * the copies of a material share it, as they share any environment.
 *
 * @ignore
 */
class LegacyMaterialEnvironment extends Environment {
    /**
     * The values of the properties.
     *
     * @type {typeof defaults}
     */
    values;

    /**
     * The sky of the spherical harmonics, which only provides the ambient light. It is the sky of the
     * environment, unless that has textures.
     *
     * @type {ShSky|null}
     */
    shSky = null;

    /**
     * @param {typeof defaults} values - The values of the properties.
     * @param {LegacyMaterialEnvironment|null} previous - The environment this one replaces, whose
     * brightness and rotation it keeps.
     */
    constructor(values, previous) {
        super();
        this.values = values;

        // the textures are as bright as they are, also with physical units
        this.luminance = previous?.luminance ?? 1;
        if (previous) {
            this.intensity = previous.intensity;
            this.rotation = previous.rotation;
            this.center = previous.center;
        }

        const { envAtlas, cubeMap, sphereMap, ambientSH, cubeMapProjection, cubeMapProjectionBox } = values;
        if (envAtlas || cubeMap) {
            this.sky = new LegacyImageSky({ envLighting: envAtlas, skyCubemap: cubeMap });
        } else if (sphereMap) {
            this.sky = new SphereMapSky(sphereMap);
        }

        if (ambientSH) {
            // the array itself, as it can be changed in place
            const shSky = new ShSky(ambientSH);
            shSky.coefficients = ambientSH;
            this.shSky = shSky;

            const { sky } = this;
            if (sky) {
                // the material sets the values of one sky, so this sets those of both
                const setParameters = sky.setParameters;
                sky.setParameters = (target, prefix) => {
                    setParameters.call(sky, target, prefix);
                    shSky.setParameters(target, prefix);
                };
            } else {
                this.sky = shSky;
            }
        }

        // a sphere map is not projected
        if (cubeMapProjection === CUBEPROJ_BOX && cubeMapProjectionBox && !(this.sky instanceof SphereMapSky)) {
            this.projection = SKYTYPE_BOX;
        }
    }

    /**
     * Whether the material uses nothing of the scene environment, also for what the own textures do
     * not provide.
     *
     * @type {boolean}
     */
    get replacesScene() {
        return this.isSpecular || !this.values.useSkybox;
    }

    /**
     * Whether the material is specular, also with a black specular color.
     *
     * @type {boolean}
     */
    get isSpecular() {
        const { cubeMap, sphereMap } = this.values;
        return !!(cubeMap || sphereMap);
    }

    get shaderKey() {
        return `legacy_${super.shaderKey}_${this.shSky?.shaderKey}_${this.projection}_${this.replacesScene}_${this.isSpecular}`;
    }

    /**
     * @param {Mat4} matrix - Receives the matrix from the world to the box.
     * @param {Float32Array} center - Receives the point the sky was captured from.
     */
    getBoxUniforms(matrix, center) {
        // the box can be changed in place
        const box = this.values.cubeMapProjectionBox;
        this.projectionBox = new OrientedBox(_mat4.setTranslate(box.center.x, box.center.y, box.center.z), box.halfExtents);
        super.getBoxUniforms(matrix, center);
    }
}

const getValue = (material, name) => {
    const { environment } = material;
    if (environment instanceof LegacyMaterialEnvironment) {
        return environment.values[name];
    }
    return name === 'useSkybox' ? material.useEnvironment : defaults[name];
};

const setValue = (material, name, value) => {
    const previous = material.environment instanceof LegacyMaterialEnvironment ? material.environment : null;

    // the defaults leave an environment set through the current API in place
    if (!previous && value === defaults[name] && name !== 'useSkybox') {
        return;
    }

    const values = {
        ...(previous?.values ?? { ...defaults, useSkybox: material.useEnvironment }),
        [name]: value instanceof BoundingBox ? value.clone() : value
    };
    const { envAtlas, cubeMap, sphereMap, ambientSH, cubeMapProjection, cubeMapProjectionBox, useSkybox } = values;
    const lights = !!(envAtlas || cubeMap || sphereMap || ambientSH);

    // useSkybox alone needs no environment
    if (previous || name !== 'useSkybox') {
        const isEmpty = !lights && cubeMapProjection === CUBEPROJ_NONE && !cubeMapProjectionBox;
        material.environment = isEmpty ? null : new LegacyMaterialEnvironment(values, previous);
    }

    // useSkybox turns off the environment of the scene only, and useEnvironment that of the material
    // as well
    material.useEnvironment = useSkybox || lights;
};

// The skies which light the material by the rules of engine V2, where they differ from those chosen by
// the rules of the current API
const updateOptions = (litOptions, material, scene) => {
    const environment = material.useEnvironment ? material.environment : null;
    if (!(environment instanceof LegacyMaterialEnvironment)) {
        return;
    }

    // the harmonics provide the ambient light, also next to textures, and are not reflected
    const { shSky, replacesScene } = environment;
    if (shSky) {
        litOptions.ambientSource = AMBIENTSRC_SKY;
        litOptions.ambientSky = shSky;
        litOptions.useSceneAmbient = false;
    }

    // what the scene would provide is not replaced by anything, except by its ambient color
    if (replacesScene && litOptions.useSceneAmbient && !(litOptions.ambientSky instanceof ConstantSky)) {
        litOptions.ambientSource = AMBIENTSRC_NONE;
        litOptions.ambientSky = null;
        litOptions.useSceneAmbient = false;
    }
    if ((replacesScene && litOptions.useSceneReflections) || (shSky && litOptions.reflectionSky === shSky)) {
        litOptions.reflectionSource = REFLECTIONSRC_NONE;
        litOptions.reflectionSky = null;
        litOptions.useSceneReflections = false;
        litOptions.useSceneBox = false;
        litOptions.useEnvironmentBox = false;
    }

    // the box of the material also projects the reflections of the scene
    if (litOptions.useSceneReflections && environment.projection === SKYTYPE_BOX) {
        litOptions.useSceneBox = false;
        litOptions.useEnvironmentBox = true;
    }
};

const isSpecular = ({ environment }) => environment instanceof LegacyMaterialEnvironment && environment.isSpecular;

// defines deprecated accessors, configurable so that they replace the debug stubs of the material.
// They are reported when used, and not when at their default, as material assets store them all
const define = (prototype, className, names) => {
    names.forEach((name) => {
        const report = (value) => {
            if (value !== defaults[name]) {
                Debug.deprecated(`${className}#${name} is deprecated. ${environmentReplacement(name)}`);
            }
        };
        Object.defineProperty(prototype, name, {
            get: function () {
                const value = getValue(this, name);
                report(value);
                return value;
            },
            set: function (value) {
                value ??= defaults[name];
                report(value);
                setValue(this, name, value);
            },
            configurable: true
        });
    });
};

// the types of the properties material assets store
const parameterTypes = {
    envAtlas: 'texture',
    sphereMap: 'texture',
    cubeMap: 'cubemap',
    cubeMapProjection: 'number',
    cubeMapProjectionBox: 'boundingbox',
    useSkybox: 'boolean'
};

const addParameterTypes = () => {
    Object.entries(parameterTypes).forEach(([name, type]) => {
        if (!standardMaterialParameterTypes[name]) {
            standardMaterialParameterTypes[name] = type;
            if (type === 'texture') {
                standardMaterialTextureParameters.push(name);
            } else if (type === 'cubemap') {
                standardMaterialCubemapParameters.push(name);
            }
        }
    });
};

/**
 * Defines the environment properties of engine V2 on {@link StandardMaterial} and
 * {@link LitMaterial}, and in the data of material assets. Defining them again replaces them with the
 * same properties.
 *
 * @ignore
 */
const installLegacyEnvironment = () => {
    define(StandardMaterial.prototype, 'StandardMaterial', legacyEnvironmentProperties);
    define(LitMaterial.prototype, 'LitMaterial', legacyLitEnvironmentProperties);
    addParameterTypes();
    legacyEnvironmentHooks.updateOptions = updateOptions;
    legacyEnvironmentHooks.isSpecular = isSpecular;
};

export { LegacyMaterialEnvironment, installLegacyEnvironment };
