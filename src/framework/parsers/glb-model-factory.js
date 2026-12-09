import { GraphNode } from '../../scene/graph-node.js';
import { MeshInstance } from '../../scene/mesh-instance.js';
import { Model } from '../../scene/model.js';
import { MorphInstance } from '../../scene/morph-instance.js';
import { SkinInstance } from '../../scene/skin-instance.js';
import { GlbContainerResource } from './glb-container-resource.js';

/**
 * Creates a {@link Model} from the parsed glTF data structures: the model of a glTF container,
 * and the resource of a glb model asset. Only the legacy model component uses models, so it is
 * kept apart from glTF loading, and brought by featureModel.
 *
 * @param {object} glb - The parsed glTF data.
 * @param {object} defaultMaterial - The material of meshes without one.
 * @returns {Model} The model.
 * @ignore
 */
function createGlbModel(glb, defaultMaterial) {

    const createMeshInstance = function (model, mesh, skins, skinInstances, materials, node, gltfNode) {
        const materialIndex = glb.meshDefaultMaterials[mesh.id];
        const material = (materialIndex === undefined) ? defaultMaterial : materials[materialIndex];
        const meshInstance = new MeshInstance(mesh, material, node);

        if (mesh.morph) {
            const morphInstance = new MorphInstance(mesh.morph);
            meshInstance.morphInstance = morphInstance;
            model.morphInstances.push(morphInstance);
        }

        if (gltfNode.hasOwnProperty('skin')) {
            const skinIndex = gltfNode.skin;
            const skin = skins[skinIndex];
            mesh.skin = skin;

            const skinInstance = skinInstances[skinIndex];
            meshInstance.skinInstance = skinInstance;
            model.skinInstances.push(skinInstance);
        }

        model.meshInstances.push(meshInstance);
    };

    const model = new Model();

    // create skinInstance for each skin
    const skinInstances = [];
    for (const skin of glb.skins) {
        const skinInstance = new SkinInstance(skin);
        skinInstance.bones = skin.bones;
        skinInstances.push(skinInstance);
    }

    // node hierarchy for the model
    model.graph = GlbContainerResource.createSceneHierarchy(glb.scenes, GraphNode);

    // create mesh instance for meshes on nodes that are part of hierarchy
    for (let i = 0; i < glb.nodes.length; i++) {
        const node = glb.nodes[i];
        if (node.root === model.graph) {
            const gltfNode = glb.gltf.nodes[i];
            if (gltfNode.hasOwnProperty('mesh')) {
                const meshGroup = glb.renders[gltfNode.mesh].meshes;
                for (let mi = 0; mi < meshGroup.length; mi++) {
                    const mesh = meshGroup[mi];
                    if (mesh) {
                        createMeshInstance(model, mesh, glb.skins, skinInstances, glb.materials, node, gltfNode);
                    }
                }
            }
        }
    }

    return model;
}

export { createGlbModel };
