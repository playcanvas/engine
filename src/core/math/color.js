import { math } from './math.js';

/**
 * Converts a 0-1 color component to a 0-255 byte, clamping values outside that range.
 *
 * @param {number} v - The color component.
 * @returns {number} The byte value.
 */
const toByte = v => math.clamp(Math.round(v * 255), 0, 255);

// The sRGB transfer functions (IEC 61966-2-1), which GPUs apply when they sample an sRGB texture
// or write an sRGB render target, so a color converted here matches theirs exactly
const srgbToLinear = c => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
const linearToSrgb = c => (c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055);

/**
 * An RGBA color.
 *
 * Each color component is a floating point value in the range 0 to 1. The {@link r} (red),
 * {@link g} (green) and {@link b} (blue) components define a color in RGB color space. The
 * {@link a} (alpha) component defines transparency. An alpha of 1 is fully opaque. An alpha of 0 is
 * fully transparent.
 *
 * A Color stores the values it is given and does not track whether they are in linear or gamma
 * (sRGB) space. Convert explicitly with {@link linear} and {@link gamma} when a value crosses that
 * boundary. {@link fromString} and {@link toString} exchange colors with the `#RRGGBB` and
 * `#RRGGBBAA` notation used by CSS, and {@link lerp} blends two colors.
 *
 * Methods modify the color they are called on and return it for chaining. Use {@link clone} for an
 * independent copy and {@link copy} to overwrite. The named constants such as {@link WHITE} and
 * {@link RED} are frozen shared instances, so copy one before modifying it.
 *
 * @example
 * // Set a material color from a CSS hex string
 * material.diffuse.fromString('#ff8800');
 * material.update();
 * @example
 * // Fade between two colors without allocating
 * const tint = new Color();
 * tint.lerp(Color.RED, Color.BLUE, t);
 * @category Math
 */
class Color {
    /**
     * Creates a new Color instance.
     *
     * @overload
     * @param {number} [r] - The r value. Defaults to 0.
     * @param {number} [g] - The g value. Defaults to 0.
     * @param {number} [b] - The b value. Defaults to 0.
     * @param {number} [a] - The a value. Defaults to 1.
     * @example
     * const c1 = new Color(); // defaults to 0, 0, 0, 1
     * const c2 = new Color(0.1, 0.2, 0.3, 0.4);
     */
    /**
     * Creates a new Color instance.
     *
     * @overload
     * @param {number[]} arr - The array to set the color values from.
     * @example
     * const c = new Color([0.1, 0.2, 0.3, 0.4]);
     */
    /**
     * @param {number|number[]} [r] - The r value. Defaults to 0. If r is an array of length 3 or
     * 4, the array will be used to populate all components.
     * @param {number} [g] - The g value. Defaults to 0.
     * @param {number} [b] - The b value. Defaults to 0.
     * @param {number} [a] - The a value. Defaults to 1.
     */
    constructor(r = 0, g = 0, b = 0, a = 1) {
        const length = r.length;
        if (length === 3 || length === 4) {
            a = r[3] ?? 1;
            b = r[2];
            g = r[1];
            r = r[0];
        }

        // Fields are assigned once here instead of declared as class fields. A declaration without
        // an initializer stores undefined first, so V8 never unboxes the field as a double and
        // every fractional write allocates a heap number.

        /**
         * The red component of the color.
         *
         * @type {number}
         */
        this.r = r;

        /**
         * The green component of the color.
         *
         * @type {number}
         */
        this.g = g;

        /**
         * The blue component of the color.
         *
         * @type {number}
         */
        this.b = b;

        /**
         * The alpha component of the color.
         *
         * @type {number}
         */
        this.a = a;
    }

    /**
     * Returns a clone of the specified color.
     *
     * @returns {this} A duplicate color object.
     * @example
     * const c = new Color(1, 0, 0, 1);
     * const cClone = c.clone();
     * // cClone is [1, 0, 0, 1]
     */
    clone() {
        /** @type {this} */
        const cstr = this.constructor;
        return new cstr(this.r, this.g, this.b, this.a);
    }

    /**
     * Copies the contents of a source color to a destination color.
     *
     * @param {Color} rhs - A color to copy to the specified color.
     * @returns {Color} Self for chaining.
     * @example
     * const src = new Color(1, 0, 0, 1);
     * const dst = new Color();
     *
     * dst.copy(src);
     *
     * console.log("The two colors are " + (dst.equals(src) ? "equal" : "different"));
     */
    copy(rhs) {
        this.r = rhs.r;
        this.g = rhs.g;
        this.b = rhs.b;
        this.a = rhs.a;

        return this;
    }

    /**
     * Reports whether two colors are equal.
     *
     * @param {Color} rhs - The color to compare to the specified color.
     * @returns {boolean} True if the colors are equal and false otherwise.
     * @example
     * const a = new Color(1, 0, 0, 1);
     * const b = new Color(1, 1, 0, 1);
     * console.log("The two colors are " + (a.equals(b) ? "equal" : "different"));
     */
    equals(rhs) {
        return this.r === rhs.r && this.g === rhs.g && this.b === rhs.b && this.a === rhs.a;
    }

