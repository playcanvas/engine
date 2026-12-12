import { Debug } from '../../core/debug.js';
import { now } from '../../core/time.js';
import { Mat3 } from '../../core/math/mat3.js';
import { BoundingBox } from '../../core/shape/bounding-box.js';
import {
    PRIMITIVE_TRIANGLES, PRIMITIVE_TRIFAN, PRIMITIVE_TRISTRIP,
    SEMANTIC_POSITION, SEMANTIC_NORMAL, SEMANTIC_TANGENT, SEMANTIC_BLENDINDICES,
    TYPE_FLOAT32,
    typedArrayIndexFormats, typedArrayTypes, typedArrayTypesByteSize
} from '../../platform/graphics/constants.js';
import { SPRITE_RENDERMODE_SIMPLE } from '../constants.js';
import { Mesh } from '../mesh.js';
import { MeshInstance } from '../mesh-instance.js';
import { Batch } from './batch.js';
import { BatchGroup } from './batch-group.js';
import { SkinBatchInstance } from './skin-batch-instance.js';

/**
 * @import { Entity } from '../../framework/entity.js'
 * @import { GraphicsDevice } from '../../platform/graphics/graphics-device.js'
 * @import { Scene } from '../scene.js'
 */

const _triFanIndices = [0, 1, 3, 2, 3, 1];
const _triStripIndices = [0, 1, 3, 0, 3, 2];

const mat3 = new Mat3();

function paramsIdentical(a, b) {
    if (a && !b) return false;
    if (!a && b) return false;
    a = a.data;
    b = b.data;
    if (a === b) return true;
    if (a instanceof Float32Array && b instanceof Float32Array) {
        if (a.length !== b.length) return false;
        for (let i = 0; i < a.length; i++) {
            if (a[i] !== b[i]) return false;
        }
        return true;
    }
    return false;
}

function equalParamSets(params1, params2) {
    if (params1.size !== params2.size) {
        return false;
    }
    for (const [name, param] of params1) {
        if (!paramsIdentical(param, params2.get(name))) {
            return false;
        }
    }
    return true;
}

function getScaleSign(mi) {
    return mi.node.worldTransform.scaleSign;
}

/**
 * Glues many mesh instances into a single one for better performance.
 *
 * @category Graphics
 */
class BatchManager {
    /**
     * Create a new BatchManager instance.
     *
     * @param {GraphicsDevice} device - The graphics device used by the batch manager.
     * @param {Entity} root - The entity under which batched models are added.
     * @param {Scene} scene - The scene that the batch manager affects.
     */
    constructor(device, root, scene) {
        this.device = device;
        this.rootNode = root;
        this.scene = scene;
        this._init = false;

        this._batchGroups = {};
        this._batchGroupCounter = 0;
        this._batchList = [];
        this._dirtyGroups = [];

        this._stats = {
            createTime: 0,
            updateLastFrameTime: 0
        };
    }

    destroy() {
        this.device = null;
        this.rootNode = null;
        this.scene = null;
        this._batchGroups = {};
        this._batchList = [];
        this._dirtyGroups = [];
    }

    /**
     * Adds new global batch group.
     *
     * @param {string} name - Custom name.
     * @param {boolean} dynamic - Is this batch group dynamic? Will these objects move/rotate/scale
     * after being batched?
     * @param {number} maxAabbSize - Maximum size of any dimension of a bounding box around batched
     * objects. {@link prepare} will split objects into local groups based on this size.
     * @param {number} [id] - Optional custom unique id for the group (will be generated
     * automatically otherwise).
     * @param {number[]} [layers] - Optional layer ID array. Default is [{@link LAYERID_WORLD}].
     * The whole batch group will belong to these layers. Layers of source models will be ignored.
     * @returns {BatchGroup} Group object.
     */
    addGroup(name, dynamic, maxAabbSize, id, layers) {
        if (id === undefined) {
            id = this._batchGroupCounter;
            this._batchGroupCounter++;
        }

        if (this._batchGroups[id]) {
            Debug.error(`Batch group with id ${id} already exists.`);
            return undefined;
        }

        const group = new BatchGroup(id, name, dynamic, maxAabbSize, layers);
        this._batchGroups[id] = group;

        return group;
    }

