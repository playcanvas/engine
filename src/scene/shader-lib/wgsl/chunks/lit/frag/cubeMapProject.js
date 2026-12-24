export default /* wgsl */`

#if LIT_CUBEMAP_PROJECTION == BOX
    uniform envBoxMin: vec3f;
    uniform envBoxMax: vec3f;
#endif

// the box of the environment providing the reflections, of the scene or of the material
#ifdef LIT_ENVIRONMENT_BOX
    uniform {ENVIRONMENT_BOX}Matrix: mat4x4f;     // from the world to the box, a cube from -1 to 1
    uniform {ENVIRONMENT_BOX}Center: vec3f;       // the point the sky was captured from, in world space
#endif

fn cubeMapProject(nrdir: vec3f) -> vec3f {

    #if LIT_CUBEMAP_PROJECTION == NONE
        #ifdef LIT_ENVIRONMENT_BOX

            // the distance to where the ray leaves the box, found in the space of the box, is the
            // same in world space. A surface outside the box is handled as if it was on it
            let boxPos: vec3f = (uniform.{ENVIRONMENT_BOX}Matrix * vec4f(litArgs_worldPosition, 1.0)).xyz;
            let boxDir: vec3f = (uniform.{ENVIRONMENT_BOX}Matrix * vec4f(nrdir, 0.0)).xyz;
            let exits: vec3f = (vec3f(1.0) - boxPos * sign(boxDir)) / max(abs(boxDir), vec3f(1e-9));
            let dist: f32 = max(min(min(exits.x, exits.y), exits.z), 0.0);

            // the rotation turns the sky inside the box, and not the box
            return cubeMapRotate(normalize(litArgs_worldPosition + nrdir * dist - uniform.{ENVIRONMENT_BOX}Center));

        #else
            return cubeMapRotate(nrdir);
        #endif
    #endif

    #if LIT_CUBEMAP_PROJECTION == BOX

        let nrdir_rotated: vec3f = cubeMapRotate(nrdir);

        let rbmax: vec3f = (uniform.envBoxMax - litArgs_worldPosition) / nrdir_rotated;
        let rbmin: vec3f = (uniform.envBoxMin - litArgs_worldPosition) / nrdir_rotated;

        let rbminmax: vec3f = select(rbmin, rbmax, nrdir_rotated > vec3f(0.0));
        let fa: f32 = min(min(rbminmax.x, rbminmax.y), rbminmax.z);

        let posonbox: vec3f = litArgs_worldPosition + nrdir_rotated * fa;
        let envBoxPos: vec3f = (uniform.envBoxMin + uniform.envBoxMax) * 0.5;
        return normalize(posonbox - envBoxPos);

    #endif
}
`;
