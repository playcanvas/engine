// Reads the depth that a sensor gives: the depth sensor of a headset or a phone in AR, or on the
// desktop, a camera which stands in for one. Each gives depth its own way, which the defines and
// uniforms below describe, and sensedDepth() turns into meters.

#ifdef DEPTH_ARRAY
    // a headset gives the depth for each eye in a layer of its own
    var depthMap: texture_2d_array<uff>;
#else
    var depthMap: texture_2d<uff>;
#endif

// from the normalized coordinates of the view, x to the right and y down, to the texture
// coordinates of the depth map
uniform depth_uv: mat4x4f;

// how depth values are stored: as in a depth buffer, with the distance to the near plane and
// 1 - near / far, or linear, with 0, 0 and the factor that turns them into meters
uniform depth_params: vec3f;

varying ndc: vec2f;

// The depth of a texel in meters along the view direction, or 0 where the sensor saw nothing
fn texelDepth(texel: vec2i, layer: i32) -> f32 {
    #ifdef DEPTH_ARRAY
        let value: vec4f = textureLoad(depthMap, texel, layer, 0);
    #else
        let value: vec4f = textureLoad(depthMap, texel, 0);
    #endif

    #ifdef DEPTH_PACKED
        // millimeters in two bytes, as luminance and alpha
        let raw: f32 = dot(value.ra, vec2f(255.0, 65280.0));
    #else
        let raw: f32 = value.r;
    #endif

    let params = uniform.depth_params;
    if (params.x > 0.0) {
        // a value of 1 is as far as the far plane: nothing seen
        return select(0.0, params.x / (1.0 - raw * params.y), raw > 0.0 && raw < 1.0);
    }
    return raw * params.z;
}

// The depth at texture coordinates: a blend of the four texels around them, or the nearest one
// where they span an edge, which a blend would smear, or where the sensor saw nothing
fn sensedDepth(uv: vec2f, layer: i32) -> f32 {
    let size = vec2i(textureDimensions(depthMap, 0));
    let position = uv * vec2f(size) - 0.5;
    let texel = vec2i(floor(position));
    let f = position - floor(position);
    let last = size - 1;
    let d00 = texelDepth(clamp(texel, vec2i(0), last), layer);
    let d10 = texelDepth(clamp(texel + vec2i(1, 0), vec2i(0), last), layer);
    let d01 = texelDepth(clamp(texel + vec2i(0, 1), vec2i(0), last), layer);
    let d11 = texelDepth(clamp(texel + vec2i(1, 1), vec2i(0), last), layer);
    let nearest = min(min(d00, d10), min(d01, d11));
    let farthest = max(max(d00, d10), max(d01, d11));
    if (nearest > 0.0 && farthest - nearest < 0.02 + 0.05 * nearest) {
        return mix(mix(d00, d10, f.x), mix(d01, d11, f.x), f.y);
    }
    return select(select(d01, d11, f.x >= 0.5), select(d00, d10, f.x >= 0.5), f.y < 0.5);
}

#ifdef DEPTH_COPY

// The copy: the depth in meters for each texel of a small texture, which is read back. Its first
// row is at the bottom of the view.
@fragment
fn fragmentMain(input: FragmentInput) -> FragmentOutput {
    var output: FragmentOutput;
    let uv = getImageEffectUV(input.ndc * 0.5 + 0.5);
    let view = vec2f(uv.x, 1.0 - uv.y);
    output.color = vec4f(sensedDepth((uniform.depth_uv * vec4f(view, 0.0, 1.0)).xy, 0));
    return output;
}

#else

// The bands: what each pixel shows, tinted by how far away it is, warm near to cool far, with a
// thin line every 50 cm

uniform matrix_projection: mat4x4f;
uniform view_index: u32;

@fragment
fn fragmentMain(input: FragmentInput) -> FragmentOutput {
    var output: FragmentOutput;

    // where the pixel is in the view, and the depth there, from the layer of the eye being drawn
    let ndc = input.ndc;
    let view = vec2f(ndc.x * 0.5 + 0.5, 0.5 - ndc.y * 0.5);
    let depth = sensedDepth((uniform.depth_uv * vec4f(view, 0.0, 1.0)).xy, i32(uniform.view_index));

    // how far away it is from the eye: the depth, along the ray through the pixel, whose slope the
    // projection gives
    let projection = uniform.matrix_projection;
    let slope = (ndc + vec2f(projection[2][0], projection[2][1])) / vec2f(projection[0][0], projection[1][1]);
    let meters = depth * length(vec3f(slope, 1.0));

    // a line where the distance is a multiple of 50 cm, about a pixel wide, which fades out where
    // the distance changes too fast from one pixel to the next to draw one, as across an edge
    let x = meters / 0.5;
    let width = max(fwidth(x), 0.0001);
    var line = 1.0 - smoothstep(0.5 * width, 1.5 * width, abs(fract(x + 0.5) - 0.5));
    line *= 1.0 - smoothstep(0.2, 0.5, width);

    var color = mix(vec3f(1.0, 0.35, 0.2), vec3f(1.0, 0.8, 0.25), smoothstep(0.5, 1.5, meters));
    color = mix(color, vec3f(0.3, 0.85, 0.55), smoothstep(1.5, 3.0, meters));
    color = mix(color, vec3f(0.3, 0.5, 1.0), smoothstep(3.0, 5.0, meters));

    // faint, and nothing where the sensor saw nothing
    let alpha = mix(0.2, 0.8, line) * step(0.001, depth);
    output.color = vec4f(mix(color, vec3f(1.0), 0.5 * line), alpha);
    return output;
}

#endif
