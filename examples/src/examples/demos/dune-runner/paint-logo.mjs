// The PlayCanvas logo, painted onto a car.
//
// It is worked out from the corners of the logo in the shader of the paint rather than read from a texture, so
// it stays sharp however close the camera gets. It is projected onto the bodywork from the sides, from above or from behind,
// follows its shape that way, and gets covered in dust along with the paint around it.

/**
 * @import { Color } from 'playcanvas'
 */

/**
 * Where a logo goes, in the space of the car.
 *
 * @typedef {object} LogoPlace
 * @property {'sides'|'top'|'back'} from - Where it is painted from. From the sides it ends up on both of them. From
 * the back it is painted a little from above, the way a camera following the car sees it.
 * @property {number[]} at - The middle of it, as x, y and z. How deep it is, seen from there, makes no difference.
 * @property {number} height - How high it is, in meters.
 */

// The corners of the two arrows the logo is made of, with y pointing down. Each starts at the end of its upper
// arm, goes around its tip to the end of its lower arm, and back along the inside.
const ARROWS = [
    [177, 128, 332, 204, 177, 280, 177, 243, 253, 206, 177, 169],
    [332, 229, 177, 305, 332, 377, 332, 340, 256, 303, 332, 266]
];
const MIDDLE = [254.5, 252.5];
const HEIGHT = 249;

// how far down it looks from the back, as the sine and the cosine of the angle
const DOWN = [Math.sin(0.2), Math.cos(0.2)];

/**
 * Writes the distance to an arrow, which is negative inside of it, the same in both shader languages.
 *
 * @param {number[]} corners - Its corners.
 * @param {string} vec2 - The name of the type of a vector.
 * @returns {string} The expression, of a place called q.
 */
const arrowDistance = (corners, vec2) => {
    const [ax, ay, tipX, tipY, bx, by, cx, cy, innerX, innerY, dx, dy] = corners;
    const side = Math.sign(tipX - ax);
    const line = (/** @type {number[]} */ from, /** @type {number[]} */ to, /** @type {number} */ up) => {
        const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
        const x = (Math.abs(to[1] - from[1]) / length) * side;
        const y = (Math.abs(to[0] - from[0]) / length) * up;
        return `dot(q, ${vec2}(${x.toFixed(6)}, ${y.toFixed(6)})) - ${(from[0] * x + from[1] * y).toFixed(4)}`;
    };
    const tip = [tipX, tipY];
    const inner = [innerX, innerY];
    const outside = `max(${line([ax, ay], tip, -1)}, ${line([bx, by], tip, 1)})`;
    const inside = `max(${line([dx, dy], inner, -1)}, ${line([cx, cy], inner, 1)})`;
    const back = `(${ax.toFixed(1)} - q.x) * ${side.toFixed(1)}`;
    return `max(max(${outside}, ${back}), -(${inside}))`;
};

/**
 * Writes the shader code which paints the logo, for `applyDesertLight`.
 *
 * @param {LogoPlace[]} places - Where it goes.
 * @param {Color} color - Its color, linear.
 * @returns {{ glsl: string, wgsl: string }} The code in both shader languages.
 */
export const createLogoPaint = (places, color) => {
    const write = (/** @type {string} */ vec2, /** @type {string} */ vec3) => {
        // what each way of painting sees, to the right and down, and how much the paint faces it
        const [sin, cos] = DOWN.map((value) => value.toFixed(4));
        const views = {
            sides: {
                place: 'p.zy',
                middle: (/** @type {number[]} */ [, y, z]) => [z, y],
                turn: `${vec2}(right, -1.0)`,
                facing: 'smoothstep(0.3, 0.45, abs(normal.x))'
            },
            top: {
                place: 'p.xz',
                middle: (/** @type {number[]} */ [x, , z]) => [x, z],
                turn: `${vec2}(1.0, 1.0)`,
                facing: 'smoothstep(0.3, 0.45, normal.y)'
            },
            back: {
                place: `${vec2}(p.x, p.y * ${cos} - p.z * ${sin})`,
                middle: (/** @type {number[]} */ [x, y, z]) => [x, y * DOWN[1] - z * DOWN[0]],
                turn: `${vec2}(1.0, -1.0)`,
                facing: 'step(0.0, p.z)'
            }
        };
        return {
            distance: ARROWS.map((corners) => arrowDistance(corners, vec2)).join(',\n            '),
            middle: `${vec2}(${MIDDLE.join(', ')})`,
            color: `${vec3}(${[color.r, color.g, color.b].map((value) => value.toFixed(4)).join(', ')})`,
            marks: places
                .map(({ from, at, height }) => {
                    const { place, middle: project, turn, facing } = views[from];
                    const middle = `${vec2}(${project(at)
                        .map((value) => value.toFixed(4))
                        .join(', ')})`;
                    const scale = (HEIGHT / height).toFixed(4);
                    return `cover = max(cover, logoCover((${place} - ${middle}) * ${turn} * ${scale}) * ${facing});`;
                })
                .join('\n        ')
        };
    };
    const glsl = write('vec2', 'vec3');
    const wgsl = write('vec2f', 'vec3f');

    return {
        glsl: /* glsl */ `
    float logoCover(vec2 p) {
        vec2 q = ${glsl.middle} + p;
        float away = min(
            ${glsl.distance}
        );
        return clamp(0.5 - away / max(fwidth(away), 1e-4), 0.0, 1.0);
    }

    void desertPaint(vec3 p, vec3 normal) {
        // the right way round on both sides of the car
        float right = p.x > 0.0 ? -1.0 : 1.0;
        float cover = 0.0;
        ${glsl.marks}
        litArgs_albedo = mix(litArgs_albedo, ${glsl.color}, cover);
        #ifdef LIT_METALNESS
            litArgs_metalness *= 1.0 - cover;
        #endif
    }
`,
        wgsl: /* wgsl */ `
    fn logoCover(p: vec2f) -> f32 {
        let q = ${wgsl.middle} + p;
        let away = min(
            ${wgsl.distance}
        );
        return clamp(0.5 - away / max(fwidth(away), 1e-4), 0.0, 1.0);
    }

    fn desertPaint(p: vec3f, normal: vec3f) {
        // the right way round on both sides of the car
        let right = select(1.0, -1.0, p.x > 0.0);
        var cover = 0.0;
        ${wgsl.marks}
        litArgs_albedo = mix(litArgs_albedo, ${wgsl.color}, cover);
        #ifdef LIT_METALNESS
            litArgs_metalness *= 1.0 - cover;
        #endif
    }
`
    };
};
