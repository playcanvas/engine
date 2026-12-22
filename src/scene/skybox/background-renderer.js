import { Quat } from '../../core/math/quat.js';
import { Vec3 } from '../../core/math/vec3.js';
import { LAYERID_SKYBOX, SKYTYPE_INFINITE } from '../constants.js';
import { GraphNode } from '../graph-node.js';
import { FisheyeProjection } from '../graphics/fisheye-projection.js';
import { SkyGeometry } from './sky-geometry.js';
import { SkyMesh } from './sky-mesh.js';

/**
 * @import { CameraComponent } from '../../framework/components/camera/component.js'
 * @import { Background } from '../sky/background.js'
 * @import { EventHandle } from '../../core/event-handle.js'
 * @import { GraphicsDevice } from '../../platform/graphics/graphics-device.js'
 * @import { Scene } from '../scene.js'
 * @import { Texture } from '../../platform/graphics/texture.js'
 */

const _worldCenter = new Vec3();
const _floor = new Vec3();
const _rotation = new Quat();

/**
 * Draws the {@link Background} of the scene, which only holds values. Once a frame the renderer
 * calls {@link update}, which brings a hidden mesh instance on the skybox layer in line with it: it
 * creates or removes the mesh, recreates it when the shader of the sky or its projection changes,
 * and otherwise only sets the values of its material. Installed by the background feature, without
 * which nothing is drawn.
 *
 * @ignore
 */
class BackgroundRenderer {
    /**
     * The mesh of the sky being drawn, or null when no sky is drawn.
     *
     * @type {SkyMesh|null}
     */
    skyMesh = null;

    /**
     * The scene the sky mesh belongs to.
     *
     * @type {Scene|null}
     * @private
     */
    _scene = null;

    /**
     * The per camera prerender event of the scene, which sets the fisheye values for each camera.
     *
     * @type {EventHandle|null}
     * @private
     */
    _preRenderEvt = null;

    /**
     * Created for the first sky drawn with a fisheye projection.
     *
     * @type {FisheyeProjection|null}
     * @private
     */
    _fisheyeProj = null;

    /** @private */
    _centerArray = new Float32Array(3);

    /**
     * Places the dome or the box to fill the projection box of the background.
     *
     * @private
     */
    _node = new GraphNode('Background');

    /**
     * The texture the sky displays, given to the set:skybox event of the scene when it changes.
     *
     * @type {Texture|null}
     * @private
     */
    _displayedTexture = null;

    /**
     * @param {GraphicsDevice} device - The graphics device.
     */
    constructor(device) {
        this.device = device;
        this._projectedSkydomeCenterId = device.scope.resolve('projectedSkydomeCenter');
    }

    destroy() {
        this._destroyMesh();
    }

    /**
     * Brings the drawing of the sky in line with the settings of the scene. Called once a frame,
     * before the layer composition is updated, as it can add and remove a mesh instance.
     *
     * @param {Scene} scene - The scene being rendered.
     */
    update(scene) {
        const { background } = scene;
        const { projection } = background;
        const layer = scene.layers.getLayerById(LAYERID_SKYBOX);
        const sky = layer ? scene._drawnSky : null;
        const node = background._skySettings?.node ?? this._node;

        // a mesh no longer matching the background is recreated
        let skyMesh = this.skyMesh;
        if (skyMesh && (!sky || skyMesh.shaderKey !== sky.shaderKey || skyMesh.type !== projection || skyMesh.node !== node || skyMesh.skyLayer !== layer || this._scene !== scene)) {
            this._destroyMesh();
            skyMesh = null;
        }

        let created = false;
        if (!skyMesh && sky) {
            created = true;
            skyMesh = new SkyMesh(this.device, scene, layer, node, sky, projection);
            this.skyMesh = skyMesh;
            this._scene = scene;
            this._preRenderEvt = scene.on('prerender', this._onPreRender, this);
        }

        // the texture displayed, given to the event when the sky is created or starts displaying
        // another texture
        const texture = sky ? sky.getDisplayedTexture(background.blur) : null;
        if (created || texture !== this._displayedTexture) {
            this._displayedTexture = texture;
            if (texture) {
                scene.fire('set:skybox', texture);
            }
        }

        if (skyMesh) {
            const material = skyMesh.meshInstance.material;

            if (skyMesh.depthWrite !== background.depthWrite) {
                skyMesh.depthWrite = background.depthWrite;
            }

            const fisheye = background.fisheye > 0 && projection === SKYTYPE_INFINITE;
            if (skyMesh.fisheye !== fisheye) {
                skyMesh.fisheye = fisheye;
                material.setDefine('SKY_FISHEYE', fisheye);
                material.update();
            }

            // another sky of the same shader only sets its own values
            skyMesh.sky = sky;
            skyMesh.updateParameters(scene);

            if (projection !== SKYTYPE_INFINITE) {
                this._updatePlacement(background);
            }
        }
    }

    /**
     * Places the dome or the box, and sets the point in world space it is projected from.
     *
     * @param {Background} background - The background.
     * @private
     */
    _updatePlacement(background) {
        const settings = background._skySettings;
        if (settings) {

            // the node of the mesh is the one of the settings, and the center is relative to it
            settings.node.getWorldTransform().transformPoint(settings.center, _worldCenter);

        } else {

            const { projectionBox, center, projection } = background;
            const { worldTransform, halfExtents } = projectionBox;

            // the mesh stands on its origin, so it goes to the middle of the bottom face
            worldTransform.transformPoint(_floor.set(0, -halfExtents.y, 0), _floor);
            this._node.setLocalPosition(_floor);
            this._node.setLocalRotation(_rotation.setFromMat4(worldTransform));
            this._node.setLocalScale(
                halfExtents.x * 2,
                halfExtents.y * 2 / SkyGeometry.height(projection),
                halfExtents.z * 2
            );

            worldTransform.transformPoint(_worldCenter.mul2(center, halfExtents), _worldCenter);
        }

        const centerArray = this._centerArray;
        centerArray[0] = _worldCenter.x;
        centerArray[1] = _worldCenter.y;
        centerArray[2] = _worldCenter.z;
        this._projectedSkydomeCenterId.setValue(centerArray);
    }

    /** @private */
    _destroyMesh() {
        this._preRenderEvt?.off();
        this._preRenderEvt = null;
        this.skyMesh?.destroy();
        this.skyMesh = null;
        this._scene = null;
    }

    /**
     * Sets the fisheye values of the sky material for the camera about to render.
     *
     * @param {CameraComponent} cameraComponent - The camera about to render.
     * @private
     */
    _onPreRender(cameraComponent) {
        const skyMesh = this.skyMesh;
        if (skyMesh?.fisheye) {
            const camera = cameraComponent.camera;
            const proj = this._fisheyeProj ??= new FisheyeProjection();
            proj.update(this._scene.background.fisheye, camera.fov, camera.projectionMatrix);

            const material = skyMesh.meshInstance.material;
            material.setParameter('fisheye_k', proj.k);
            material.setParameter('fisheye_invK', proj.invK);
            material.setParameter('fisheye_projMat00', proj.projMat00);
            material.setParameter('fisheye_projMat11', proj.projMat11);
        }
    }
}

export { BackgroundRenderer };
