// SOG v3 blind data decoding (RGBA8 and integer textures), used by the generated getBlind_<name>() accessors (see
// gsplat-sog-blind.js). Their arguments are constants, so the shifts and masks fold away.
export default /* glsl */`
// the low 'bits' bits set (1 to 32). Not written as 0xffffffffu >> (32u - bits): WebGL on D3D11
// (ANGLE) returns all bits set for that when bits is a function parameter, so no field was masked.
uint sogBlindMask(uint bits) {
    return bits >= 32u ? 0xffffffffu : (1u << bits) - 1u;
}

// the 'bytes' little-endian bytes of an RGBA8 texel starting at byte 'offset' (0 = R)
uint sogBlindBits(vec4 texel, uint offset, uint bytes) {
    uvec4 b = uvec4(texel * 255.0 + 0.5);
    uint word = b.x | (b.y << 8u) | (b.z << 16u) | (b.w << 24u);
    return (word >> (8u * offset)) & sogBlindMask(8u * bytes);
}

float sogBlindF16(uint bits) {
    return unpackHalf2x16(bits).x;
}

float sogBlindF32(uint bits) {
    return uintBitsToFloat(bits);
}

// the 'bits' bits of a 32-bit integer texel channel starting at bit 'offset'
uint sogBlindField32(uint word, uint offset, uint bits) {
    return (word >> offset) & sogBlindMask(bits);
}

// a unorm code of 'steps' steps, mapped linearly to range = [lo, hi]
float sogBlindUnorm(uint bits, float steps, vec2 range) {
    return range.x + float(bits) / steps * (range.y - range.x);
}
`;
