// The noise the desert is made of, in GLSL and WGSL. All of it repeats without a seam.
//
// `sandNoise` and `sandFbm` are plain gradient noise. `sandWaves` is what makes dunes and ripples: a phasor
// noise, a sum of many small wave packets which roughly agree on where their crests are. Its result is a
// point on a circle, whose angle is how far along a wave a place is. Rows of waves drawn from that angle
// wander, split in two and run out the way the ridges of real sand do, while their profile stays whatever
// shape is asked for - a long windward slope and a short steep lee, for example.

const noiseGLSL = /* glsl */ `
    vec4 sandHash(ivec2 p, uint seed) {
        uvec3 v = uvec3(uvec2(p), seed) * 1664525u + 1013904223u;
        v.x += v.y * v.z;
        v.y += v.z * v.x;
        v.z += v.x * v.y;
        v ^= v >> 16u;
        v.x += v.y * v.z;
        v.y += v.z * v.x;
        v.z += v.x * v.y;
        return vec4(vec3(v & 0xffffffu), float((v.x ^ (v.y >> 3u)) & 0xffffffu)) / 16777216.0;
    }

    ivec2 sandWrap(ivec2 p, int period) {
        return ((p % period) + period) % period;
    }

    float sandCorner(ivec2 cell, vec2 offset, int period, uint seed) {
        float angle = sandHash(sandWrap(cell, period), seed).x * 6.2831853;
        return dot(vec2(cos(angle), sin(angle)), offset);
    }

    // about -1 to 1, repeating every so many units
    float sandNoise(vec2 p, int period, uint seed) {
        ivec2 i = ivec2(floor(p));
        vec2 f = fract(p);
        vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
        float a = sandCorner(i, f, period, seed);
        float b = sandCorner(i + ivec2(1, 0), f - vec2(1.0, 0.0), period, seed);
        float c = sandCorner(i + ivec2(0, 1), f - vec2(0.0, 1.0), period, seed);
        float d = sandCorner(i + ivec2(1, 1), f - vec2(1.0, 1.0), period, seed);
        return mix(mix(a, b, u.x), mix(c, d, u.x), u.y) * 1.5;
    }

    float sandFbm(vec2 p, int period, int octaves, uint seed) {
        float sum = 0.0;
        float weight = 0.5;
        for (int i = 0; i < octaves; i++) {
            sum += sandNoise(p, period, seed + uint(i) * 7u) * weight;
            p *= 2.0;
            period *= 2;
            weight *= 0.5;
        }
        return sum;
    }

    // p: the position, in cells - cells: how many of them across the tile - wave: how many waves there are
    // across the tile along each axis - spread: how much the packets turn, in radians - jitter: how much
    // they disagree on the phase, in waves
    vec2 sandWaves(vec2 p, int cells, vec2 wave, float spread, float jitter, uint seed) {
        ivec2 middle = ivec2(floor(p));
        vec2 k = wave / float(cells);
        vec2 sum = vec2(0.0);
        float total = 0.0001;
        for (int j = -1; j <= 1; j++) {
            for (int i = -1; i <= 1; i++) {
                ivec2 cell = middle + ivec2(i, j);
                ivec2 wrapped = sandWrap(cell, cells);
                for (uint n = 0u; n < 3u; n++) {
                    vec4 r = sandHash(wrapped, seed + n * 31u);
                    vec2 at = vec2(cell) + r.xy;
                    vec2 d = p - at;
                    float fall = max(1.0 - dot(d, d), 0.0);
                    fall *= fall * fall;
                    float angle = (r.z - 0.5) * 2.0 * spread;
                    float c = cos(angle);
                    float s = sin(angle);
                    vec2 turned = vec2(k.x * c - k.y * s, k.x * s + k.y * c);
                    float phase = 6.2831853 * (dot(turned, d) + dot(k, at) + (r.w - 0.5) * 2.0 * jitter);
                    sum += fall * vec2(cos(phase), sin(phase));
                    total += fall;
                }
            }
        }
        return sum / total;
    }

    // how far along the wave a place is, from 0 to 1
    float sandPhase(vec2 wave) {
        return fract(atan(wave.y, wave.x) / 6.2831853 + 1.0);
    }
`;

