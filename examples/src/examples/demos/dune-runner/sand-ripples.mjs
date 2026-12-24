// The ripples the wind leaves on the sand, as a texture which repeats without a seam.
//
// It holds their slope along x and z, their height, and how light or dark each grain is.

import { PIXELFORMAT_R32F, PIXELFORMAT_RGBA16F } from 'playcanvas';

import { bakeMap, createBakeShader, createMap } from './gpu-bake.mjs';
import { sandNoiseChunks } from './sand-noise.mjs';

/**
 * @import { GraphicsDevice, Texture } from 'playcanvas'
 */

/** How wide the texture is on the ground, in meters. */
export const RIPPLE_TILE = 7.68;

const SIZE = 1024;

const heightGLSL = /* glsl */ `
    ${sandNoiseChunks.glsl}

    void main(void) {
        vec2 uv = gl_FragCoord.xy / ${SIZE}.0;
        vec2 warp = vec2(sandNoise(uv * 8.0, 8, 41u), sandNoise(uv * 8.0, 8, 42u)) * 0.012;
        vec2 wave = sandWaves((uv + warp) * 26.0, 26, vec2(56.0, 4.0), 0.4, 0.13, 43u);
        float phase = sandPhase(wave);

        // a gentle rise on the windward side, with a rounded crest, and a steeper lee
        float ridge = min(smoothstep(0.0, 0.72, phase), 1.0 - smoothstep(0.56, 1.0, phase));
        float strength = smoothstep(0.08, 0.6, length(wave)) * mix(0.75, 1.1, sandNoise(uv * 11.0, 11, 44u) * 0.5 + 0.5);
        float height = ridge * strength * 0.0125;
        height += sandNoise(uv * 160.0, 160, 45u) * 0.0008;
        gl_FragColor = vec4(height, 0.0, 0.0, 1.0);
    }
`;

const heightWGSL = /* wgsl */ `
    ${sandNoiseChunks.wgsl}

    @fragment
    fn fragmentMain(input: FragmentInput) -> FragmentOutput {
        var output: FragmentOutput;
        let uv = pcPosition.xy / ${SIZE}.0;
        let warp = vec2f(sandNoise(uv * 8.0, 8, 41u), sandNoise(uv * 8.0, 8, 42u)) * 0.012;
        let wave = sandWaves((uv + warp) * 26.0, 26, vec2f(56.0, 4.0), 0.4, 0.13, 43u);
        let phase = sandPhase(wave);

        // a gentle rise on the windward side, with a rounded crest, and a steeper lee
        let ridge = min(smoothstep(0.0, 0.72, phase), 1.0 - smoothstep(0.56, 1.0, phase));
        let strength = smoothstep(0.08, 0.6, length(wave)) * mix(0.75, 1.1, sandNoise(uv * 11.0, 11, 44u) * 0.5 + 0.5);
        var height = ridge * strength * 0.0125;
        height += sandNoise(uv * 160.0, 160, 45u) * 0.0008;
        output.color = vec4f(height, 0.0, 0.0, 1.0);
        return output;
    }
`;

const rippleGLSL = /* glsl */ `
    ${sandNoiseChunks.glsl}
    uniform highp sampler2D uSource;

    void main(void) {
        ivec2 at = ivec2(gl_FragCoord.xy);

        // the slope, smoothed a little as the lee sides are just a few texels wide
        vec2 slope = vec2(0.0);
        for (int y = -1; y <= 1; y++) {
            for (int x = -1; x <= 1; x++) {
                float height = texelFetch(uSource, (at + ivec2(x, y) + ${SIZE}) % ${SIZE}, 0).r;
                slope += vec2(x * (2 - abs(y)), y * (2 - abs(x))) * height * 0.25;
            }
        }
        float grain = sandHash(at, 46u).x * 0.6 + sandHash(at / 2, 47u).x * 0.4;
        gl_FragColor = vec4(slope / ${((2 * RIPPLE_TILE) / SIZE).toFixed(6)}, texelFetch(uSource, at, 0).r / 0.0125, grain);
    }
`;

const rippleWGSL = /* wgsl */ `
    ${sandNoiseChunks.wgsl}
    var uSource: texture_2d<uff>;

    @fragment
    fn fragmentMain(input: FragmentInput) -> FragmentOutput {
        var output: FragmentOutput;
        let at = vec2i(pcPosition.xy);

        // the slope, smoothed a little as the lee sides are just a few texels wide
        var slope = vec2f(0.0);
        for (var y = -1; y <= 1; y++) {
            for (var x = -1; x <= 1; x++) {
                let height = textureLoad(uSource, (at + vec2i(x, y) + ${SIZE}) % ${SIZE}, 0).r;
                slope += vec2f(vec2i(x * (2 - abs(y)), y * (2 - abs(x)))) * height * 0.25;
            }
        }
        let grain = sandHash(at, 46u).x * 0.6 + sandHash(at / 2, 47u).x * 0.4;
        output.color = vec4f(slope / ${((2 * RIPPLE_TILE) / SIZE).toFixed(6)}, textureLoad(uSource, at, 0).r / 0.0125, grain);
        return output;
    }
`;

/**
 * Creates the texture of the ripples.
 *
 * @param {GraphicsDevice} device - The graphics device.
 * @returns {Texture} The texture: the slope along x and z, the height from 0 to 1, and the shade of the grains.
 */
export const createSandRipples = (device) => {
    const heights = createMap(device, 'SandRippleHeight', SIZE, PIXELFORMAT_R32F, { linear: false });
    bakeMap(device, heights, createBakeShader(device, 'SandRippleHeight', heightGLSL, heightWGSL));
    const ripples = createMap(device, 'SandRipples', SIZE, PIXELFORMAT_RGBA16F, { mipmaps: true, anisotropy: 16 });
    bakeMap(device, ripples, createBakeShader(device, 'SandRipples', rippleGLSL, rippleWGSL), { uSource: heights });
    heights.destroy();
    return ripples;
};
