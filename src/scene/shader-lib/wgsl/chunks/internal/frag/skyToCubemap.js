export default /* wgsl */`

// Renders a face of a cubemap from the radiance of a sky, defined by the included skyPS, without
// blur. The cubemap holds the radiance in the orientation the engine samples cubemaps with, the
// world direction flipped on x. {ENCODE_FUNC} encodes the radiance for the cubemap.

#include "encodePS"
#include "skyPS"

varying vUv0: vec2f;

// the face of the cubemap being rendered
uniform skyCubemapFace: f32;

// the direction in the cubemap of the texel at uv, on the face being rendered
fn cubemapDirection(uv: vec2f) -> vec3f {
    let st = uv * 2.0 - 1.0;
    let face = uniform.skyCubemapFace;

    var vec: vec3f;
    if (face == 0.0) {
        vec = vec3f(1, -st.y, -st.x);
    } else if (face == 1.0) {
        vec = vec3f(-1, -st.y, st.x);
    } else if (face == 2.0) {
        vec = vec3f(st.x, 1, st.y);
    } else if (face == 3.0) {
        vec = vec3f(st.x, -1, -st.y);
    } else if (face == 4.0) {
        vec = vec3f(st.x, -st.y, 1);
    } else {
        vec = vec3f(-st.x, -st.y, -1);
    }

    return normalize(vec);
}

@fragment
fn fragmentMain(input: FragmentInput) -> FragmentOutput {
    var output: FragmentOutput;
    let dir = cubemapDirection(input.vUv0) * vec3f(-1.0, 1.0, 1.0);
    output.color = {ENCODE_FUNC}(skyRadiance(dir, 0.0));
    return output;
}
`;