const noiseWGSL = /* wgsl */ `
    fn sandHash(p: vec2i, seed: u32) -> vec4f {
        var v = vec3u(bitcast<vec2u>(p), seed) * 1664525u + 1013904223u;
        v.x += v.y * v.z;
        v.y += v.z * v.x;
        v.z += v.x * v.y;
        v = v ^ (v >> vec3u(16u));
        v.x += v.y * v.z;
        v.y += v.z * v.x;
        v.z += v.x * v.y;
        return vec4f(vec3f(v & vec3u(0xffffffu)), f32((v.x ^ (v.y >> 3u)) & 0xffffffu)) / 16777216.0;
    }

    fn sandWrap(p: vec2i, period: i32) -> vec2i {
        return ((p % period) + period) % period;
    }

    fn sandCorner(cell: vec2i, offset: vec2f, period: i32, seed: u32) -> f32 {
        let angle = sandHash(sandWrap(cell, period), seed).x * 6.2831853;
        return dot(vec2f(cos(angle), sin(angle)), offset);
    }

    // about -1 to 1, repeating every so many units
    fn sandNoise(p: vec2f, period: i32, seed: u32) -> f32 {
        let i = vec2i(floor(p));
        let f = fract(p);
        let u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
        let a = sandCorner(i, f, period, seed);
        let b = sandCorner(i + vec2i(1, 0), f - vec2f(1.0, 0.0), period, seed);
        let c = sandCorner(i + vec2i(0, 1), f - vec2f(0.0, 1.0), period, seed);
        let d = sandCorner(i + vec2i(1, 1), f - vec2f(1.0, 1.0), period, seed);
        return mix(mix(a, b, u.x), mix(c, d, u.x), u.y) * 1.5;
    }

    fn sandFbm(pIn: vec2f, periodIn: i32, octaves: i32, seed: u32) -> f32 {
        var p = pIn;
        var period = periodIn;
        var sum = 0.0;
        var weight = 0.5;
        for (var i = 0; i < octaves; i++) {
            sum += sandNoise(p, period, seed + u32(i) * 7u) * weight;
            p *= 2.0;
            period *= 2;
            weight *= 0.5;
        }
        return sum;
    }

    // p: the position, in cells - cells: how many of them across the tile - wave: how many waves there are
    // across the tile along each axis - spread: how much the packets turn, in radians - jitter: how much
    // they disagree on the phase, in waves
    fn sandWaves(p: vec2f, cells: i32, wave: vec2f, spread: f32, jitter: f32, seed: u32) -> vec2f {
        let middle = vec2i(floor(p));
        let k = wave / f32(cells);
        var sum = vec2f(0.0);
        var total = 0.0001;
        for (var j = -1; j <= 1; j++) {
            for (var i = -1; i <= 1; i++) {
                let cell = middle + vec2i(i, j);
                let wrapped = sandWrap(cell, cells);
                for (var n = 0u; n < 3u; n++) {
                    let r = sandHash(wrapped, seed + n * 31u);
                    let at = vec2f(cell) + r.xy;
                    let d = p - at;
                    var fall = max(1.0 - dot(d, d), 0.0);
                    fall *= fall * fall;
                    let angle = (r.z - 0.5) * 2.0 * spread;
                    let c = cos(angle);
                    let s = sin(angle);
                    let turned = vec2f(k.x * c - k.y * s, k.x * s + k.y * c);
                    let phase = 6.2831853 * (dot(turned, d) + dot(k, at) + (r.w - 0.5) * 2.0 * jitter);
                    sum += fall * vec2f(cos(phase), sin(phase));
                    total += fall;
                }
            }
        }
        return sum / total;
    }

    // how far along the wave a place is, from 0 to 1
    fn sandPhase(wave: vec2f) -> f32 {
        return fract(atan2(wave.y, wave.x) / 6.2831853 + 1.0);
    }
`;

/**
 * The noise functions, for shaders to include in their source.
 */
export const sandNoiseChunks = { glsl: noiseGLSL, wgsl: noiseWGSL };
