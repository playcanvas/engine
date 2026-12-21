import { Vec3 } from '../../core/math/vec3.js';
import { LAYERID_SKYBOX, SKYTYPE_INFINITE } from '../constants.js';
import { FisheyeProjection } from '../graphics/fisheye-projection.js';
import { SkyMesh } from './sky-mesh.js';

/**
 * @import { CameraComponent } from '../../framework/components/camera/component.js'
 * @import { EventHandle } from '../../core/event-handle.js'
 * @import { GraphicsDevice } from '../../platform/graphics/graphics-device.js'
 * @import { Scene } from '../scene.js'
 */

const _worldCenter = new Vec3();

/**
 * Draws the sky behind the scene, as set up by the {@link Sky} of the scene and its skybox
 * textures. The sky only holds settings; once a frame the renderer calls {@link update}, which
 * brings a hidden mesh instance on the skybox layer in line with them: it creates or removes the
 * mesh, recreates it when the texture it displays or the type of the sky changes, and otherwise
 * only sets the values of its material. Installed by the background feature, without which
 * nothing is drawn.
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
        const sky = scene.sky;
        const layer = scene.layers.getLayerById(LAYERID_SKYBOX);
        const texture = sky.enabled && layer ? scene._getSkyboxTex() : null;

        // a mesh no longer matching the settings is recreated
        let skyMesh = this.skyMesh;
        if (skyMesh && (skyMesh.texture !== texture || skyMesh.type !== sky.type || skyMesh.skyLayer !== layer || this._scene !== scene)) {
            this._destroyMesh();
            skyMesh = null;
        }

        if (!skyMesh && texture) {
            skyMesh = new SkyMesh(this.device, scene, layer, sky.node, texture, sky.type);
            this.skyMesh = skyMesh;
            this._scene = scene;
            this._preRenderEvt = scene.on('prerender', this._onPreRender, this);
            scene.fire('set:skybox', texture);
        }

        if (skyMesh) {
            const material = skyMesh.meshInstance.material;

            if (skyMesh.depthWrite !== sky.depthWrite) {
                skyMesh.depthWrite = sky.depthWrite;
            }

            const fisheye = sky.fisheye > 0 && sky.type === SKYTYPE_INFINITE;
            if (skyMesh.fisheye !== fisheye) {
                skyMesh.fisheye = fisheye;
                material.setDefine('SKY_FISHEYE', fisheye);
                material.update();
            }

            skyMesh.updateParameters(scene);

            // the tripod position is relative to the node, transform it to the world space
            if (sky.type !== SKYTYPE_INFINITE) {
                sky.node.getWorldTransform().transformPoint(sky.center, _worldCenter);
                const centerArray = this._centerArray;
                centerArray[0] = _worldCenter.x;
                centerArray[1] = _worldCenter.y;
                centerArray[2] = _worldCenter.z;
                this._projectedSkydomeCenterId.setValue(centerArray);
            }
        }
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
            proj.update(this._scene.sky.fisheye, camera.fov, camera.projectionMatrix);

            const material = skyMesh.meshInstance.material;
            material.setParameter('fisheye_k', proj.k);
            material.setParameter('fisheye_invK', proj.invK);
            material.setParameter('fisheye_projMat00', proj.projMat00);
            material.setParameter('fisheye_projMat11', proj.projMat11);
        }
    }
}

export { BackgroundRenderer };
