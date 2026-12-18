// Reads the depth that a sensor gives: the depth sensor of a headset or a phone in AR, or on the
// desktop, a camera which stands in for one. Each gives depth its own way, which the defines and
// uniforms below describe, and sensedDepth() turns into meters.

#ifdef DEPTH_ARRAY
    // a headset gives the depth for each eye in a layer of its own
    uniform highp sampler2DArray depthMap;
#else
    uniform highp sampler2D depthMap;
#endif

// from the normalized coordinates of the view, x to the right and y down, to the texture
// coordinates of the depth map
uniform mat4 depth_uv;

// how depth values are stored: as in a depth buffer, with the distance to the near plane and
// 1 - near / far, or linear, with 0, 0 and the factor that turns them into meters
uniform vec3 depth_params;

varying vec2 ndc;

// The depth of a texel in meters along the view direction, or 0 where the sensor saw nothing
float texelDepth(ivec2 texel, int layer) {
    #ifdef DEPTH_ARRAY
        vec4 value = texelFetch(depthMap, ivec3(texel, layer), 0);
    #else
        vec4 value = texelFetch(depthMap, texel, 0);
    #endif

    #ifdef DEPTH_PACKED
        // millimeters in two bytes, as luminance and alpha
        float raw = dot(value.ra, vec2(255.0, 65280.0));
    #else
        float raw = value.r;
    #endif

    if (depth_params.x > 0.0) {
        // a value of 1 is as far as the far plane: nothing seen
        return raw > 0.0 && raw < 1.0 ? depth_params.x / (1.0 - raw * depth_params.y) : 0.0;
    }
    return raw * depth_params.z;
}

// The depth at texture coordinates: a blend of the four texels around them, or the nearest one
// where they span an edge, which a blend would smear, or where the sensor saw nothing
float sensedDepth(vec2 uv, int layer) {
    ivec2 size = textureSize(depthMap, 0).xy;
    vec2 position = uv * vec2(size) - 0.5;
    ivec2 texel = ivec2(floor(position));
    vec2 f = position - floor(position);
    ivec2 last = size - 1;
    float d00 = texelDepth(clamp(texel, ivec2(0), last), layer);
    float d10 = texelDepth(clamp(texel + ivec2(1, 0), ivec2(0), last), layer);
    float d01 = texelDepth(clamp(texel + ivec2(0, 1), ivec2(0), last), layer);
    float d11 = texelDepth(clamp(texel + ivec2(1, 1), ivec2(0), last), layer);
    float nearest = min(min(d00, d10), min(d01, d11));
    float farthest = max(max(d00, d10), max(d01, d11));
    if (nearest > 0.0 && farthest - nearest < 0.02 + 0.05 * nearest) {
        return mix(mix(d00, d10, f.x), mix(d01, d11, f.x), f.y);
    }
    return f.y < 0.5 ? (f.x < 0.5 ? d00 : d10) : (f.x < 0.5 ? d01 : d11);
}

#ifdef DEPTH_COPY

// The copy: the depth in meters for each texel of a small texture, which is read back. Its first
// row is at the bottom of the view.
void main(void) {
    vec2 uv = getImageEffectUV(ndc * 0.5 + 0.5);
    vec2 view = vec2(uv.x, 1.0 - uv.y);
    gl_FragColor = vec4(sensedDepth((depth_uv * vec4(view, 0.0, 1.0)).xy, 0));
}

#else

// The bands: what each pixel shows, tinted by how far away it is, warm near to cool far, with a
// thin line every 50 cm

uniform mat4 matrix_projection;
uniform uint view_index;

void main(void) {
    // where the pixel is in the view, and the depth there, from the layer of the eye being drawn
    vec2 view = vec2(ndc.x * 0.5 + 0.5, 0.5 - ndc.y * 0.5);
    float depth = sensedDepth((depth_uv * vec4(view, 0.0, 1.0)).xy, int(view_index));

    // how far away it is from the eye: the depth, along the ray through the pixel, whose slope the
    // projection gives
    vec2 slope = (ndc + vec2(matrix_projection[2][0], matrix_projection[2][1])) /
                 vec2(matrix_projection[0][0], matrix_projection[1][1]);
    float meters = depth * length(vec3(slope, 1.0));

    // a line where the distance is a multiple of 50 cm, about a pixel wide, which fades out where
    // the distance changes too fast from one pixel to the next to draw one, as across an edge
    float x = meters / 0.5;
    float width = max(fwidth(x), 0.0001);
    float line = 1.0 - smoothstep(0.5 * width, 1.5 * width, abs(fract(x + 0.5) - 0.5));
    line *= 1.0 - smoothstep(0.2, 0.5, width);

    vec3 color = mix(vec3(1.0, 0.35, 0.2), vec3(1.0, 0.8, 0.25), smoothstep(0.5, 1.5, meters));
    color = mix(color, vec3(0.3, 0.85, 0.55), smoothstep(1.5, 3.0, meters));
    color = mix(color, vec3(0.3, 0.5, 1.0), smoothstep(3.0, 5.0, meters));

    // faint, and nothing where the sensor saw nothing
    float alpha = mix(0.2, 0.8, line) * step(0.001, depth);
    gl_FragColor = vec4(mix(color, vec3(1.0), 0.5 * line), alpha);
}

#endif
