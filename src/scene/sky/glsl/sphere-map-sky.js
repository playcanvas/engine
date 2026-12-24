// The sky of a SphereMapSky: an image of a mirror ball. The ball is drawn as seen along the negative z
// axis of the world, which fixes the sky in place, and is reflected as seen by the camera, so the
// reflections turn with it. It has no blurred levels, so blur and roughness do not change it.
export default /* glsl */`

uniform sampler2D {SKY}_sphereMap;

vec3 skyRadiance(vec3 dir, float blur) {
    vec3 ballDir = normalize(dir);

    // straight behind the ball is its whole edge, of which the offset takes a point
    ballDir.x += 1e-5;
    float m = 2.0 * length(ballDir + vec3(0.0, 0.0, 1.0));
    return {sphereMapDecode}(texture2D({SKY}_sphereMap, ballDir.xy / m + 0.5));
}

#ifdef SKY_LIGHTING

    #ifndef VIEWMATRIX
        #define VIEWMATRIX
        uniform mat4 matrix_view;
    #endif

    vec3 skyReflection(vec3 dir, float roughness, vec3 worldPos) {
        return skyRadiance(mat3(matrix_view) * dir, 0.0);
    }

#endif
`;
