export default /* glsl */`

#ifndef _ENVATLAS_INCLUDED_
#define _ENVATLAS_INCLUDED_

// the unit the atlas layout is described in, not the resolution of the atlas: an atlas of any size
// is generated as fractions of its width, with seams of width / 512 pixels, so each rectangle and
// its seam cover the same fraction of the texture at every resolution. Code that depends on the
// actual resolution reads it from the texture.
const float atlasLayoutSize = 512.0;
const float seamSize = 1.0 / atlasLayoutSize;

// map a normalized equirect UV to the given rectangle (taking 1 pixel seam into account).
vec2 mapUv(vec2 uv, vec4 rect) {
    return vec2(mix(rect.x + seamSize, rect.x + rect.z - seamSize, uv.x),
                mix(rect.y + seamSize, rect.y + rect.w - seamSize, uv.y));
}

// map a normalized equirect UV and roughness level to the correct atlas rect.
vec2 mapRoughnessUv(vec2 uv, float level) {
    float t = 1.0 / exp2(level);
    return mapUv(uv, vec4(0, 1.0 - t, t, t * 0.5));
}

// map shiny level UV
vec2 mapShinyUv(vec2 uv, float level) {
    float t = 1.0 / exp2(level);
    return mapUv(uv, vec4(1.0 - t, 1.0 - t, t, t * 0.5));
}

#endif
`;
