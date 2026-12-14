export default /* wgsl */`
// ----- Directional Sampling with a rotated Vogel disk -----

// changes every frame while the camera jitters, zero otherwise
#ifndef BLUE_NOISE_JITTER
    #define BLUE_NOISE_JITTER
    uniform blueNoiseJitter: vec4f;
#endif

// the highest sample count, matching PCF_VOGEL_MAX_SAMPLES of the light
const PCF_VOGEL_MAX_SAMPLES: i32 = 64;

// the rotation of the disk of the pixel, in turns: interleaved gradient noise, offset by the
// per-frame jitter, so that temporal anti-aliasing integrates it into a smooth result
fn getShadowPCFVogelRotation() -> f32 {
    // based on https://www.iryoku.com/next-generation-post-processing-in-call-of-duty-advanced-warfare/
    let noise: f32 = fract(52.9829189 * fract(dot(floor(pcPosition.xy), vec2f(0.06711056, 0.00583715))));
    return fract(noise + uniform.blueNoiseJitter.z);
}

// filterParams: x = sample count, y = radius of the disk in shadow map texels
fn getShadowPCFVogel(shadowMap: texture_depth_2d, shadowMapSampler: sampler_comparison, shadowCoord: vec3f, shadowParams: vec4f, filterParams: vec2f) -> f32 {
    let samples: i32 = i32(filterParams.x);
    let invSamples: f32 = 1.0 / filterParams.x;
    let radius: f32 = filterParams.y / shadowParams.x;

    let angle: f32 = getShadowPCFVogelRotation() * 6.28318530718;
    let s: f32 = sin(angle);
    let c: f32 = cos(angle);
    let rotation = mat2x2f(c, s, -s, c);

    var sum: f32 = 0.0;
    for (var i: i32 = 0; i < PCF_VOGEL_MAX_SAMPLES; i++) {
        if (i >= samples) {
            break;
        }

        // golden angle spiral, with the radius growing with the square root for an even density
        let r: f32 = sqrt((f32(i) + 0.5) * invSamples);
        let theta: f32 = f32(i) * 2.39996323;
        let offset: vec2f = rotation * vec2f(cos(theta), sin(theta)) * (r * radius);
        sum += textureSampleCompareLevel(shadowMap, shadowMapSampler, shadowCoord.xy + offset, shadowCoord.z);
    }

    return sum * invSamples;
}
`;
