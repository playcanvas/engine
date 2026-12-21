export default /* wgsl */`
    #include "screenDepthPS"

    varying uv0: vec2f;

    uniform uInvResolution: vec2f;

    // the view-space extent of the screen, per unit of depth with a perspective camera, and in
    // total with an orthographic one (uOrthographic is 1)
    uniform uPositionParams: vec2f;
    uniform uOrthographic: f32;

    // Largely based on 'Dominant Light Shadowing'
    // 'Lighting Technology of The Last of Us Part II' by Hawar Doghramachi, Naughty Dog, LLC

    fn getWFromProjectionMatrix(p: mat4x4f, v: vec3f) -> f32 {
        // this essentially returns (p * vec4(v, 1.0)).w, but we make some assumptions
        // this assumes a perspective projection
        return -v.z;
        // this assumes a perspective or ortho projection
        // return p[2][3] * v.z + p[3][3];
    }

    fn getViewSpaceZFromW(p: mat4x4f, w: f32) -> f32 {
        // this assumes a perspective projection
        return -w;
        // this assumes a perspective or ortho projection
        // return (w - p[3][3]) / p[2][3];
    }

    const kLog2LodRate: f32 = 3.0;

    // random number between 0 and 1, using interleaved gradient noise
    fn random(w: vec2f) -> f32 {
        const m: vec3f = vec3f(0.06711056, 0.00583715, 52.9829189);
        return fract(m.z * fract(dot(w, m.xy)));
    }

    // returns the frag coord in the GL convention with (0, 0) at the bottom-left, for each pixel to
    // take the same noise as in the GLSL shader
    fn getFragCoord() -> vec2f {
        return vec2f(pcPosition.x, round(1.0 / uniform.uInvResolution.y) - pcPosition.y);
    }

    // the view-space position at the uv, given its (negative) view-space depth. The screen's extent
    // grows with the depth with a perspective camera, and does not with an orthographic one
    fn computeViewSpacePositionFromDepth(uv: vec2f, linearDepth: f32) -> vec3f {
        return vec3f((0.5 - uv) * uniform.uPositionParams * mix(linearDepth, -1.0, uniform.uOrthographic), linearDepth);
    }

    // snap the uv to the center of the depth texture texel it falls into, so that the
    // reconstructed view-space position matches the surface point the depth was rendered at.
    // Without this, when the AO resolution is lower than the depth resolution, positions are
    // reconstructed slightly off the true surface, causing self-occlusion banding artifacts.
    fn snapToDepthTexelCenter(uv: vec2f) -> vec2f {
        let size: vec2f = vec2f(textureDimensions(uSceneDepthMap, 0));
        return (floor(uv * size) + vec2f(0.5)) / size;
    }

    fn faceNormal(dpdx: vec3f, dpdy: vec3f) -> vec3f {
        return normalize(cross(dpdx, dpdy));
    }

    // Compute normals using derivatives, which essentially results in half-resolution normals
    // this creates artifacts around geometry edges.
    // Note: when using the spirv optimizer, this results in much slower execution time because
    //       this whole expression is inlined in the AO loop below.
    fn computeViewSpaceNormalDeriv(position: vec3f) -> vec3f {
        return faceNormal(dpdx(position), dpdy(position));
    }

    // the tangent of the surface at the position, along the offset, from its neighbours on either
    // side. It takes the neighbour whose depth is nearer the position's: a neighbour across a
    // silhouette would give a surface spanning the gap, tilted so that the samples around all
    // occlude it. A neighbour off the screen has no depth, so the other one is taken
    fn computeViewSpaceTangent(position: vec3f, uv: vec2f, offset: vec2f) -> vec3f {
        let uvNext: vec2f = snapToDepthTexelCenter(uv + offset);
        let uvPrev: vec2f = snapToDepthTexelCenter(uv - offset);
        let pNext: vec3f = computeViewSpacePositionFromDepth(uvNext, -getLinearScreenDepth(uvNext));
        let pPrev: vec3f = computeViewSpacePositionFromDepth(uvPrev, -getLinearScreenDepth(uvPrev));
        let nextOnScreen: bool = all(abs(uvNext - 0.5) <= vec2f(0.5));
        let prevOnScreen: bool = all(abs(uvPrev - 0.5) <= vec2f(0.5));
        let useNext: bool = nextOnScreen && (!prevOnScreen || abs(pNext.z - position.z) <= abs(pPrev.z - position.z));
        return select(position - pPrev, pNext - position, useNext);
    }

    // Compute normals directly from the depth texture, resulting in full resolution normals
    fn computeViewSpaceNormalDepth(position: vec3f, uv: vec2f) -> vec3f {
        let dpdx: vec3f = computeViewSpaceTangent(position, uv, vec2f(uniform.uInvResolution.x, 0.0));
        let dpdy: vec3f = computeViewSpaceTangent(position, uv, vec2f(0.0, uniform.uInvResolution.y));
        return faceNormal(dpdx, dpdy);
    }

    // Ambient Occlusion, largely inspired from:
    // 'The Alchemy Screen-Space Ambient Obscurance Algorithm' by Morgan McGuire
    // 'Scalable Ambient Obscurance' by Morgan McGuire, Michael Mara and David Luebke

    uniform uSampleCount: vec2f;

    const PI: f32 = 3.14159;

    fn startPosition(noise: f32) -> vec2f {
        let angle: f32 = ((2.0 * PI) * 2.4) * noise;
        return vec2f(cos(angle), sin(angle));
    }

    uniform uAngleIncCosSin: vec2f;

    fn tapAngleStep() -> mat2x2f {
        let t: vec2f = uniform.uAngleIncCosSin;
        return mat2x2f(vec2f(t.x, t.y), vec2f(-t.y, t.x));
    }

    fn tapLocationFast(i: f32, p: vec2f, noise_in: f32) -> vec3f {
        let radius: f32 = (i + noise_in + 0.5) * uniform.uSampleCount.y;
        return vec3f(p.x, p.y, radius * radius);
    }

    uniform uMaxLevel: f32;
    uniform uInvRadiusSquared: f32;
    uniform uMinHorizonAngleSineSquared: f32;
    uniform uBias: f32;
    uniform uPeak2: f32;

    fn computeAmbientOcclusionSAO(occlusion_ptr: ptr<function, f32>, i: f32, ssDiskRadius: f32,
            uv: vec2f, origin: vec3f, normal: vec3f,
            tapPosition: vec2f, noise: f32) {

        let tap: vec3f = tapLocationFast(i, tapPosition, noise);

        let ssRadius: f32 = max(1.0, tap.z * ssDiskRadius); // at least 1 pixel screen-space radius

        // the uv's y runs down the screen, so the tap is mirrored to place it on the screen where the
        // GLSL shader does
        let uvSamplePos: vec2f = snapToDepthTexelCenter(uv + (ssRadius * vec2f(tap.x, -tap.y)) * uniform.uInvResolution);

        // TODO: level is not used, but could be used with mip-mapped depth texture
        let level: f32 = clamp(floor(log2(ssRadius)) - kLog2LodRate, 0.0, uniform.uMaxLevel);
        let occlusionDepth: f32 = -getLinearScreenDepth(uvSamplePos);
        let p: vec3f = computeViewSpacePositionFromDepth(uvSamplePos, occlusionDepth);

        // now we have the sample, compute AO
        let v: vec3f = p - origin;        // sample vector
        let vv: f32 = dot(v, v);       // squared distance
        let vn: f32 = dot(v, normal);  // distance * cos(v, normal)

        // discard samples that are outside of the radius, preventing distant geometry to cast
        // shadows -- there are many functions that work and choosing one is an artistic decision.
        var w_val: f32 = max(0.0, 1.0 - vv * uniform.uInvRadiusSquared);
        w_val = w_val * w_val;

        // discard samples that are too close to the horizon to reduce shadows cast by geometry
        // not sufficiently tessellated. The goal is to discard samples that form an angle 'beta'
        // smaller than 'epsilon' with the horizon. We already have dot(v,n) which is equal to the
        // sin(beta) * |v|. So the test simplifies to vn^2 < vv * sin(epsilon)^2.
        w_val = w_val * step(vv * uniform.uMinHorizonAngleSineSquared, vn * vn);

        // discard samples off the screen, where the depth is unknown. The depth of the edge, placed
        // at the position off the screen, makes up a surface in front of one receding past the edge
        let onScreen: vec2f = step(abs(uvSamplePos - 0.5), vec2f(0.5));
        w_val = w_val * onScreen.x * onScreen.y;

        *occlusion_ptr = *occlusion_ptr + w_val * max(0.0, vn + origin.z * uniform.uBias) / (vv + uniform.uPeak2);
    }

    uniform uProjectionScaleRadius: f32;
    uniform uIntensity: f32;
    uniform uRandomize: f32;

    fn scalableAmbientObscurance(uv: vec2f, origin: vec3f, normal: vec3f) -> f32 {
        let noise: f32 = random(getFragCoord()) + uniform.uRandomize;
        var tapPosition: vec2f = startPosition(noise);
        let angleStep: mat2x2f = tapAngleStep();

        // Choose the screen-space sample radius: the world-space radius projected at the depth
        // of the origin, or at any depth with an orthographic camera
        let ssDiskRadius: f32 = uniform.uProjectionScaleRadius / mix(-origin.z, 1.0, uniform.uOrthographic);

        var occlusion: f32 = 0.0;
        for (var i: i32 = 0; i < i32(uniform.uSampleCount.x); i = i + 1) {
            computeAmbientOcclusionSAO(&occlusion, f32(i), ssDiskRadius, uv, origin, normal, tapPosition, noise);
            tapPosition = angleStep * tapPosition;
        }
        return occlusion;
    }

    uniform uPower: f32;

    @fragment
    fn fragmentMain(input: FragmentInput) -> FragmentOutput {
        var output: FragmentOutput;

        let uv: vec2f = snapToDepthTexelCenter(input.uv0);

        let depth: f32 = -getLinearScreenDepth(uv);

        // the sky, and anything else at the far clip, is unoccluded: skip its normal and samples
        if (-depth >= 0.999 * uniform.camera_params.y) {
            output.color = vec4f(1.0);
            return output;
        }

        let origin: vec3f = computeViewSpacePositionFromDepth(uv, depth);
        let normal: vec3f = computeViewSpaceNormalDepth(origin, uv);

        var occlusion: f32 = 0.0;
        if (uniform.uIntensity > 0.0) {
            occlusion = scalableAmbientObscurance(uv, origin, normal);
        }

        // occlusion to visibility
        var ao: f32 = max(0.0, 1.0 - occlusion * uniform.uIntensity);
        ao = pow(ao, uniform.uPower);

        output.color = vec4f(ao, ao, ao, 1.0);
        return output;
    }
`;
