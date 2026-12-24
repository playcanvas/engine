// The light on the snow of the Splash One demo.
//
// Around sunset the sky is orange above the horizon, and so is the last of the light, which would leave the
// snow brown. Snow reflects all of the sky above it though, most of which is a deep blue by then, and so is
// the snow. Everything there is snow on - the ground, the buildings, the trees, and the ice - shares this.

import { Color } from 'playcanvas';

/**
 * @import { GraphicsDevice } from 'playcanvas'
 */

export const snowLightGLSL = /* glsl */ `
    // the color of the light of the sky on snow, and how much of it is that color
    uniform vec4 snow_ambient;

    // what makes the light of the sun, or of the moon, the color it has on snow
    uniform vec3 snow_tint;

    // how much of that the color of the surface has in it, which the light of the sky has to do without
    vec3 snowTinted = vec3(1.0);

    vec3 snowAmbient(vec3 ambient) {
        return mix(ambient, snow_ambient.rgb * dot(ambient, vec3(0.3, 0.6, 0.1)), snow_ambient.a) / snowTinted;
    }
`;

export const snowLightWGSL = /* wgsl */ `
    // the color of the light of the sky on snow, and how much of it is that color
    uniform snow_ambient: vec4f;

    // what makes the light of the sun, or of the moon, the color it has on snow
    uniform snow_tint: vec3f;

    // how much of that the color of the surface has in it, which the light of the sky has to do without
    var<private> snowTinted: vec3f = vec3f(1.0);

    fn snowAmbient(ambient: vec3f) -> vec3f {
        return mix(ambient, uniform.snow_ambient.rgb * dot(ambient, vec3f(0.3, 0.6, 0.1)), uniform.snow_ambient.a) / snowTinted;
    }
`;

// the colors of the light on snow after sunset, from the sky, and from what is left of the sun and the moon
const SKY = [0.58, 0.96, 1.9];
const SUN = [0.7, 1.02, 1.5];

const _ambient = new Float32Array(4);
const _tint = new Float32Array(3);
const _sun = new Color();
const _sky = new Color();

const level = (/** @type {Color} */ color) => Math.max(color.r * 0.3 + color.g * 0.6 + color.b * 0.1, 1e-5);

/**
 * Sets the light on the snow, for all of the shaders that use it.
 *
 * @param {GraphicsDevice} device - The graphics device.
 * @param {boolean} winter - Whether there is any snow. Without it the light is left as it is.
 * @param {number} elevation - How high the sun is, in degrees.
 * @param {Color} sunColor - The color of the light of the sun, or of the moon.
 * @param {Color} skyColor - The light coming from the sky.
 * @returns {{ sun: Color, sky: Color }} The light of the sun, and of the sky, on snow.
 */
export const setSnowLight = (device, winter, elevation, sunColor, skyColor) => {
    const dusk = winter ? 0.85 * Math.min(Math.max((5 - elevation) / 5, 0), 1) : 0;
    _ambient.set([...SKY, dusk]);

    // there is no direct light at all in the moment the moon takes over from the sun, so nothing jumps
    if (winter && elevation < 0) {
        const lit = level(sunColor);
        _tint[0] = (SUN[0] * lit) / Math.max(sunColor.r, 1e-5);
        _tint[1] = (SUN[1] * lit) / Math.max(sunColor.g, 1e-5);
        _tint[2] = (SUN[2] * lit) / Math.max(sunColor.b, 1e-5);
    } else {
        _tint.fill(1);
    }
    device.scope.resolve('snow_ambient').setValue(_ambient);
    device.scope.resolve('snow_tint').setValue(_tint);

    const sky = level(skyColor);
    _sky.set(
        skyColor.r + (SKY[0] * sky - skyColor.r) * dusk,
        skyColor.g + (SKY[1] * sky - skyColor.g) * dusk,
        skyColor.b + (SKY[2] * sky - skyColor.b) * dusk
    );
    _sun.set(sunColor.r * _tint[0], sunColor.g * _tint[1], sunColor.b * _tint[2]);
    return { sun: _sun, sky: _sky };
};
