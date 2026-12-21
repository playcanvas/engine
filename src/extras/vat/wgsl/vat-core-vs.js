// Core of the VAT (Vertex Animation Texture) sampling, shared by all materials. See the GLSL version
// for a description of the format.
export default /* wgsl */`

    var vatMap: texture_2d<u32>;

    // dequantization range - the minimum corner of the bounds and (bounds size / 65535)
    uniform vatBoundsMin: vec3f;
    uniform vatBoundsScale: vec3f;

    // the number of frames stored per vertex, and log2 of the texture width
    uniform vatFrameCount: f32;
    uniform vatTextureShift: f32;

    // the per instance frame
    #ifdef VAT_BLEND
        attribute vatFrame: vec4f;
    #else
        attribute vatFrame: f32;
    #endif

    // the two frames straddling a playback position, and the interpolation factor between them
    struct VatFrames {
        texel0: vec4u,
        texel1: vec4u,
        fraction: f32
    };

    // fetched once by vatSample and shared by vatPosition and vatNormal - the transform chunk always
    // runs before the normal chunk
    var<private> vatFramesA: VatFrames;
    #ifdef VAT_BLEND
        var<private> vatFramesB: VatFrames;
        var<private> vatWeight: f32;
    #endif

    // Wraps the flat index of a frame of this vertex into texture coordinates.
    fn vatAddress(frame: u32) -> vec2i {
        let index: u32 = pcVertexIndex * u32(uniform.vatFrameCount) + frame;
        let shift: u32 = u32(uniform.vatTextureShift);
        return vec2i(i32(index & ((1u << shift) - 1u)), i32(index >> shift));
    }

    fn vatFetch(frameIndex: f32) -> VatFrames {
        let frame: f32 = max(frameIndex, 0.0);
        let frameFloor: f32 = floor(frame);
        let frame0: u32 = u32(frameFloor);
        var frames: VatFrames;
        frames.texel0 = textureLoad(vatMap, vatAddress(frame0), 0);
        frames.texel1 = textureLoad(vatMap, vatAddress(frame0 + 1u), 0);
        frames.fraction = frame - frameFloor;
        return frames;
    }

    fn vatSample() {
        #ifdef VAT_BLEND
            vatFramesA = vatFetch(vatFrame.x);
            vatWeight = vatFrame.z;
            // the weight is the same for all vertices of an instance, so this branch is coherent
            if (vatWeight > 0.0) {
                vatFramesB = vatFetch(vatFrame.y);
            } else {
                vatFramesB = vatFramesA;
            }
        #else
            vatFramesA = vatFetch(vatFrame);
        #endif
    }

    fn vatQuantizedPosition(frames: VatFrames) -> vec3f {
        return mix(vec3f(frames.texel0.xyz), vec3f(frames.texel1.xyz), vec3f(frames.fraction));
    }

    // Returns the local space position of the vertex for the current frame. Positions are
    // interpolated in their quantized form and dequantized once, as the dequantization is affine.
    fn vatPosition() -> vec3f {
        vatSample();
        var quantized: vec3f = vatQuantizedPosition(vatFramesA);
        #ifdef VAT_BLEND
            quantized = mix(quantized, vatQuantizedPosition(vatFramesB), vec3f(vatWeight));
        #endif
        return uniform.vatBoundsMin + quantized * uniform.vatBoundsScale;
    }

    fn vatOctDecode(e: vec2f) -> vec3f {
        var n: vec3f = vec3f(e, 1.0 - abs(e.x) - abs(e.y));
        let t: f32 = max(-n.z, 0.0);
        n.x = n.x + select(t, -t, n.x >= 0.0);
        n.y = n.y + select(t, -t, n.y >= 0.0);
        return normalize(n);
    }

    fn vatUnpackNormal(packed: u32) -> vec3f {
        let e: vec2f = vec2f(f32(packed & 255u), f32(packed >> 8u)) * (2.0 / 255.0) - 1.0;
        return vatOctDecode(e);
    }

    fn vatFramesNormal(frames: VatFrames) -> vec3f {
        return mix(vatUnpackNormal(frames.texel0.w), vatUnpackNormal(frames.texel1.w), vec3f(frames.fraction));
    }

    // Returns the local space normal of the vertex for the current frame. Normals are decoded before
    // they are interpolated, as the octahedral mapping is not linear.
    fn vatNormal() -> vec3f {
        var normal: vec3f = vatFramesNormal(vatFramesA);
        #ifdef VAT_BLEND
            normal = mix(normal, vatFramesNormal(vatFramesB), vec3f(vatWeight));
        #endif
        return normalize(normal);
    }
`;
