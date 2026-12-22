import { Mat4 } from '../../core/math/mat4.js';
import { Quat } from '../../core/math/quat.js';
import { Vec3 } from '../../core/math/vec3.js';
import { OrientedBox } from '../../core/shape/oriented-box.js';
import { SKYTYPE_INFINITE } from '../constants.js';
import { skyHeight } from '../skybox/sky-height.js';
import { SkyRotation } from './sky-rotation.js';
import { ENVATLAS_LEVELS } from './sky.js';

/**
 * @import { Mat3 } from '../../core/math/mat3.js'
 * @import { Sky } from './sky.js'
 * @import { SkySettings } from '../skybox/sky-settings.js'
 */

/**
 * The background: the sky drawn behind the scene, with its brightness, rotation, blur and
 * projection. The scene has one at {@link Scene#background}.
 *
 * It only draws, and lights nothing. The sky lighting the scene is {@link Scene#environment},
 * which can be given the same sky. The background is drawn when {@link featureBackground} is
 * installed, otherwise its settings are kept, and nothing is drawn. A camera can opt out of
 * drawing it, see {@link CameraComponent#renderBackground}.
 *
 * @category Graphics
 * @example
 * // light the scene by a sky, and draw it blurred
 * const sky = new ImageSky({ envLighting: envLightingAsset.resource });
 * app.scene.environment.sky = sky;
 * app.scene.background.sky = sky;
 * app.scene.background.blur = 0.4;
 * @example
 * // project the sky onto a dome 100 units wide and 27.5 high, standing on the ground, as it was
 * // captured from 2 units above the ground
 * const { background } = app.scene;
 * const halfExtents = new Vec3(50, 13.75, 50);
 * background.projection = SKYTYPE_DOME;
 * background.projectionBox = new OrientedBox(new Mat4().setTranslate(0, halfExtents.y, 0), halfExtents);
 * background.center = new Vec3(0, 2 / halfExtents.y - 1, 0);
 */
class Background {
    /**
     * The sky drawn. With null, the default, no background is drawn.
     *
     * @type {Sky|null}
     */
    sky = null;

    /**
     * The brightness of the drawn sky. Defaults to 1. Unused if {@link Scene#physicalUnits} is
     * true.
     */
    intensity = 1;

    /**
     * The brightness of the drawn sky in lux (lm/m^2), used instead of {@link intensity} when
     * {@link Scene#physicalUnits} is true. Defaults to 20000, a sunny day.
     */
    luminance = 20000;

    /**
     * How blurred the sky is drawn, from 0, sharp, to 1, as blurred as the reflection of a material
     * with a roughness of 1. Defaults to 0. See also {@link setBlurLevel}.
     */
    blur = 0;

    /**
     * Brightens the parts of the sky clipped by its texture format, such as the sun, for them to
     * bloom. An 8-bit HDR texture holds brightness up to 64, and the values at that limit are
     * multiplied. Defaults to 1.
     */
    highlightMultiplier = 1;

    /**
     * Whether a sky projected onto a dome or a box writes its depth, for the effects based on
     * depth, such as depth of field. The depth is written to the scene depth texture during the
     * scene pass or a depth prepass. Defaults to false.
     *
     * Note: When a depth prepass is used, the Sky Layer must be ordered before the Depth layer,
     * which is the final layer used in the prepass.
     */
    depthWrite = false;

    /**
     * The strength of the fisheye projection, from 0, the perspective projection of the camera, to
     * 1. Defaults to 0. Only used with {@link SKYTYPE_INFINITE} and a perspective camera.
     */
    fisheye = 0;

    /** @private */
    _rotation = new SkyRotation();

    /**
     * @type {string}
     * @private
     */
    _projection = SKYTYPE_INFINITE;

    /** @private */
    _projectionBox = new OrientedBox();

    /** @private */
    _center = new Vec3();

    /**
     * The settings of {@link Scene#sky}, when they place the dome or the box: their node and center
     * are used instead of the projection box and the center. They take the placement over when they
     * are set, and give it up when it is set here.
     *
     * @type {SkySettings|null}
     * @ignore
     */
    _skySettings = null;

    /**
     * The render settings of the scene, when they placed the dome or the box, for the settings of
     * {@link Scene#sky} to place it the same if they are used afterwards.
     *
     * @type {object|null}
     * @ignore
     */
    _renderSettings = null;

