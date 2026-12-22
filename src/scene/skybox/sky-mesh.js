import { CULLFACE_FRONT, CULLFACE_NONE, SEMANTIC_POSITION, SHADERLANGUAGE_GLSL, SHADERLANGUAGE_WGSL } from '../../platform/graphics/constants.js';
import { SKYTYPE_INFINITE } from '../constants.js';
import { ShaderMaterial } from '../materials/shader-material.js';
import { MeshInstance } from '../mesh-instance.js';
import { SkyGeometry } from './sky-geometry.js';
import { ShaderChunks } from '../shader-lib/shader-chunks.js';

/**
 * @import { Camera } from '../camera.js'
 * @import { GraphNode } from '../graph-node.js'
 * @import { GraphicsDevice } from '../../platform/graphics/graphics-device.js'
 * @import { Layer } from '../layer.js'
 * @import { Scene } from '../scene.js'
 * @import { Sky } from '../sky/sky.js'
 */

// the prefix of the uniforms and textures of the sky drawn in the background
const SKY_PREFIX = 'sky';

/**
 * The visibility function of the sky mesh instance: each camera decides whether it renders the sky.
 * The application turns the background off for a camera, and the camera frame while one of its
 * effects renders the sky in its place.
 *
 * @param {Camera} camera - The camera.
 * @returns {boolean} True if the camera renders the sky.
 */
const isSkyVisible = camera => camera.renderBackground && camera.skyVisible;

/**
 * A visual representation of the sky.
 *
 * @ignore
 */
class SkyMesh {
    /**
     * Mesh instance representing the visuals of the sky.
     *
     * @type {MeshInstance|null}
     */
    meshInstance = null;

    /**
     * The sky displayed.
     *
     * @type {Sky}
     */
    sky;

    /**
     * The shader key of the sky when the material was set up for it.
     *
     * @type {string}
     */
    shaderKey;

    /**
     * The type of the sky, one of the SKYTYPE_* constants, which selects the geometry and the
     * shader of the mesh.
     *
     * @type {string}
     */
    type;

    /**
     * The graph node of the mesh instance.
     *
     * @type {GraphNode}
     */
    node;

    /**
     * The layer the mesh instance is drawn in.
     *
     * @type {Layer}
     */
    skyLayer;

    /**
     * Whether the material is set up for a fisheye projection.
     *
     * @type {boolean}
     */
    fisheye = false;

    /** @private */
    _depthWrite = false;

    /**
     * @param {GraphicsDevice} device - The graphics device.
     * @param {Scene} scene - The scene owning the sky.
     * @param {Layer} layer - The layer to draw the mesh instance in.
     * @param {GraphNode} node - The graph node of the sky mesh instance.
     * @param {Sky} sky - The sky to display.
     * @param {string} type - The type of the sky. One of the SKYTYPE_* constants.
     */
    constructor(device, scene, layer, node, sky, type) {

        this.sky = sky;
        this.shaderKey = sky.shaderKey;
        this.type = type;
        this.node = node;
        this.skyLayer = layer;

        const material = new ShaderMaterial({
            uniqueName: 'SkyMaterial',
            vertexGLSL: ShaderChunks.get(device, SHADERLANGUAGE_GLSL).get('skyboxVS'),
            fragmentGLSL: ShaderChunks.get(device, SHADERLANGUAGE_GLSL).get('skyboxPS'),
            vertexWGSL: ShaderChunks.get(device, SHADERLANGUAGE_WGSL).get('skyboxVS'),
            fragmentWGSL: ShaderChunks.get(device, SHADERLANGUAGE_WGSL).get('skyboxPS'),
            attributes: {
                aPosition: SEMANTIC_POSITION
            }
        });

        // the chunk and the defines of the sky
        for (const language of [SHADERLANGUAGE_GLSL, SHADERLANGUAGE_WGSL]) {
            const chunk = sky.getChunk(device, language);
            if (chunk) {
                material.getShaderChunks(language).set('skyPS', chunk);
            }
        }
        sky.defines.forEach((value, name) => material.setDefine(name, value));
        material.setDefine('{SKY}', SKY_PREFIX);
        if (type !== SKYTYPE_INFINITE) material.setDefine('SKYMESH', '');

        this._setParameters(material, scene);

        // render the inside of a dome or box. The triangle of the infinite sky is in clip space, and
        // covers the screen whatever the orientation of the target
        material.cull = type === SKYTYPE_INFINITE ? CULLFACE_NONE : CULLFACE_FRONT;

        material.depthWrite = this._depthWrite;

        const mesh = SkyGeometry.create(device, type);
        const meshInstance = new MeshInstance(mesh, material, node);
        this.meshInstance = meshInstance;

        // the sky is not frustum culled, but a camera can opt out of rendering it - the culler
        // only evaluates the visibility function of mesh instances with culling enabled
        meshInstance.cull = true;
        meshInstance.isVisibleFunc = isSkyVisible;

        // disable picker, the material has custom update shader and does not handle picker variant
        meshInstance.pick = false;

        layer.addMeshInstances([meshInstance]);
    }

    destroy() {
        if (this.meshInstance) {
            this.skyLayer.removeMeshInstances([this.meshInstance]);
            this.meshInstance.destroy();
            this.meshInstance = null;
        }
    }

    /**
     * Applies the values of the background and its sky that are material parameters, and so change
     * without recreating the sky mesh.
     *
     * @param {Scene} scene - The scene owning the sky.
     */
    updateParameters(scene) {
        const material = this.meshInstance?.material;
        if (material) {
            this._setParameters(material, scene);
        }
    }

    /**
     * @param {ShaderMaterial} material - The sky material.
     * @param {Scene} scene - The scene owning the sky.
     * @private
     */
    _setParameters(material, scene) {
        const { background } = scene;
        material.setParameter('skyboxHighlightMultiplier', background.highlightMultiplier);
        material.setParameter('skyBlur', background.blur);
        material.setParameter('skyIntensity', scene.physicalUnits ? background.luminance : background.intensity);
        material.setParameter('skyRotation', background.rotationMatrix.data);
        this.sky.setParameters(material, SKY_PREFIX);
    }

    set depthWrite(value) {
        this._depthWrite = value;
        if (this.meshInstance) {
            const material = this.meshInstance.material;
            material.depthWrite = value;

            // Post-processing can consume depth from the scene pass instead of a prepass.
            material.sceneTexturesWrite = value && material.getDefine('SKYMESH');
        }
    }

    get depthWrite() {
        return this._depthWrite;
    }
}

export { SkyMesh };
