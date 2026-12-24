import { Debug } from '../../../core/debug.js';
import { Color } from '../../../core/math/color.js';
import { Vec2 } from '../../../core/math/vec2.js';
import { Vec3 } from '../../../core/math/vec3.js';

import { Texture } from '../../../platform/graphics/texture.js';
import { Http } from '../../../platform/net/http.js';

import { BoundingBox } from '../../../core/shape/bounding-box.js';

import { StandardMaterial } from '../../../scene/materials/standard-material.js';
import { StandardMaterialValidator } from '../../../scene/materials/standard-material-validator.js';
import { standardMaterialParameterTypes } from '../../../scene/materials/standard-material-parameters.js';
import { legacyMaterialMigrations } from './legacy-material-migrations.js';

/**
 * Convert incoming JSON data into a {@link StandardMaterial}.
 *
 * @ignore
 */
class JsonStandardMaterialParser {
    constructor() {
        this._validator = null;
    }

    canParse() {
        // json is the only built-in material format; it acts as the catch-all, so any material
        // asset resolves to it unless a more specific parser is registered
        return true;
    }

    load(url, callback, asset) {
        this.handler.fetch(url, Http.ResponseType.JSON, (err, response) => {
            if (err) {
                callback(`Error loading material: ${url.original} [${err}]`);
            } else {
                // loading from a url is an engine-only path - tag the data so open/patch can copy
                // it into the asset (in the editor, material data always comes from the asset)
                response._engine = true;
                callback(null, response);
            }
        }, asset);
    }

    open(url, data) {
        const material = this.parse(data);

        // temp storage for engine-only as we need this during patching
        if (data._engine) {
            material._data = data;
            delete data._engine;
        }

        return material;
    }

    parse(input) {
        const migrated = this.migrate(input);
        const validated = this._validate(migrated);

        const material = new StandardMaterial();
        this.initialize(material, validated);

        return material;
    }

    /**
     * Initialize material properties from the material data block e.g. Loading from server.
     *
     * @param {StandardMaterial} material - The material to be initialized.
     * @param {object} data - The data block that is used to initialize.
     */
    initialize(material, data) {
        // usual flow is that data is validated in resource loader
        // but if not, validate here.
        if (!data.validated) {
            data = this._validate(data);
        }

        if (data.chunks) {
            if (data.chunks && Object.keys(data.chunks).length > 0) {
                const dstMap = material.shaderChunks.glsl;
                Object.entries(data.chunks).forEach(([key, value]) => dstMap.set(key, value));
            }
        }

        // initialize material values from the input data
        for (const key in data) {
            const type = standardMaterialParameterTypes[key];
            const value = data[key];

            if (type === 'vec2') {
                material[key] = new Vec2(value[0], value[1]);
            } else if (type === 'rgb') {
                material[key] = new Color(value[0], value[1], value[2]);
            } else if (type === 'texture') {
                if (value instanceof Texture) {
                    material[key] = value;
                } else if (!(material[key] instanceof Texture && (value || value === 0))) {
                    material[key] = null;
                }
                // OTHERWISE: the data references a texture asset - by its id, which is negative for
                // an asset created at runtime, or by its path - and the material already has a
                // texture assigned: the asset's texture, or a placeholder until it loads. Leave it.
            } else if (type === 'cubemap') {
                if (value instanceof Texture) {
                    material[key] = value;
                } else if (!(material[key] instanceof Texture && (value || value === 0))) {
                    material[key] = null;
                }

                // OTHERWISE: the data references a cubemap asset, and the material already has
                // its texture assigned. Leave it.
            } else if (type === 'boundingbox') {
                const center = new Vec3(value.center[0], value.center[1], value.center[2]);
                const halfExtents = new Vec3(value.halfExtents[0], value.halfExtents[1], value.halfExtents[2]);
                material[key] = new BoundingBox(center, halfExtents);
            } else {
                // number, boolean and enum types don't require type creation
                material[key] = data[key];
            }
        }

        material.update();
    }

    // convert any properties that are out of date
    // or from old versions into current version
    migrate(data) {
        if (data.shader) delete data.shader;

        // make JS style
        if (data.mapping_format) {
            data.mappingFormat = data.mapping_format;
            delete data.mapping_format;
        }

        let i;
        // list of properties that have been renamed in StandardMaterial
        // but may still exists in data in old format
        const RENAMED_PROPERTIES = [
            ['bumpMapFactor', 'bumpiness'],

            ['aoUvSet', 'aoMapUv'],

            ['aoMapVertexColor', 'aoVertexColor'],
            ['diffuseMapVertexColor', 'diffuseVertexColor'],
            ['emissiveMapVertexColor', 'emissiveVertexColor'],
            ['specularMapVertexColor', 'specularVertexColor'],
            ['metalnessMapVertexColor', 'metalnessVertexColor'],
            ['opacityMapVertexColor', 'opacityVertexColor'],
            ['lightMapVertexColor', 'lightVertexColor'],

            ['metalnessMapTint', 'metalnessTint']
        ];

        // if an old property name exists without a new one,
        // move property into new name and delete old one.
        for (i = 0; i < RENAMED_PROPERTIES.length; i++) {
            const _old = RENAMED_PROPERTIES[i][0];
            const _new = RENAMED_PROPERTIES[i][1];

            if (data[_old] !== undefined) {
                if (data[_new] === undefined) {
                    data[_new] = data[_old];
                }
                delete data[_old];
            }
        }

        // the gloss properties, converted by featureLegacyMaterials
        const migrateGloss = legacyMaterialMigrations.gloss;
        if (migrateGloss) {
            migrateGloss(data);
        } else {
            Debug.call(() => {
                // the properties of data saved with the gloss API
                const name = Object.keys(data).find(key => /^(?:gloss|clearCoatGloss|sheenGloss|shininess)/.test(key));
                if (name) {
                    Debug.errorOnce(`Material data has the deprecated gloss property ${name}, which is ignored. Save the material with the roughness properties instead, or add featureLegacyMaterials to AppOptions#features to convert the gloss properties on load.`);
                }
            });
        }

        // the environment properties of engine V2, loaded by featureLegacyMaterials
        if (!legacyMaterialMigrations.bindCubemap) {
            // without an own environment of the material, the two are the same
            if (data.useSkybox !== undefined) {
                data.useEnvironment ??= data.useSkybox;
                delete data.useSkybox;
            }

            const names = ['envAtlas', 'cubeMap', 'sphereMap', 'cubeMapProjection', 'cubeMapProjectionBox'];
            Debug.call(() => {
                // all of them are saved, most of the time without a value
                const name = names.find(key => data[key]);
                if (name) {
                    Debug.errorOnce(`Material data has the deprecated environment property ${name}, which is ignored. Assign an Environment to StandardMaterial#environment instead, or add featureLegacyMaterials to AppOptions#features to keep loading the environment properties.`);
                }
            });
            names.forEach(name => delete data[name]);
        }

        // Properties that may exist in input data, but are now ignored
        const DEPRECATED_PROPERTIES = [
            'fresnelFactor',
            'shadowSampleType'
        ];

        for (i = 0; i < DEPRECATED_PROPERTIES.length; i++) {
            const name = DEPRECATED_PROPERTIES[i];
            if (data.hasOwnProperty(name)) {
                delete data[name];
            }
        }

        return data;
    }

    // check for invalid properties
    _validate(data) {
        if (!data.validated) {
            if (!this._validator) {
                this._validator = new StandardMaterialValidator();
            }
            this._validator.validate(data);
        }
        return data;
    }
}

export { JsonStandardMaterialParser };