    /**
     * Remove global batch group by id. Note, this traverses the entire scene graph and clears the
     * batch group id from all components.
     *
     * @param {number} id - Batch Group ID.
     */
    removeGroup(id) {
        if (!this._batchGroups[id]) {
            Debug.error(`Batch group with id ${id} doesn't exist.`);
            return;
        }

        // delete batches with matching id
        const newBatchList = [];
        for (let i = 0; i < this._batchList.length; i++) {
            if (this._batchList[i].batchGroupId === id) {
                this.destroyBatch(this._batchList[i]);
            } else {
                newBatchList.push(this._batchList[i]);
            }
        }
        this._batchList = newBatchList;
        this._removeModelsFromBatchGroup(this.rootNode, id);

        delete this._batchGroups[id];
    }

    /**
     * Mark a specific batch group as dirty. Dirty groups are re-batched before the next frame is
     * rendered. Note, re-batching a group is a potentially expensive operation.
     *
     * @param {number} id - Batch Group ID to mark as dirty.
     */
    markGroupDirty(id) {
        if (this._dirtyGroups.indexOf(id) < 0) {
            this._dirtyGroups.push(id);
        }
    }

    /**
     * Retrieves a {@link BatchGroup} object with a corresponding name, if it exists, or null
     * otherwise.
     *
     * @param {string} name - Name.
     * @returns {BatchGroup|null} The batch group matching the name or null if not found.
     */
    getGroupByName(name) {
        const groups = this._batchGroups;
        for (const group in groups) {
            if (!groups.hasOwnProperty(group)) continue;
            if (groups[group].name === name) {
                return groups[group];
            }
        }
        return null;
    }

    /**
     * Retrieves a {@link BatchGroup} object with a corresponding id, if it exists, or null
     * otherwise.
     *
     * @param {number} id - The batch group id.
     * @returns {BatchGroup|null} The batch group matching the id or null if not found.
     */
    getGroupById(id) {
        return this._batchGroups[id] ?? null;
    }

    /**
     * Return a list of all {@link Batch} objects that belong to the Batch Group supplied.
     *
     * @param {number} batchGroupId - The id of the batch group.
     * @returns {Batch[]} A list of batches that are used to render the batch group.
     * @private
     */
    getBatches(batchGroupId) {
        const results = [];
        const len = this._batchList.length;
        for (let i = 0; i < len; i++) {
            const batch = this._batchList[i];
            if (batch.batchGroupId === batchGroupId) {
                results.push(batch);
            }
        }

        return results;
    }

    // traverse full hierarchy and clear the batch group id from all model, element and sprite components
    _removeModelsFromBatchGroup(node, id) {
        if (!node.enabled) return;

        if (node.model && node.model.batchGroupId === id) {
            node.model.batchGroupId = -1;
        }
        if (node.render && node.render.batchGroupId === id) {
            node.render.batchGroupId = -1;
        }
        if (node.element && node.element.batchGroupId === id) {
            node.element.batchGroupId = -1;
        }
        if (node.sprite && node.sprite.batchGroupId === id) {
            node.sprite.batchGroupId = -1;
        }

        for (let i = 0; i < node._children.length; i++) {
            this._removeModelsFromBatchGroup(node._children[i], id);
        }
    }

    insert(type, groupId, node) {
        const group = this._batchGroups[groupId];
        Debug.assert(group, `Invalid batch ${groupId} insertion with node: "${node.name}"`);

        if (group) {
            if (group._obj[type].indexOf(node) < 0) {
                group._obj[type].push(node);
                this.markGroupDirty(groupId);
            }
        }
    }

    remove(type, groupId, node) {
        const group = this._batchGroups[groupId];
        Debug.assert(group, `Invalid batch ${groupId} removal with node: "${node.name}"`);

        if (group) {
            const idx = group._obj[type].indexOf(node);
            if (idx >= 0) {
                group._obj[type].splice(idx, 1);
                this.markGroupDirty(groupId);
            }
        }
    }