    /**
     * Assign values to the color components, including alpha.
     *
     * @param {number} r - The value for red (0-1).
     * @param {number} g - The value for green (0-1).
     * @param {number} b - The value for blue (0-1).
     * @param {number} [a] - The value for the alpha (0-1), defaults to 1.
     * @returns {Color} Self for chaining.
     * @example
     * const c = new Color();
     * c.set(1, 0, 0, 1);
     * // c is now red [1, 0, 0, 1]
     */
    set(r, g, b, a = 1) {
        this.r = r;
        this.g = g;
        this.b = b;
        this.a = a;

        return this;
    }

    /**
     * Returns the result of a linear interpolation between two specified colors.
     *
     * @param {Color} lhs - The color to interpolate from.
     * @param {Color} rhs - The color to interpolate to.
     * @param {number} alpha - The value controlling the point of interpolation. Between 0 and 1,
     * the linear interpolant will occur on a straight line between lhs and rhs. Outside of this
     * range, the linear interpolant will occur on a ray extrapolated from this line.
     * @returns {Color} Self for chaining.
     * @example
     * const a = new Color(0, 0, 0);
     * const b = new Color(1, 1, 0.5);
     * const r = new Color();
     *
     * r.lerp(a, b, 0);   // r is equal to a
     * r.lerp(a, b, 0.5); // r is 0.5, 0.5, 0.25
     * r.lerp(a, b, 1);   // r is equal to b
     */
    lerp(lhs, rhs, alpha) {
        this.r = lhs.r + alpha * (rhs.r - lhs.r);
        this.g = lhs.g + alpha * (rhs.g - lhs.g);
        this.b = lhs.b + alpha * (rhs.b - lhs.b);
        this.a = lhs.a + alpha * (rhs.a - lhs.a);

        return this;
    }

    /**
     * Converts the color from gamma (sRGB) to linear color space, using the exact sRGB transfer
     * function. Alpha is left unchanged.
     *
     * @param {Color} [src] - The color to convert to linear color space. If not set, the operation
     * is done in place.
     * @returns {Color} Self for chaining.
     * @example
     * const c = new Color(0.5, 0.5, 0.5, 1);
     * c.linear();
     * // c is now approximately [0.214, 0.214, 0.214, 1]
     */
    linear(src = this) {
        this.r = srgbToLinear(src.r);
        this.g = srgbToLinear(src.g);
        this.b = srgbToLinear(src.b);
        this.a = src.a;
        return this;
    }

    /**
     * Converts the color from linear to gamma (sRGB) color space, using the exact sRGB transfer
     * function. Alpha is left unchanged.
     *
     * @param {Color} [src] - The color to convert to gamma color space. If not set, the operation is
     * done in place.
     * @returns {Color} Self for chaining.
     * @example
     * const c = new Color(0.214, 0.214, 0.214, 1);
     * c.gamma();
     * // c is now approximately [0.5, 0.5, 0.5, 1]
     */
    gamma(src = this) {
        this.r = linearToSrgb(src.r);
        this.g = linearToSrgb(src.g);
        this.b = linearToSrgb(src.b);
        this.a = src.a;
        return this;
    }

    /**
     * Multiplies RGB elements of a Color by a number. Note that the alpha value is left unchanged.
     *
     * @param {number} scalar - The number to multiply by.
     * @returns {Color} Self for chaining.
     * @example
     * const c = new Color(0.2, 0.4, 0.6, 1);
     * c.mulScalar(2);
     * // c is now [0.4, 0.8, 1.2, 1]
     */
    mulScalar(scalar) {
        this.r *= scalar;
        this.g *= scalar;
        this.b *= scalar;
        return this;
    }

    /**
     * Set the values of the color from a string representation '#11223344', '#112233', '#1234' or
     * '#123'.
     *
     * @param {string} hex - A string representation in the format '#RRGGBBAA', '#RRGGBB', '#RGBA'
     * or '#RGB'. Where RR, GG, BB, AA (or R, G, B, A) are red, green, blue and alpha values. This
     * is the same format used in HTML/CSS: '#f00' is the same as '#ff0000'.
     * @returns {Color} Self for chaining.
     * @example
     * const c = new Color();
     * c.fromString('#ff0000');
     * // c is now [1, 0, 0, 1]
     */
    fromString(hex) {
        const digits = hex.replace('#', '');
        if (digits.length === 3 || digits.length === 4) {
            // CSS shorthand: each digit stands for itself twice, '#f00' is '#ff0000'
            hex = `#${digits.replace(/./g, '$&$&')}`;
        }
        const i = parseInt(hex.replace('#', '0x'), 16);
        let bytes;
        if (hex.length > 7) {
            bytes = math.intToBytes32(i);
        } else {
            bytes = math.intToBytes24(i);
            bytes[3] = 255;
        }

        this.set(bytes[0] / 255, bytes[1] / 255, bytes[2] / 255, bytes[3] / 255);

        return this;
    }