    /**
     * Sets the rotation of the drawn sky. Defaults to {@link Quat.IDENTITY}.
     *
     * @type {Quat}
     */
    set rotation(value) {
        this._rotation.value.copy(value);
    }

    /**
     * Gets the rotation of the drawn sky.
     *
     * @type {Quat}
     */
    get rotation() {
        return this._rotation.value;
    }

    /**
     * The matrix the shaders apply the rotation with.
     *
     * @type {Mat3}
     * @ignore
     */
    get rotationMatrix() {
        return this._rotation.matrix;
    }

    /**
     * Sets the shape the sky is projected onto. Can be:
     *
     * - {@link SKYTYPE_INFINITE}: infinitely far away.
     * - {@link SKYTYPE_DOME}: a dome with a flat floor, generally suitable for exteriors.
     * - {@link SKYTYPE_BOX}: a box, generally suitable for interiors.
     *
     * A dome or a box is placed by {@link projectionBox}, and the scene stands on its floor.
     * Defaults to {@link SKYTYPE_INFINITE}.
     *
     * @type {string}
     */
    set projection(value) {
        this._projection = value;
        this._placed();
    }

    /**
     * Gets the shape the sky is projected onto.
     *
     * @type {string}
     */
    get projection() {
        return this._projection;
    }

    /**
     * Sets the box a dome or a box projection fills, in world space, with the floor at its bottom
     * face. The box is used as given, not copied, so moving it moves the background. Defaults to a
     * box with sides of 1 centered at the origin.
     *
     * @type {OrientedBox}
     */
    set projectionBox(value) {
        this._projectionBox = value;
        this._placed();
    }

    /**
     * Gets the box a dome or a box projection fills.
     *
     * @type {OrientedBox}
     */
    get projectionBox() {
        return this._projectionBox;
    }

    /**
     * Sets the point the sky was captured from, such as the top of the tripod of the camera, which a
     * dome or a box is projected from. Given in the space of {@link projectionBox}, from -1 to 1
     * along each of its axes. Defaults to (0, 0, 0), the center of the box.
     *
     * @type {Vec3}
     */
    set center(value) {
        this._center.copy(value);
        this._placed();
    }

    /**
     * Gets the point the sky was captured from.
     *
     * @type {Vec3}
     */
    get center() {
        return this._center;
    }

    /**
     * Sets {@link blur} to a level of the environment lighting of the sky, from 0, sharp, to
     * {@link Sky#blurLevels}. A blur of a whole level is the fastest to draw. Set the sky first, as
     * the number of levels can depend on it.
     *
     * @param {number} level - The level.
     */
    setBlurLevel(level) {
        this.blur = level / (this.sky?.blurLevels ?? ENVATLAS_LEVELS);
    }

    /**
     * The placement was set here, so it no longer comes from elsewhere.
     *
     * @private
     */
    _placed() {
        this._skySettings = null;
        this._renderSettings = null;
    }

    /**
     * Applies the render settings of a scene placing the sky. They give the transform of a mesh with
     * a width and depth of 1 standing on its origin, and the center in its space.
     *
     * @param {object} render - The render settings.
     * @ignore
     */
    applySettings(render) {
        const type = render.skyType ?? SKYTYPE_INFINITE;
        const height = skyHeight(type);
        const scale = new Vec3(render.skyMeshScale ?? [1, 1, 1]);
        const rotation = new Quat().setFromEulerAngles(new Vec3(render.skyMeshRotation ?? [0, 0, 0]));
        const halfExtents = new Vec3(scale.x, scale.y * height, scale.z).mulScalar(0.5);

        // from the middle of the floor to the middle of the box
        const position = rotation.transformVector(new Vec3(0, halfExtents.y, 0));
        position.add(new Vec3(render.skyMeshPosition ?? [0, 0, 0]));

        const center = render.skyCenter ?? [0, 1, 0];
        this.projection = type;
        this.projectionBox = new OrientedBox(new Mat4().setTRS(position, rotation, Vec3.ONE), halfExtents);
        this.center = new Vec3(center[0] * 2, center[1] * 2 / height - 1, center[2] * 2);
        this.depthWrite = render.skyDepthWrite ?? false;
        this._renderSettings = render;
    }
}

export { Background };