    /**
     * Filter out mesh instances that have skin, morph or clipping planes, as these are not
     * supported by batching. If any mesh instance has them, the entire set is excluded.
     *
     * @param {MeshInstance[]} meshInstances - The mesh instances to filter.
     * @param {string} nodeName - The node name for warning messages.
     * @returns {MeshInstance[]|null} The mesh instances if none have skin, morph or clipping
     * planes, or null if any do.
     * @private
     */
    _filterBatchableInstances(meshInstances, nodeName) {
        let hasUnsupported = false;
        let hasSupported = false;
        for (let i = 0; i < meshInstances.length; i++) {
            const meshInstance = meshInstances[i];
            if (meshInstance.skinInstance || meshInstance.morphInstance || meshInstance.clipped) {
                hasUnsupported = true;
            } else {
                hasSupported = true;
            }
        }

        if (hasUnsupported) {
            if (hasSupported) {
                Debug.warnOnce(`BatchManager: Some mesh instances on entity "${nodeName}" have skin, morph or clipping planes and the whole entity will be excluded from batching.`);
            }
            return null;
        }

        return meshInstances;
    }

    _extractRender(node, arr, group, groupMeshInstances) {
        if (node.render) {
            const valid = this._filterBatchableInstances(node.render.meshInstances, node.name);
            if (valid) {
                arr = groupMeshInstances[node.render.batchGroupId] = arr.concat(valid);
                node.render.removeFromLayers();
            } else {
                // an excluded entity renders on its own, also when a previous batch included it
                node.render.addToLayers();
            }
        }

        return arr;
    }

    _extractModel(node, arr, group, groupMeshInstances) {
        if (node.model && node.model.model) {
            const valid = this._filterBatchableInstances(node.model.meshInstances, node.name);
            if (valid) {
                arr = groupMeshInstances[node.model.batchGroupId] = arr.concat(valid);
                node.model.removeModelFromLayers();
            } else {
                // an excluded entity renders on its own, also when a previous batch included it
                node.model.addModelToLayers();
            }
        }

        return arr;
    }

    _extractElement(node, arr, group) {
        const element = node.element;
        const renderable = element?._renderable;
        if (!renderable || renderable.meshInstances.length === 0) return;

        // this includes the unmask mesh instance of a mask and the mesh instance of each font page
        const meshInstances = renderable.meshInstances;
        for (let i = 0; i < meshInstances.length; i++) {
            arr.push(meshInstances[i]);
        }
        renderable.removeFromLayers();

        // the unmask mesh instance needs its stencil parameters before it is batched
        const unmaskMeshInstance = element._image?._renderable.unmaskMeshInstance;
        if (unmaskMeshInstance && (!unmaskMeshInstance.stencilFront || !unmaskMeshInstance.stencilBack)) {
            element._dirtifyMask();
            element.system._masks.update();
        }

        group._ui = true;
    }

    // traverse scene hierarchy down from `node` and collect all components that are marked
    // with a batch group id. Remove from layers any models that these components contains.
    // Fill the `groupMeshInstances` with all the mesh instances to be included in the batch groups,
    // indexed by batch group id.
    _collectAndRemoveMeshInstances(groupMeshInstances, groupIds) {
        for (let g = 0; g < groupIds.length; g++) {
            const id = groupIds[g];
            const group = this._batchGroups[id];
            if (!group) continue;
            let arr = groupMeshInstances[id];
            if (!arr) arr = groupMeshInstances[id] = [];

            for (let m = 0; m < group._obj.model.length; m++) {
                arr = this._extractModel(group._obj.model[m], arr, group, groupMeshInstances);
            }

            for (let r = 0; r < group._obj.render.length; r++) {
                arr = this._extractRender(group._obj.render[r], arr, group, groupMeshInstances);
            }

            for (let e = 0; e < group._obj.element.length; e++) {
                this._extractElement(group._obj.element[e], arr, group);
            }

            for (let s = 0; s < group._obj.sprite.length; s++) {
                const node = group._obj.sprite[s];
                if (node.sprite && node.sprite._meshInstance &&
                    (group.dynamic || node.sprite.sprite._renderMode === SPRITE_RENDERMODE_SIMPLE)) {
                    arr.push(node.sprite._meshInstance);
                    node.sprite.removeFromLayers();
                    group._sprite = true;
                }
            }
        }
    }

