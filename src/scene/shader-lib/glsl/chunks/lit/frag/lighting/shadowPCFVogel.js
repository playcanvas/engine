export default /* glsl */`
// ----- Directional Sampling with a rotated Vogel disk -----

// changes every frame while the camera jitters, zero otherwise
#ifndef BLUE_NOISE_JITTER
    #define BLUE_NOISE_JITTER
    uniform vec4 blueNoiseJitter;
#endif

// the highest sample count, matching PCF_VOGEL_MAX_SAMPLES of the light
#define PCF_VOGEL_MAX_SAMPLES 64

// the rotation of the disk of the pixel, in turns: interleaved gradient noise, offset by the
// per-frame jitter, so that temporal anti-aliasing integrates it into a smooth result
float getShadowPCFVogelRotation() {
    // based on https://www.iryoku.com/next-generation-post-processing-in-call-of-duty-advanced-warfare/
    float noise = fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(0.06711056, 0.00583715))));
    return fract(noise + blueNoiseJitter.z);
}

// filterParams: x = sample count, y = radius of the disk in shadow map texels
float getShadowPCFVogel(SHADOWMAP_ACCEPT(shadowMap), vec3 shadowCoord, vec4 shadowParams, vec2 filterParams) {
    int samples = int(filterParams.x);
    float invSamples = 1.0 / filterParams.x;
    float radius = filterParams.y / shadowParams.x;

    float angle = getShadowPCFVogelRotation() * 6.28318530718;
    float s = sin(angle);
    float c = cos(angle);
    mat2 rotation = mat2(c, s, -s, c);

    float sum = 0.0;
    for (int i = 0; i < PCF_VOGEL_MAX_SAMPLES; i++) {
        if (i >= samples) {
            break;
        }

        // golden angle spiral, with the radius growing with the square root for an even density
        float r = sqrt((float(i) + 0.5) * invSamples);
        float theta = float(i) * 2.39996323;
        vec2 offset = rotation * vec2(cos(theta), sin(theta)) * (r * radius);
        sum += textureShadow(shadowMap, vec3(shadowCoord.xy + offset, shadowCoord.z));
    }

    return sum * invSamples;
}
`;
