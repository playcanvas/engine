// Core of the VAT (Vertex Animation Texture) sampling, shared by all materials.
//
// A skinned animation is baked into an RGBA16U texture, one texel per vertex per sampled frame. A
// texel holds the whole vertex for that frame: the position quantized to 16 bits per axis over the
// bounds of the animation in xyz, and the normal octahedrally encoded as two bytes packed into w, so a
// single fetch supplies both.
//
// The texels are addressed by a flat index, `vertex * frameCount + frame`, which is wrapped into the
// texture using its power of two width. The vertex is the vertex index built-in, so no additional
// per vertex data is needed.
//
// The frame to display is supplied per instance as a fractional frame index, and the two neighboring
// frames are linearly interpolated. With VAT_BLEND the instance supplies (frameA, frameB, weight) and
// two animations are interpolated and blended, fetching the second pair of frames only while the
// weight is above zero.
export default /* glsl */`

    uniform highp usampler2D vatMap;

    // dequantization range - the minimum corner of the bounds and (bounds size / 65535)
    uniform vec3 vatBoundsMin;
    uniform vec3 vatBoundsScale;

    // the number of frames stored per vertex, and log2 of the texture width
    uniform float vatFrameCount;
    uniform float vatTextureShift;

    // the per instance frame
    #ifdef VAT_BLEND
        attribute vec4 vatFrame;
    #else
        attribute float vatFrame;
    #endif

    // the two frames straddling a playback position, and the interpolation factor between them
    struct VatFrames {
        uvec4 texel0;
        uvec4 texel1;
        float fraction;
    };

    // fetched once by vatSample and shared by vatPosition and vatNormal - the transform chunk always
    // runs before the normal chunk
    VatFrames vatFramesA;
    #ifdef VAT_BLEND
        VatFrames vatFramesB;
        float vatWeight;
    #endif

    // Wraps the flat index of a frame of this vertex into texture coordinates.
    ivec2 vatAddress(int frame) {
        int index = gl_VertexID * int(vatFrameCount) + frame;
        int shift = int(vatTextureShift);
        return ivec2(index & ((1 << shift) - 1), index >> shift);
    }

    VatFrames vatFetch(float frameIndex) {
        float frame = max(frameIndex, 0.0);
        float frameFloor = floor(frame);
        int frame0 = int(frameFloor);
        VatFrames frames;
        frames.texel0 = texelFetch(vatMap, vatAddress(frame0), 0);
        frames.texel1 = texelFetch(vatMap, vatAddress(frame0 + 1), 0);
        frames.fraction = frame - frameFloor;
        return frames;
    }

    void vatSample() {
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

    vec3 vatQuantizedPosition(VatFrames frames) {
        return mix(vec3(frames.texel0.xyz), vec3(frames.texel1.xyz), frames.fraction);
    }

    // Returns the local space position of the vertex for the current frame. Positions are
    // interpolated in their quantized form and dequantized once, as the dequantization is affine.
    vec3 vatPosition() {
        vatSample();
        vec3 quantized = vatQuantizedPosition(vatFramesA);
        #ifdef VAT_BLEND
            quantized = mix(quantized, vatQuantizedPosition(vatFramesB), vatWeight);
        #endif
        return vatBoundsMin + quantized * vatBoundsScale;
    }

    vec3 vatOctDecode(vec2 e) {
        vec3 n = vec3(e, 1.0 - abs(e.x) - abs(e.y));
        float t = max(-n.z, 0.0);
        n.xy += vec2(n.x >= 0.0 ? -t : t, n.y >= 0.0 ? -t : t);
        return normalize(n);
    }

    vec3 vatUnpackNormal(uint packed) {
        vec2 e = vec2(float(packed & 255u), float(packed >> 8u)) * (2.0 / 255.0) - 1.0;
        return vatOctDecode(e);
    }

    vec3 vatFramesNormal(VatFrames frames) {
        return mix(vatUnpackNormal(frames.texel0.w), vatUnpackNormal(frames.texel1.w), frames.fraction);
    }

    // Returns the local space normal of the vertex for the current frame. Normals are decoded before
    // they are interpolated, as the octahedral mapping is not linear.
    vec3 vatNormal() {
        vec3 normal = vatFramesNormal(vatFramesA);
        #ifdef VAT_BLEND
            normal = mix(normal, vatFramesNormal(vatFramesB), vatWeight);
        #endif
        return normalize(normal);
    }
`;