    /**
     * Destroys all batches and creates new based on scene models. Hides original models. Called by
     * engine automatically on app start, and if batchGroupIds on models are changed.
     *
     * @param {number[]} [groupIds] - Optional array of batch group IDs to update. Otherwise all
     * groups are updated.
     */
    generate(groupIds) {
        const groupMeshInstances = {};

        if (!groupIds) {
            // Full scene. Object keys are strings, convert them back to the numeric ids used by
            // the batches and the dirty groups, as these are compared using indexOf.
            groupIds = Object.keys(this._batchGroups).map(Number);
        }

        // delete old batches with matching batchGroupId
        const newBatchList = [];
        for (let i = 0; i < this._batchList.length; i++) {
            if (groupIds.indexOf(this._batchList[i].batchGroupId) < 0) {
                newBatchList.push(this._batchList[i]);
                continue;
            }
            this.destroyBatch(this._batchList[i]);
        }
        this._batchList = newBatchList;

        // collect
        this._collectAndRemoveMeshInstances(groupMeshInstances, groupIds);

        if (groupIds === this._dirtyGroups) {
            this._dirtyGroups.length = 0;
        } else {
            const newDirtyGroups = [];
            for (let i = 0; i < this._dirtyGroups.length; i++) {
                if (groupIds.indexOf(this._dirtyGroups[i]) < 0) newDirtyGroups.push(this._dirtyGroups[i]);
            }
            this._dirtyGroups = newDirtyGroups;
        }

        let group, lists, groupData, batch;
        for (const groupId in groupMeshInstances) {
            if (!groupMeshInstances.hasOwnProperty(groupId)) continue;
            group = groupMeshInstances[groupId];

            groupData = this._batchGroups[groupId];
            if (!groupData) {
                Debug.error(`batch group ${groupId} not found`);
                continue;
            }

            lists = this.prepare(group, groupData.dynamic, groupData.maxAabbSize, groupData._ui || groupData._sprite);
            for (let i = 0; i < lists.length; i++) {
                batch = this.create(lists[i], groupData.dynamic, parseInt(groupId, 10));
                if (batch) {
                    batch.addToLayers(this.scene, groupData.layers);
                }
            }
        }
    }


