import { Vec3 } from '../../core/math/vec3.js';
import { OrientedBox } from '../../core/shape/oriented-box.js';
import { SKYTYPE_INFINITE } from '../constants.js';
import { SkyRotation } from './sky-rotation.js';

/**
 * @import { Mat3 } from '../../core/math/mat3.js'
 * @import { Quat } from '../../core/math/quat.js'
 * @import { Sky } from './sky.js'
 */

/**
 * The environment lighting: the sky that lights the materials with its ambient light and
 * reflections, with its brightness, rotation and projection. The scene has one at
 * {@link Scene#environment}.
 *
 * It only lights, and draws nothing. The sky drawn behind the scene is {@link Scene#background},
 * which can be given the same sky.
 *
 * @category Graphics
 * @example
 * // light the scene from a prefiltered environment, half as bright and turned by 90 degrees
 * const { environment } = app.scene;
 * environment.sky = new ImageSky({ envLighting: envLightingAsset.resource });
 * environment.intensity = 0.5;
 * environment.rotation = new Quat().setFromEulerAngles(0, 90, 0);
 * @example
 * // line the reflections up with the walls of a room 10 units wide, 3 high and 8 deep, standing on
 * // the ground, whose sky was captured from its middle
 * const { environment } = app.scene;
 * environment.projection = SKYTYPE_BOX;
 * environment.projectionBox = new OrientedBox(new Mat4().setTranslate(0, 1.5, 0), new Vec3(5, 1.5, 4));
 */
class Environment {
    /**
     * The sky the scene is lit by. With null, the default, there is no environment lighting, and
     * the materials are lit by {@link Scene#ambientLight} instead.
     *
     * @type {Sky|null}
     */
    sky = null;

    /**
     * The brightness of the lighting. Defaults to 1. Unused if {@link Scene#physicalUnits} is true.
     */
    intensity = 1;

    /**
     * The brightness of the lighting in lux (lm/m^2), used instead of {@link intensity} when
     * {@link Scene#physicalUnits} is true. Defaults to 20000, a sunny day, which suits the default
     * aperture, shutter and sensitivity of a camera.
     */
    luminance = 20000;

    /**
     * The shape the reflections are projected onto. Can be:
     *
     * - {@link SKYTYPE_INFINITE}: infinitely far away, so they only depend on the direction.
     * - {@link SKYTYPE_BOX}: the box at {@link projectionBox}, generally suitable for interiors. The
     * reflections line up with its walls, as seen from each point inside it.
     *
     * A dome is not supported, and is handled as infinite. The ambient light is not projected. A
     * material with a projection of its own, see {@link StandardMaterial#cubeMapProjection}, uses
     * that instead. Defaults to {@link SKYTYPE_INFINITE}.
     *
     * @type {string}
     */
    projection = SKYTYPE_INFINITE;

    /**
     * The box the reflections are projected onto with {@link SKYTYPE_BOX}, in world space. It is
     * used as given, not copied, so it can be shared with {@link Background#projectionBox}, and
     * moving it moves the reflections. Defaults to a box with sides of 1 centered at the origin.
     *
     * @type {OrientedBox}
     */
    projectionBox = new OrientedBox();

    /** @private */
    _center = new Vec3();

    /** @private */
    _rotation = new SkyRotation();

    /**
     * Sets the point the sky was captured from. Given in the space of {@link projectionBox}, from
     * -1 to 1 along each of its axes. Defaults to (0, 0, 0), the center of the box.
     *
     * @type {Vec3}
     */
    set center(value) {
        this._center.copy(value);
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
     * Sets the rotation of the lighting. Defaults to {@link Quat.IDENTITY}.
     *
     * @type {Quat}
     */
    set rotation(value) {
        this._rotation.value.copy(value);
    }

    /**
     * Gets the rotation of the lighting.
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
}

export { Environment };
