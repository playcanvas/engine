export default /* glsl */`

// Renders a face of a cubemap from the radiance of a sky, defined by the included skyPS, without
// blur. The cubemap holds the radiance in the orientation the engine samples cubemaps with, the
// world direction flipped on x. {ENCODE_FUNC} encodes the radiance for the cubemap.

// used by encodePS
float saturate(float x) {
    return clamp(x, 0.0, 1.0);
}

#include "encodePS"
#include "skyPS"

varying vec2 vUv0;

// the face of the cubemap being rendered
uniform float skyCubemapFace;

// the direction in the cubemap of the texel at uv, on the face being rendered
vec3 cubemapDirection(vec2 uv) {
    vec2 st = uv * 2.0 - 1.0;
    float face = skyCubemapFace;

    vec3 vec;
    if (face == 0.0) {
        vec = vec3(1, -st.y, -st.x);
    } else if (face == 1.0) {
        vec = vec3(-1, -st.y, st.x);
    } else if (face == 2.0) {
        vec = vec3(st.x, 1, st.y);
    } else if (face == 3.0) {
        vec = vec3(st.x, -1, -st.y);
    } else if (face == 4.0) {
        vec = vec3(st.x, -st.y, 1);
    } else {
        vec = vec3(-st.x, -st.y, -1);
    }

    return normalize(vec);
}

void main(void) {
    vec3 dir = cubemapDirection(vUv0) * vec3(-1.0, 1.0, 1.0);
    gl_FragColor = {ENCODE_FUNC}(skyRadiance(dir, 0.0));
}
`;