    /**
     * Takes a list of mesh instances to be batched and sorts them into lists one for each draw
     * call. The input list will be split, if:
     *
     * - Mesh instances use different materials.
     * - Mesh instances have different parameters (e.g. lightmaps or static lights).
     * - Mesh instances have different shader defines (shadow receiving, being aligned to screen
     * space, etc).
     * - Too many vertices for a single batch (65535 is maximum).
     * - Too many instances for a single batch (hardware-dependent, expect 128 on low-end and 1024
     * on high-end).
     * - Bounding box of a batch is larger than maxAabbSize in any dimension.
     * - Mesh instances differ in shadow casting ({@link MeshInstance#castShadows}) or directional
     * shadow cascade mask ({@link MeshInstance#shadowCascadeMask}).
     *
     * @param {MeshInstance[]} meshInstances - Input list of mesh instances
     * @param {boolean} dynamic - Are we preparing for a dynamic batch? Instance count will matter
     * then (otherwise not).
     * @param {number} maxAabbSize - Maximum size of any dimension of a bounding box around batched
     * objects.
     * @param {boolean} translucent - Are we batching UI elements or sprites
     * This is useful to keep a balance between the number of draw calls and the number of drawn
     * triangles, because smaller batches can be hidden when not visible in camera.
     * @returns {MeshInstance[][]} An array of arrays of mesh instances, each valid to pass to
     * {@link create}.
     */
    prepare(meshInstances, dynamic, maxAabbSize = Number.POSITIVE_INFINITY, translucent) {
        if (meshInstances.length === 0) return [];
        const halfMaxAabbSize = maxAabbSize * 0.5;
        const maxInstanceCount = 1024;

        // maximum number of vertices that can be used in batch (do this for non-indexed as well,
        // as in some cases (UI elements) non-indexed geometry gets batched into indexed)
        const maxNumVertices = 0xffffffff;

        const aabb = new BoundingBox();
        const testAabb = new BoundingBox();
        let skipTranslucentAabb = null;
        let sf;

        const lists = [];
        let j = 0;
        if (translucent) {
            meshInstances.sort((a, b) => {
                return a.drawOrder - b.drawOrder;
            });
        }
        let meshInstancesLeftA = meshInstances;
        let meshInstancesLeftB;

        const skipMesh = translucent ? function (mi) {
            if (skipTranslucentAabb) {
                skipTranslucentAabb.add(mi.aabb);
            } else {
                skipTranslucentAabb = mi.aabb.clone();
            }
            meshInstancesLeftB.push(mi);
        } : function (mi) {
            meshInstancesLeftB.push(mi);
        };

        while (meshInstancesLeftA.length > 0) {
            lists[j] = [meshInstancesLeftA[0]];
            meshInstancesLeftB = [];
            const material = meshInstancesLeftA[0].material;
            const layer = meshInstancesLeftA[0].layer;
            const defs = meshInstancesLeftA[0]._shaderDefs;
            const params = meshInstancesLeftA[0].parameters;
            const stencil = meshInstancesLeftA[0].stencilFront;
            let vertCount = meshInstancesLeftA[0].mesh.vertexBuffer.getNumVertices();
            const drawOrder = meshInstancesLeftA[0].drawOrder;
            aabb.copy(meshInstancesLeftA[0].aabb);
            const scaleSign = getScaleSign(meshInstancesLeftA[0]);
            const vertexFormatBatchingHash = meshInstancesLeftA[0].mesh.vertexBuffer.format.batchingHash;
            const indexed = meshInstancesLeftA[0].mesh.primitive[0].indexed;
            const castShadow = meshInstancesLeftA[0].castShadows;
            const shadowCascadeMask = meshInstancesLeftA[0].shadowCascadeMask;
            skipTranslucentAabb = null;

            for (let i = 1; i < meshInstancesLeftA.length; i++) {
                const mi = meshInstancesLeftA[i];

                // Split by instance number
                if (dynamic && lists[j].length >= maxInstanceCount) {
                    meshInstancesLeftB = meshInstancesLeftB.concat(meshInstancesLeftA.slice(i));
                    break;
                }

                // Split by material, layer (legacy), vertex format & index compatibility, shader defines, static source, vert count, overlapping UI
                if ((material !== mi.material) ||
                    (layer !== mi.layer) ||
                    (vertexFormatBatchingHash !== mi.mesh.vertexBuffer.format.batchingHash) ||
                    (indexed !== mi.mesh.primitive[0].indexed) ||
                    (defs !== mi._shaderDefs) ||
                    (vertCount + mi.mesh.vertexBuffer.getNumVertices() > maxNumVertices)) {
                    skipMesh(mi);
                    continue;
                }
                // Split by AABB
                testAabb.copy(aabb);
                testAabb.add(mi.aabb);
                if (testAabb.halfExtents.x > halfMaxAabbSize ||
                    testAabb.halfExtents.y > halfMaxAabbSize ||
                    testAabb.halfExtents.z > halfMaxAabbSize) {
                    skipMesh(mi);
                    continue;
                }
                // Split stencil mask (UI elements), both front and back expected to be the same
                if (stencil) {
                    if (!(sf = mi.stencilFront) || stencil.func !== sf.func || stencil.zpass !== sf.zpass) {
                        skipMesh(mi);
                        continue;
                    }
                }
                // Split by negative scale
                if (scaleSign !== getScaleSign(mi)) {
                    skipMesh(mi);
                    continue;
                }

                // Split by shadow casting — the batched MeshInstance exposes a single castShadows
                // flag
                if (castShadow !== mi.castShadows || shadowCascadeMask !== mi.shadowCascadeMask) {
                    skipMesh(mi);
                    continue;
                }

                // Split by parameters
                if (!equalParamSets(params, mi.parameters)) {
                    skipMesh(mi);
                    continue;
                }

                if (translucent && skipTranslucentAabb && skipTranslucentAabb.intersectsBoundingBox(mi.aabb) && mi.drawOrder !== drawOrder) {
                    skipMesh(mi);
                    continue;
                }

                aabb.add(mi.aabb);
                vertCount += mi.mesh.vertexBuffer.getNumVertices();
                lists[j].push(mi);
            }

            j++;
            meshInstancesLeftA = meshInstancesLeftB;
        }

        return lists;
    }

