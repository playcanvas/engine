import { Vec3 } from '../../core/math/vec3.js';
import { SKYTYPE_INFINITE } from '../constants.js';
import { GraphNode } from '../graph-node.js';

/**
 * @import { Background } from '../sky/background.js'
 */

/**
 * The settings of {@link Scene#sky}, which set the {@link Background} of the scene. They place a
 * dome or a box by a node instead of its projection box.
 *
 * @ignore
 */
class SkySettings {
    /**
     * @type {Background}
     * @private
     */
    _background;

    /** @private */
    _enabled = true;

    /**
     * The center of the sky.
     *
     * @private
     */
    _center = new Vec3(0, 1, 0);

    /**
     * A graph node with a transform used to render the sky mesh. Adjust the position, rotation and
     * scale of this node to orient the sky mesh. Ignored for {@link SKYTYPE_INFINITE}.
     *
     * @type {GraphNode}
     * @readonly
     */
    node = new GraphNode('SkyMeshNode');

    /**
     * @param {Background} background - The background of the scene.
     */
    constructor(background) {
        this._background = background;

        // continue from the placement the settings of the scene gave the background
        if (background._renderSettings) {
            this.applySettings(background._renderSettings);
        }
    }

    /**
     * Applies the render settings of a scene placing the sky.
     *
     * @param {object} render - The render settings.
     */
    applySettings(render) {
        this.type = render.skyType ?? SKYTYPE_INFINITE;
        this.node.setLocalPosition(new Vec3(render.skyMeshPosition ?? [0, 0, 0]));
        this.node.setLocalEulerAngles(new Vec3(render.skyMeshRotation ?? [0, 0, 0]));
        this.node.setLocalScale(new Vec3(render.skyMeshScale ?? [1, 1, 1]));
        this.depthWrite = render.skyDepthWrite ?? false;
        if (render.skyCenter) {
            // keep the vector, which can be referenced through the center property
            this._center.set(render.skyCenter[0], render.skyCenter[1], render.skyCenter[2]);
        }
    }

    /**
     * Sets whether the sky made of {@link Scene#skybox} and {@link Scene#envAtlas} is rendered.
     * When disabled, the sky is not rendered and its mesh and shader are not created, while it
     * still lights the scene. Defaults to true.
     *
     * @type {boolean}
     * @example
     * // light the scene with the environment atlas, without rendering it as the sky
     * app.scene.envAtlas = envAtlas;
     * app.scene.sky.enabled = false;
     */
    set enabled(value) {
        // the shaders of the materials do not depend on it, as the lighting they use does not change
        this._enabled = value;
    }

    /**
     * Gets whether the sky is rendered.
     *
     * @type {boolean}
     */
    get enabled() {
        return this._enabled;
    }

    /**
     * Sets the type of the sky. Can be:
     *
     * - {@link SKYTYPE_INFINITE}
     * - {@link SKYTYPE_BOX}
     * - {@link SKYTYPE_DOME}
     *
     * Defaults to {@link SKYTYPE_INFINITE}.
     *
     * @type {string}
     */
    set type(value) {
        this._background.projection = value;
        this._background._skySettings = this;
    }

    /**
     * Gets the type of the sky.
     *
     * @type {string}
     */
    get type() {
        return this._background.projection;
    }

    /**
     * Sets the center of the sky. Ignored for {@link SKYTYPE_INFINITE}. Typically only the
     * y-coordinate is used, representing the tripod height. Defaults to (0, 1, 0).
     *
     * @type {Vec3}
     */
    set center(value) {
        this._center.copy(value);
        this._background._skySettings = this;
    }

    /**
     * Gets the center of the sky.
     *
     * @type {Vec3}
     */
    get center() {
        return this._center;
    }

    /**
     * Sets whether depth writing is enabled for the sky. Defaults to false.
     *
     * Writing a depth value for the skydome is supported when its type is not
     * {@link SKYTYPE_INFINITE}. When enabled, the depth is written to the scene depth texture during
     * the scene pass or a depth prepass, allowing subsequent passes to apply depth-based effects,
     * such as Depth of Field.
     *
     * Note: When a depth prepass is used, the Sky Layer must be ordered before
     * the Depth layer, which is the final layer used in the prepass.
     *
     * @type {boolean}
     */
    set depthWrite(value) {
        this._background.depthWrite = value;
    }

    /**
     * Gets whether depth writing is enabled for the sky.
     *
     * @type {boolean}
     */
    get depthWrite() {
        return this._background.depthWrite;
    }

    /**
     * Sets the fisheye projection strength for the sky. The value is in the range [0, 1]:
     *
     * - 0: Standard rectilinear (perspective) projection.
     * - (0, 1]: Increasing barrel distortion, producing a wider field of view.
     *
     * Only supported with {@link SKYTYPE_INFINITE}. Has no effect on dome or box sky types,
     * and has no effect with orthographic cameras. Defaults to 0.
     *
     * @type {number}
     */
    set fisheye(value) {
        this._background.fisheye = value;
    }

    /**
     * Gets the fisheye projection strength for the sky.
     *
     * @type {number}
     */
    get fisheye() {
        return this._background.fisheye;
    }
}

export { SkySettings };
