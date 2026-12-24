// The sky of a SphereMapSky: an image of a mirror ball. The ball is drawn as seen along the negative z
// axis of the world, which fixes the sky in place, and is reflected as seen by the camera, so the
// reflections turn with it. It has no blurred levels, so blur and roughness do not change it.
export default /* wgsl */`

var {SKY}_sphereMap: texture_2d<f32>;
var {SKY}_sphereMapSampler: sampler;

fn skyRadiance(dir: vec3f, blur: f32) -> vec3f {
    var ballDir: vec3f = normalize(dir);

    // straight behind the ball is its whole edge, of which the offset takes a point
    ballDir.x += 1e-5;
    let m: f32 = 2.0 * length(ballDir + vec3f(0.0, 0.0, 1.0));
    return {sphereMapDecode}(textureSample({SKY}_sphereMap, {SKY}_sphereMapSampler, ballDir.xy / m + 0.5));
}

#ifdef SKY_LIGHTING

    #ifndef VIEWMATRIX
        #define VIEWMATRIX
        uniform matrix_view: mat4x4f;
    #endif

    fn skyReflection(dir: vec3f, roughness: f32, worldPos: vec3f) -> vec3f {
        let viewRotation = mat3x3f(uniform.matrix_view[0].xyz, uniform.matrix_view[1].xyz, uniform.matrix_view[2].xyz);
        return skyRadiance(viewRotation * dir, 0.0);
    }

#endif
`;
