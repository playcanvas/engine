// The ground of the desert, all the way to the horizon.
//
// It is drawn as squares of the same grid of triangles, all in one draw call. A square next to the camera is a
// few meters wide, which is fine enough for the ruts of the tires to be real geometry, and each further level
// is twice as large. Every level covers a fixed range, and before its far end the vertices slide onto those of
// the next one, so nothing pops and no seam opens - see `sand-surface.mjs`, which also has how it looks.
//
// Strugar, "Continuous Distance-Dependent Level of Detail for Rendering Heightmaps", 2009.

import {
    BUFFER_DYNAMIC,
    BoundingBox,
    Color,
    Entity,
    Frustum,
    Mat4,
    Mesh,
    MeshInstance,
    SEMANTIC_ATTR12,
    SHADERLANGUAGE_GLSL,
    SHADERLANGUAGE_WGSL,
    StandardMaterial,
    TYPE_FLOAT32,
    Vec3,
    VertexBuffer,
    VertexFormat
} from 'playcanvas';

import { duneFieldChunks } from './dune-field.mjs';
import { createSandChunks } from './sand-surface.mjs';

/**
 * @import { AppBase, CameraComponent, GraphicsDevice, Texture } from 'playcanvas'
 * @import { DuneField } from './dune-field.mjs'
 */

// the quads across a square, the size of the smallest square in meters, and how many sizes there are
const QUADS = 64;
const SMALLEST = 6.4;
const LEVELS = 11;

// How far each size is used, in its own size. It has to reach far enough for a square to end up next to
// nothing but squares of its own size and of the ones next to it.
const RANGE = 3.6;

const MAX_SQUARES = 1024;

/**
 * Creates the grid of a square, from 0 to 1 along x and z.
 *
 * @param {GraphicsDevice} device - The graphics device.
 * @returns {Mesh} The mesh.
 */
const createGrid = (device) => {
    const positions = [];
    const normals = [];
    const indices = [];
    for (let z = 0; z <= QUADS; z++) {
        for (let x = 0; x <= QUADS; x++) {
            positions.push(x / QUADS, 0, z / QUADS);
            normals.push(0, 1, 0);
            if (x < QUADS && z < QUADS) {
                const i = z * (QUADS + 1) + x;
                const j = i + QUADS + 1;

                // the diagonals mirror each other, so four quads fold into one of the next size
                if ((x + z) % 2 === 0) {
                    indices.push(i, j, j + 1, i, j + 1, i + 1);
                } else {
                    indices.push(i, j, i + 1, i + 1, j, j + 1);
                }
            }
        }
    }
    const mesh = new Mesh(device);
    mesh.setPositions(positions);
    mesh.setNormals(normals);
    mesh.setIndices(indices);
    mesh.update();
    return mesh;
};

const _viewProjection = new Mat4();
const _box = new BoundingBox();
const _bounds = [0, 0];

/**
 * The ground.
 */
export class SandTerrain {
    /**
     * @param {AppBase} app - The application.
     * @param {DuneField} field - The desert.
     * @param {Texture} ripples - The ripples, see `createSandRipples`.
     */
    constructor(app, field, ripples) {
        const device = app.graphicsDevice;
        this.device = device;
        this.field = field;
        this._frustum = new Frustum();
        this._eye = new Vec3();
        this._count = 0;
        this._squares = new Float32Array(MAX_SQUARES * 4);

        // the smallest and the largest size there is are the same for any camera
        this._ranges = Array.from({ length: LEVELS }, (_, level) => SMALLEST * 2 ** level * RANGE);

        const material = new StandardMaterial();
        material.name = 'Sand';
        material.useMetalness = true;
        material.metalness = 0;
        material.roughness = 1;
        material.useEnvironment = true;
        material.specular = Color.BLACK;
        const chunks = createSandChunks(duneFieldChunks);
        const glsl = material.getShaderChunks(SHADERLANGUAGE_GLSL);
        const wgsl = material.getShaderChunks(SHADERLANGUAGE_WGSL);
        Object.entries(chunks.glsl).forEach(([name, code]) => glsl.set(name, code));
        Object.entries(chunks.wgsl).forEach(([name, code]) => wgsl.set(name, code));
        material.shaderChunksVersion = '3.0';
        material.setAttribute('sandNode', SEMANTIC_ATTR12);
        this.material = material;

        /** The color of the sand, linear. */
        this.color = new Color(0.5, 0.262, 0.112);

        /** The color of the sand from below the surface, linear. */
        this.deepColor = new Color(0.4, 0.182, 0.068);

        /** The light the lit sand around sends into the hollows, linear. */
        this.bounce = new Color(0.1, 0.05, 0.02);

        material.setParameter('sandRippleMap', ripples);
        material.setParameter('duneSurfaceMap', field.surfaceMap);
        this._eyeValue = new Float32Array(4);
        this._shelter = new Mat4();
        this.setShelter(null);
        this.refresh();

        const format = new VertexFormat(device, [{ semantic: SEMANTIC_ATTR12, components: 4, type: TYPE_FLOAT32 }]);
        this._instances = new VertexBuffer(device, format, MAX_SQUARES, {
            usage: BUFFER_DYNAMIC,
            data: this._squares.buffer
        });
        this.meshInstance = new MeshInstance(createGrid(device), material);
        this.meshInstance.setInstancing(this._instances);
        this.meshInstance.castShadows = false;
        this.meshInstance.cull = false;

        this.entity = new Entity('Sand');
        this.entity.addComponent('render', { meshInstances: [this.meshInstance], castShadows: false });
        app.root.addChild(this.entity);
    }