    /**
     * Set the values of the color from an array.
     *
     * @param {number[]} arr - The array to set the color values from.
     * @param {number} [offset] - The zero-based index at which to start copying elements from the
     * array. Default is 0.
     * @returns {Color} Self for chaining.
     * @example
     * const c = new Color();
     * c.fromArray([1, 0, 1, 1]);
     * // c is set to [1, 0, 1, 1]
     */
    fromArray(arr, offset = 0) {
        this.r = arr[offset] ?? this.r;
        this.g = arr[offset + 1] ?? this.g;
        this.b = arr[offset + 2] ?? this.b;
        this.a = arr[offset + 3] ?? this.a;

        return this;
    }

    /**
     * Converts the color to string form. The format is '#RRGGBBAA', where RR, GG, BB, AA are the
     * red, green, blue and alpha values. When the alpha value is not included (the default), this
     * is the same format as used in HTML/CSS. Negative components, and an alpha above 1, are
     * clamped to the 0-1 range so the output always has two hex digits per component. If r, g or b
     * exceeds 1 (HDR), the components are returned as comma-separated numbers instead.
     *
     * @param {boolean} alpha - If true, the output string will include the alpha value.
     * @param {boolean} [asArray] - If true, the output will be an array of numbers. Defaults to false.
     * @returns {string} The color in string form.
     * @example
     * const c = new Color(1, 1, 1);
     * // Outputs #ffffff
     * console.log(c.toString());
     */
    toString(alpha, asArray) {

        const { r, g, b, a } = this;

        // If any component exceeds 1 (HDR), return the color as an array
        if (asArray || r > 1 || g > 1 || b > 1) {
            return `${r.toFixed(3)}, ${g.toFixed(3)}, ${b.toFixed(3)}, ${a.toFixed(3)}`;
        }

        let s = `#${((1 << 24) + (toByte(r) << 16) + (toByte(g) << 8) + toByte(b)).toString(16).slice(1)}`;
        if (alpha === true) {
            s += toByte(a).toString(16).padStart(2, '0');
        }
        return s;
    }

    /**
     * @overload
     * @param {number[]} [arr] - The array to populate with the color's number
     * components. If not specified, a new array is created.
     * @param {number} [offset] - The zero-based index at which to start copying elements to the
     * array. Default is 0.
     * @returns {number[]} The color as an array.
     */
    /**
     * @overload
     * @param {ArrayBufferView} arr - The array to populate with the color's number
     * components. If not specified, a new array is created.
     * @param {number} [offset] - The zero-based index at which to start copying elements to the
     * array. Default is 0.
     * @returns {ArrayBufferView} The color as an array.
     */
    /**
     * Converts the color to an array.
     *
     * @param {number[]|ArrayBufferView} [arr] - The array to populate with the color's number
     * components. If not specified, a new array is created.
     * @param {number} [offset] - The zero-based index at which to start copying elements to the
     * array. Default is 0.
     * @param {boolean} [alpha] - If true, the output array will include the alpha value.
     * @returns {number[]|ArrayBufferView} The color as an array.
     * @example
     * const c = new Color(1, 1, 1);
     * // Outputs [1, 1, 1, 1]
     * console.log(c.toArray());
     */
    toArray(arr = [], offset = 0, alpha = true) {
        arr[offset] = this.r;
        arr[offset + 1] = this.g;
        arr[offset + 2] = this.b;
        if (alpha) {
            arr[offset + 3] = this.a;
        }
        return arr;
    }

    /**
     * A constant color set to black [0, 0, 0, 1].
     *
     * @type {Color}
     * @readonly
     */
    static BLACK = Object.freeze(new Color(0, 0, 0, 1));

    /**
     * A constant color set to blue [0, 0, 1, 1].
     *
     * @type {Color}
     * @readonly
     */
    static BLUE = Object.freeze(new Color(0, 0, 1, 1));

    /**
     * A constant color set to cyan [0, 1, 1, 1].
     *
     * @type {Color}
     * @readonly
     */
    static CYAN = Object.freeze(new Color(0, 1, 1, 1));

    /**
     * A constant color set to gray [0.5, 0.5, 0.5, 1].
     *
     * @type {Color}
     * @readonly
     */
    static GRAY = Object.freeze(new Color(0.5, 0.5, 0.5, 1));

    /**
     * A constant color set to green [0, 1, 0, 1].
     *
     * @type {Color}
     * @readonly
     */
    static GREEN = Object.freeze(new Color(0, 1, 0, 1));

    /**
     * A constant color set to magenta [1, 0, 1, 1].
     *
     * @type {Color}
     * @readonly
     */
    static MAGENTA = Object.freeze(new Color(1, 0, 1, 1));

    /**
     * A constant color set to red [1, 0, 0, 1].
     *
     * @type {Color}
     * @readonly
     */
    static RED = Object.freeze(new Color(1, 0, 0, 1));

    /**
     * A constant color set to white [1, 1, 1, 1].
     *
     * @type {Color}
     * @readonly
     */
    static WHITE = Object.freeze(new Color(1, 1, 1, 1));

    /**
     * A constant color set to yellow [1, 1, 0, 1].
     *
     * @type {Color}
     * @readonly
     */
    static YELLOW = Object.freeze(new Color(1, 1, 0, 1));
}

export { Color };