    collectBatchedMeshData(meshInstances, dynamic) {

        let streams = null;
        let batchNumVerts = 0;
        let batchNumIndices = 0;
        let material = null;

        for (let i = 0; i < meshInstances.length; i++) {
            if (meshInstances[i].visible) {

                // vertex counts
                const mesh = meshInstances[i].mesh;
                const numVerts = mesh.vertexBuffer.numVertices;
                batchNumVerts += numVerts;

                // index count
                if (mesh.primitive[0].indexed) {
                    batchNumIndices += mesh.primitive[0].count;
                } else {
                    // special case of fan / strip non-indexed primitive used by UI
                    const primitiveType = mesh.primitive[0].type;
                    if (primitiveType === PRIMITIVE_TRIFAN || primitiveType === PRIMITIVE_TRISTRIP) {
                        if (mesh.primitive[0].count === 4) {
                            batchNumIndices += 6;
                        }
                    }
                }

                // if first mesh
                if (!streams) {

                    // material
                    material = meshInstances[i].material;

                    // collect used vertex buffer semantic information from first mesh (they all match)
                    streams = {};
                    const elems = mesh.vertexBuffer.format.elements;
                    for (let j = 0; j < elems.length; j++) {
                        const semantic = elems[j].name;
                        streams[semantic] = {
                            numComponents: elems[j].numComponents,
                            dataType: elems[j].dataType,
                            normalize: elems[j].normalize,
                            count: 0
                        };
                    }

                    // for dynamic meshes we need bone indices
                    if (dynamic) {
                        streams[SEMANTIC_BLENDINDICES] = {
                            numComponents: 1,
                            dataType: TYPE_FLOAT32,
                            normalize: false,
                            count: 0
                        };
                    }
                }
            }
        }

        return {
            streams: streams,
            batchNumVerts: batchNumVerts,
            batchNumIndices: batchNumIndices,
            material: material
        };
    }

