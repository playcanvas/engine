export default /* glsl */`

#if LIT_CUBEMAP_PROJECTION == BOX
    uniform vec3 envBoxMin;
    uniform vec3 envBoxMax;
#endif

// the box of the environment providing the reflections, of the scene or of the material
#ifdef LIT_ENVIRONMENT_BOX
    uniform mat4 {ENVIRONMENT_BOX}Matrix;     // from the world to the box, a cube from -1 to 1
    uniform vec3 {ENVIRONMENT_BOX}Center;     // the point the sky was captured from, in world space
#endif

vec3 cubeMapProject(vec3 nrdir) {

    #if LIT_CUBEMAP_PROJECTION == NONE
        #ifdef LIT_ENVIRONMENT_BOX

            // the distance to where the ray leaves the box, found in the space of the box, is the
            // same in world space. A surface outside the box is handled as if it was on it
            vec3 boxPos = ({ENVIRONMENT_BOX}Matrix * vec4(litArgs_worldPosition, 1.0)).xyz;
            vec3 boxDir = mat3({ENVIRONMENT_BOX}Matrix) * nrdir;
            vec3 exits = (1.0 - boxPos * sign(boxDir)) / max(abs(boxDir), 1e-9);
            float dist = max(min(min(exits.x, exits.y), exits.z), 0.0);

            // the rotation turns the sky inside the box, and not the box
            return cubeMapRotate(normalize(litArgs_worldPosition + nrdir * dist - {ENVIRONMENT_BOX}Center));

        #else
            return cubeMapRotate(nrdir);
        #endif
    #endif

    #if LIT_CUBEMAP_PROJECTION == BOX

        nrdir = cubeMapRotate(nrdir);

        vec3 rbmax = (envBoxMax - litArgs_worldPosition) / nrdir;
        vec3 rbmin = (envBoxMin - litArgs_worldPosition) / nrdir;

        vec3 rbminmax = mix(rbmin, rbmax, vec3(greaterThan(nrdir, vec3(0.0))));
        float fa = min(min(rbminmax.x, rbminmax.y), rbminmax.z);

        vec3 posonbox = litArgs_worldPosition + nrdir * fa;
        vec3 envBoxPos = (envBoxMin + envBoxMax) * 0.5;
        return normalize(posonbox - envBoxPos);

    #endif
}
`;