    /**
     * Passes the colors on, after any of them has changed.
     */
    refresh() {
        const { material, color, deepColor, bounce } = this;
        material.setParameter('sandColor', [color.r, color.g, color.b]);
        material.setParameter('sandDeepColor', [deepColor.r, deepColor.g, deepColor.b]);
        material.setParameter('sandBounce', [bounce.r, bounce.g, bounce.b]);
        material.update();
    }

    /**
     * Sets what keeps the light of the sky off the ground under it, as a box.
     *
     * @param {Mat4|null} transform - Its place in the world, with its underside in the middle, or null for none.
     * @param {Vec3} [size] - Half of its size.
     */
    setShelter(transform, size = Vec3.ZERO) {
        if (transform) {
            this._shelter.copy(transform).invert();
        } else {
            this._shelter.setTranslate(0, 1e5, 0);
        }
        this.material.setParameter('sandShelter', this._shelter.data);
        this.material.setParameter('sandShelterSize', [size.x, size.y, size.z]);
    }

    /**
     * Whether a square is anywhere closer than a distance, along the ground.
     *
     * @param {number} x - The x coordinate of its corner.
     * @param {number} z - The z coordinate of its corner.
     * @param {number} size - Its size.
     * @param {number} distance - The distance.
     * @returns {boolean} True if it is.
     * @private
     */
    _isWithin(x, z, size, distance) {
        const dx = Math.max(x - this._eye.x, this._eye.x - x - size, 0);
        const dz = Math.max(z - this._eye.z, this._eye.z - z - size, 0);
        return dx * dx + dz * dz < distance * distance;
    }

    /**
     * Adds a square, or the four halves of it if the camera is close enough for them.
     *
     * @param {number} x - The x coordinate of its corner.
     * @param {number} z - The z coordinate of its corner.
     * @param {number} level - Which size it is.
     * @private
     */
    _add(x, z, level) {
        const size = SMALLEST * 2 ** level;
        this.field.boundsOf(x, z, size, _bounds);
        const [low, high] = _bounds;
        _box.center.set(x + size / 2, (low + high) / 2, z + size / 2);
        _box.halfExtents.set(size / 2, (high - low) / 2 + 0.5, size / 2);
        if (!this._frustum.containsAabb(_box)) {
            return;
        }
        if (level > 0 && this._isWithin(x, z, size, this._ranges[level - 1])) {
            const half = size / 2;
            this._add(x, z, level - 1);
            this._add(x + half, z, level - 1);
            this._add(x, z + half, level - 1);
            this._add(x + half, z + half, level - 1);
        } else if (this._count < MAX_SQUARES) {
            const { _squares } = this;
            const o = this._count++ * 4;
            _squares[o] = x;
            _squares[o + 1] = z;
            _squares[o + 2] = size;

            // the largest size never slides
            _squares[o + 3] = level === LEVELS - 1 ? 1e6 : RANGE;
        }
    }

    /**
     * Picks the squares to draw.
     *
     * @param {CameraComponent} camera - The camera, in its place for this frame.
     */
    update(camera) {
        const position = camera.entity.getPosition();
        this._eye.copy(position);
        _viewProjection.mul2(camera.projectionMatrix, camera.viewMatrix);
        this._frustum.setFromMat4(_viewProjection);

        this._count = 0;
        const top = LEVELS - 1;
        const size = SMALLEST * 2 ** top;
        const reach = Math.min(camera.farClip, 9000);
        for (let j = Math.floor((position.z - reach) / size); j <= Math.floor((position.z + reach) / size); j++) {
            for (let i = Math.floor((position.x - reach) / size); i <= Math.floor((position.x + reach) / size); i++) {
                this._add(i * size, j * size, top);
            }
        }

        this._instances.unlock(0, this._count * 16);
        this.meshInstance.instancingCount = this._count;
        this._eyeValue.set([position.x, position.y, position.z, 0]);
        this.material.setParameter('sandEye', this._eyeValue);
    }

    /**
     * How many squares were drawn the last time.
     *
     * @type {number}
     */
    get count() {
        return this._count;
    }

    destroy() {
        this.entity.destroy();
        this._instances.destroy();
        this.material.destroy();
    }
}