    /**
     * Takes a mesh instance list that has been prepared by {@link prepare}, and
     * returns a {@link Batch} object. This method assumes that all mesh instances provided can be
     * rendered in a single draw call.
     *
     * @param {MeshInstance[]} meshInstances - Input list of mesh instances.
     * @param {boolean} dynamic - Is it a static or dynamic batch? Will objects be transformed
     * after batching?
     * @param {number} [batchGroupId] - Link this batch to a specific batch group. This is done
     * automatically with default batches.
     * @returns {Batch} The resulting batch object.
     */
    create(meshInstances, dynamic, batchGroupId) {

        const time = now();

        if (!this._init) {
            this.vertexFormats = {};
            this._init = true;
        }

        let stream = null;
        let semantic;
        let mesh, numVerts;
        let batch = null;

        // find out vertex streams and counts
        const batchData = this.collectBatchedMeshData(meshInstances, dynamic);

        // if anything to batch
        if (batchData.streams) {

            const streams = batchData.streams;
            let material = batchData.material;
            const batchNumVerts = batchData.batchNumVerts;
            const batchNumIndices = batchData.batchNumIndices;

            batch = new Batch(meshInstances, dynamic, batchGroupId);
            this._batchList.push(batch);

            let indexBase, indexBaseVertex, numIndices, indexData;
            let verticesOffset = 0;
            let indexOffset = 0;
            let transform;

            // allocate indices
            const indexArrayType = batchNumVerts <= 0xffff ? Uint16Array : Uint32Array;
            const indices = new indexArrayType(batchNumIndices);

            // allocate typed arrays to store final vertex stream data
            for (semantic in streams) {
                stream = streams[semantic];
                stream.typeArrayType = typedArrayTypes[stream.dataType];
                stream.elementByteSize = typedArrayTypesByteSize[stream.dataType];
                stream.buffer = new stream.typeArrayType(batchNumVerts * stream.numComponents);
            }

            // build vertex and index data for final mesh
            for (let i = 0; i < meshInstances.length; i++) {
                if (!meshInstances[i].visible) {
                    continue;
                }

                mesh = meshInstances[i].mesh;
                numVerts = mesh.vertexBuffer.numVertices;

                // matrix to transform vertices to world space for static batching
                if (!dynamic) {
                    transform = meshInstances[i].node.getWorldTransform();
                }

                for (semantic in streams) {
                    if (semantic !== SEMANTIC_BLENDINDICES) {
                        stream = streams[semantic];

                        // get vertex stream to typed view subarray
                        const subarray = new stream.typeArrayType(stream.buffer.buffer, stream.elementByteSize * stream.count);
                        const totalComponents = mesh.getVertexStream(semantic, subarray) * stream.numComponents;
                        stream.count += totalComponents;

                        // transform position, normal and tangent to world space
                        if (!dynamic && stream.numComponents >= 3) {
                            if (semantic === SEMANTIC_POSITION) {
                                const m = transform.data;
                                const m0 = m[0];
                                const m1 = m[1];
                                const m2 = m[2];
                                const m4 = m[4];
                                const m5 = m[5];
                                const m6 = m[6];
                                const m8 = m[8];
                                const m9 = m[9];
                                const m10 = m[10];
                                const m12 = m[12];
                                const m13 = m[13];
                                const m14 = m[14];

                                let x, y, z;

                                for (let j = 0; j < totalComponents; j += stream.numComponents) {
                                    x = subarray[j];
                                    y = subarray[j + 1];
                                    z = subarray[j + 2];

                                    // mat4.transformVector
                                    subarray[j] = x * m0 + y * m4 + z * m8 + m12;
                                    subarray[j + 1] = x * m1 + y * m5 + z * m9 + m13;
                                    subarray[j + 2] = x * m2 + y * m6 + z * m10 + m14;
                                }
                            } else if (semantic === SEMANTIC_NORMAL || semantic === SEMANTIC_TANGENT) {
                                let flipHandedness = false;
                                if (semantic === SEMANTIC_NORMAL) {
                                    // handle non-uniform scale by using transposed inverse matrix to transform vectors
                                    mat3.invertMat4(transform).transpose();
                                } else {
                                    // a tangent is a direction along the surface, so it is transformed by the matrix
                                    // itself, and a matrix which mirrors the mesh flips the handedness stored in w
                                    mat3.setFromMat4(transform);
                                    flipHandedness = stream.numComponents > 3 && transform.scaleSign < 0;
                                }

                                const [m0, m1, m2, m3, m4, m5, m6, m7, m8] = mat3.data;
                                let x, y, z;

                                for (let j = 0; j < totalComponents; j += stream.numComponents) {
                                    x = subarray[j];
                                    y = subarray[j + 1];
                                    z = subarray[j + 2];

                                    // mat3.transformVector
                                    subarray[j] = x * m0 + y * m3 + z * m6;
                                    subarray[j + 1] = x * m1 + y * m4 + z * m7;
                                    subarray[j + 2] = x * m2 + y * m5 + z * m8;

                                    if (flipHandedness) {
                                        subarray[j + 3] = -subarray[j + 3];
                                    }
                                }
                            }
                        }
                    }
                }

                // bone index is mesh index
                if (dynamic) {
                    stream = streams[SEMANTIC_BLENDINDICES];
                    for (let j = 0; j < numVerts; j++) {
                        stream.buffer[stream.count++] = i;
                    }
                }

                // index buffer
                if (mesh.primitive[0].indexed) {
                    indexBase = mesh.primitive[0].base;
                    indexBaseVertex = mesh.primitive[0].baseVertex || 0;
                    numIndices = mesh.primitive[0].count;

                    // source index buffer data mapped to its format
                    const srcFormat = mesh.indexBuffer[0].getFormat();
                    indexData = new typedArrayIndexFormats[srcFormat](mesh.indexBuffer[0].storage);

                } else { // non-indexed

                    indexBaseVertex = 0;

                    const primitiveType = mesh.primitive[0].type;
                    if (primitiveType === PRIMITIVE_TRIFAN || primitiveType === PRIMITIVE_TRISTRIP) {
                        if (mesh.primitive[0].count === 4) {
                            indexBase = 0;
                            numIndices = 6;
                            indexData = primitiveType === PRIMITIVE_TRIFAN ? _triFanIndices : _triStripIndices;
                        } else {
                            numIndices = 0;
                            continue;
                        }
                    }
                }

                for (let j = 0; j < numIndices; j++) {
                    indices[j + indexOffset] = indexData[indexBase + j] + indexBaseVertex + verticesOffset;
                }

                indexOffset += numIndices;
                verticesOffset += numVerts;
            }

            // Create mesh
            mesh = new Mesh(this.device);
            for (semantic in streams) {
                stream = streams[semantic];
                mesh.setVertexStream(semantic, stream.buffer, stream.numComponents, undefined, stream.dataType, stream.normalize);
            }

            if (indices.length > 0) {
                mesh.setIndices(indices);
            }

            mesh.update(PRIMITIVE_TRIANGLES, false);

            // Patch the material
            if (dynamic) {
                material = material.clone();
                material.update();
            }

            // Create meshInstance
            const batchedMeshInstance = new MeshInstance(mesh, material, this.rootNode);
            const sourceMeshInstance = batch.origMeshInstances[0];

            batchedMeshInstance.castShadows = sourceMeshInstance.castShadows;
            batchedMeshInstance.shadowCascadeMask = sourceMeshInstance.shadowCascadeMask;

            // copy the parameters through setParameter, which splits them between the scope and the
            // material uniform buffer for the material of the batch
            for (const [name, parameter] of sourceMeshInstance.parameters) {
                batchedMeshInstance.setParameter(name, parameter.data);
            }
            batchedMeshInstance.layer = sourceMeshInstance.layer;
            batchedMeshInstance._shaderDefs = sourceMeshInstance._shaderDefs;
            batchedMeshInstance.batching = true;

            // meshInstance culling - don't cull UI elements, as they use custom culling Component.isVisibleForCamera
            batchedMeshInstance.cull = sourceMeshInstance.cull;
            const batchGroup = this._batchGroups[batchGroupId];
            if (batchGroup && batchGroup._ui) {
                batchedMeshInstance.cull = false;
            }

            if (dynamic) {
                // Create skinInstance
                const nodes = [];
                for (let i = 0; i < batch.origMeshInstances.length; i++) {
                    nodes.push(batch.origMeshInstances[i].node);
                }
                batchedMeshInstance.skinInstance = new SkinBatchInstance(this.device, nodes, this.rootNode);
            }

            // disable aabb update, gets updated manually by batcher
            batchedMeshInstance._updateAabb = false;

            batchedMeshInstance.drawOrder = sourceMeshInstance.drawOrder;
            batchedMeshInstance.stencilFront = sourceMeshInstance.stencilFront;
            batchedMeshInstance.stencilBack = sourceMeshInstance.stencilBack;
            batchedMeshInstance.flipFacesFactor = getScaleSign(sourceMeshInstance);

            // assigning this prepares the batched mesh for the render style, generating its
            // wireframe indices or points primitive as needed
            batchedMeshInstance.renderStyle = sourceMeshInstance.renderStyle;

            batch.meshInstance = batchedMeshInstance;
            batch.updateBoundingBox();
        }

        this._stats.createTime += now() - time;

        return batch;
    }

    /**
     * Updates bounding boxes for all dynamic batches. Called automatically.
     *
     * @ignore
     */
    updateAll() {
        // TODO: only call when needed. Applies to skinning matrices as well

        if (this._dirtyGroups.length > 0) {
            this.generate(this._dirtyGroups);
        }

        const time = now();

        for (let i = 0; i < this._batchList.length; i++) {
            if (!this._batchList[i].dynamic) continue;
            this._batchList[i].updateBoundingBox();
        }

        this._stats.updateLastFrameTime = now() - time;
    }

    clone(batch, clonedMeshInstances) {
        Debug.removed('BatchManager#clone was removed. There is no replacement, as the method was unused and had no supported use case.');
    }

    /**
     * Removes the batch model from all layers and destroys it.
     *
     * @param {Batch} batch - A batch object.
     * @private
     */
    destroyBatch(batch) {
        batch.destroy(this.scene, this._batchGroups[batch.batchGroupId].layers);
    }
}

export { BatchManager };
