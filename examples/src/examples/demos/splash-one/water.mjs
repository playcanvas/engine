// The sea of the Splash One demo.
//
// From the air, water is mostly what it reflects. Each wave is far too small to see, but together they
// decide how the sea looks - how wide the glitter of the sun spreads, and how much of the sky and of the
// mountains across the fjord shows in it. So the shader follows the statistics of the waves: those large
// enough to make out are drawn, from three bands of a texture of wind driven waves, and as they shrink
// below the size of a pixel, their slopes carry on as the roughness of the surface instead (after Cox
// and Munk, and Bruneton et al., Real-time Realistic Ocean Lighting). Slicks and gusts of the wind vary
// that roughness, in streaks that run downwind.
//
// Under the reflection is the color of the water itself - near black blue where it is deep, and over the
// pale rock and sand of the shallows turquoise, as water takes the red out of the light first. How deep
// it is comes from the map of the landscape, rather than from the depth buffer, which is far too coarse
// at a distance to tell a shore from the water over it.

import {
    ADDRESS_REPEAT,
    BLEND_NORMAL,
    Entity,
    FILTER_LINEAR,
    FILTER_LINEAR_MIPMAP_LINEAR,
    Mesh,
    MeshInstance,
    PIXELFORMAT_RGBA8,
    PlaneGeometry,
    SEMANTIC_POSITION,
    ShaderMaterial,
    Texture,
    Vec2,
    math
} from 'playcanvas';

import { atmosphereChunks, cloudShadowChunks } from './atmosphere.mjs';
import { cloudReflectionChunks } from './clouds.mjs';
import { FLOES, FLOE_DEPTH, createFloeTexture } from './ice.mjs';
import { snowLightGLSL, snowLightWGSL } from './snow.mjs';

/**
 * @import { AppBase, Color, GraphicsDevice, Layer, Vec3 } from 'playcanvas'
 */

/**
 * Generates a tileable texture of wind driven waves - the sum of a few dozen trains of waves of many
 * lengths, all running roughly downwind, along x. Every wave fits a whole number of times across the
 * texture, so it tiles.
 *
 * @param {GraphicsDevice} device - The graphics device.
 * @param {number} seed - The seed.
 * @returns {{ texture: Texture, spread: number }} The waves, with the slope across x and y of the
 * surface in red and green, and the root mean square of those slopes.
 */
const createWaveTexture = (device, seed) => {
    const size = 256;
    let state = seed * 9301 + 49297;
    const random = () => {
        state = (state * 9301 + 49297) % 233280;
        return state / 233280;
    };

    // the trains of waves - the shorter ones spread further from the wind's direction
    const waves = [];
    for (let i = 0; i < 48; i++) {
        const k = 3 * Math.pow(14, random());
        const spread = 0.5 + (k / 42) * 0.9;
        const angle = (random() + random() + random() - 1.5) * spread * 1.6;
        const kx = Math.round(k * Math.cos(angle));
        const ky = Math.round(k * Math.sin(angle));
        if (kx === 0 && ky === 0) {
            continue;
        }
        waves.push({ kx, ky, amplitude: Math.pow(Math.hypot(kx, ky), -1.15), phase: random() * Math.PI * 2 });
    }

    const slopes = new Float32Array(size * size * 2);
    const table = new Float32Array(size);
    for (const { kx, ky, amplitude, phase } of waves) {
        // a whole number of waves fit across the texture, so the angle only takes as many values as it has pixels
        for (let i = 0; i < size; i++) {
            table[i] = -amplitude * Math.sin((i / size) * Math.PI * 2 + phase);
        }
        for (let y = 0, o = 0; y < size; y++) {
            for (let x = 0; x < size; x++, o += 2) {
                const slope = table[(((kx * x + ky * y) % size) + size) % size];
                slopes[o] += slope * kx;
                slopes[o + 1] += slope * ky;
            }
        }
    }

    let steepest = 0;
    let sum = 0;
    for (let i = 0; i < slopes.length; i++) {
        steepest = Math.max(steepest, Math.abs(slopes[i]));
        sum += slopes[i] * slopes[i];
    }

    const pixels = new Uint8Array(size * size * 4);
    for (let o = 0; o < size * size; o++) {
        pixels[o * 4] = Math.round((slopes[o * 2] / steepest) * 127.5 + 127.5);
        pixels[o * 4 + 1] = Math.round((slopes[o * 2 + 1] / steepest) * 127.5 + 127.5);
        pixels[o * 4 + 2] = 255;
        pixels[o * 4 + 3] = 255;
    }

    const texture = new Texture(device, {
        name: 'WaterWaves',
        width: size,
        height: size,
        format: PIXELFORMAT_RGBA8,
        mipmaps: true,
        minFilter: FILTER_LINEAR_MIPMAP_LINEAR,
        magFilter: FILTER_LINEAR,
        addressU: ADDRESS_REPEAT,
        addressV: ADDRESS_REPEAT,
        anisotropy: 8,
        levels: [pixels]
    });
    return { texture, spread: Math.sqrt((sum / (size * size)) * 1) / steepest };
};

const waterVertexGLSL = /* glsl */ `
    attribute vec3 vertex_position;

    uniform mat4 matrix_model;
    uniform mat4 matrix_viewProjection;

    varying vec3 vWorldPos;

    void main(void) {
        vec4 world = matrix_model * vec4(vertex_position, 1.0);
        gl_Position = matrix_viewProjection * world;
        vWorldPos = world.xyz;
    }
`;

const waterFragmentGLSL = /* glsl */ `
    #include "gammaPS"

    ${atmosphereChunks.glsl}
    ${cloudShadowChunks.glsl}
    ${cloudReflectionChunks.glsl}

    uniform vec3 view_position;
    uniform sampler2D uWaves;
    uniform sampler2D uNoise;

    // the maps of the landscape, from the finest level to the widest, and of the middle one also its surface
    uniform highp sampler2D uRelief0;
    uniform highp sampler2D uRelief1;
    uniform highp sampler2D uRelief2;
    uniform sampler2D uSurface1;

    // per level - the scale from the world to its maps, the offset, and how far it reaches
    uniform vec4 uLevels[3];

    uniform float uTime;
    uniform vec3 uSunDir;
    uniform vec3 uSunColor;
    uniform vec3 uSkyColor;

    // the direction of the wind, its strength, and the spread of the slopes in the texture of waves
    uniform vec4 uWind;

    // how sheltered the water is, for the ice of the winter to grow on, how much ice drifts, and its shapes
    #ifdef WINTER
        uniform sampler2D uShelter;
        uniform sampler2D uDrift;
        uniform sampler2D uFloes;

        ${snowLightGLSL}
    #endif

    varying vec3 vWorldPos;

    // the height of the ground under a point, and how far it is above the shadow of the mountains
    vec2 waterRelief(vec2 p, vec2 dx, vec2 dy) {
        float reach = max(abs(p.x), abs(p.y));
        if (reach < uLevels[0].z) {
            vec4 level = uLevels[0];
            return textureGrad(uRelief0, p * level.x + level.y, dx * level.x, dy * level.x).xy;
        }
        if (reach < uLevels[1].z) {
            vec4 level = uLevels[1];
            return textureGrad(uRelief1, p * level.x + level.y, dx * level.x, dy * level.x).xy;
        }
        vec4 level = uLevels[2];
        return textureGrad(uRelief2, p * level.x + level.y, dx * level.x, dy * level.x).xy;
    }

    // One band of waves - the wave texture at its own size, turned a little off the wind, and drifting
    // downwind at about the speed waves that long travel. Returns the slope of the water in the world.
    vec2 waterBand(vec2 p, vec2 wind, float size, float turn, float speed) {
        float c = cos(turn);
        float s = sin(turn);
        vec2 along = vec2(wind.x * c - wind.y * s, wind.x * s + wind.y * c);
        vec2 across = vec2(-along.y, along.x);
        vec2 q = vec2(dot(p, along) - uTime * speed, dot(p, across));
        vec2 n = texture2D(uWaves, q / size + turn).xy * 2.0 - 1.0;
        return along * n.x + across * n.y;
    }

    // noise of a random value at every whole point, with a hash from multiplies alone (after Dave Hoskins,
    // Hash without Sine)
    float waterHash(vec2 p) {
        vec3 q = fract(p.xyx * 0.1031);
        q += dot(q, q.yzx + 33.33);
        return fract((q.x + q.y) * q.z);
    }

    float waterGrain(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(waterHash(i), waterHash(i + vec2(1.0, 0.0)), f.x), mix(waterHash(i + vec2(0.0, 1.0)), waterHash(i + 1.0), f.x), f.y);
    }

    // The grain of the glitter. Waves too small to see still flash one by one, whatever the distance, so
    // it is a noise at the scale that keeps it a few pixels wide, blended from one scale to the next.
    // Averages about one.
    float waterSparkle(vec2 p, float footprint) {
        float octave = log2(max(footprint, 0.06));
        float size = exp2(floor(octave)) * 1.15;
        return mix(0.6, 1.8, smoothstep(0.35, 0.85, mix(waterGrain(p / size), waterGrain(p / (size * 2.0)), fract(octave))));
    }

    // The land across the water, reflected in it - a march along the reflected ray over the map of the
    // landscape, in steps that grow with the distance. The rougher the water, the softer the edge of the
    // reflection. Returns the color of the land, and how much of the reflection it covers.
    vec4 waterLand(vec2 p, vec3 R, float soft, vec3 sun, vec3 sky) {
        vec4 level = uLevels[1];
        float flat_ = max(length(R.xz), 0.001);
        vec2 dir = R.xz / flat_;
        float rise = R.y / flat_;
        float t = 45.0;
        float cover = 0.0;
        vec2 hit = p;
        for (int k = 0; k < 24; k++) {
            vec2 q = p + dir * t;
            if (max(abs(q.x), abs(q.y)) > level.z || t * rise > 1200.0) {
                break;
            }
            float h = texture2DLod(uRelief1, q * level.x + level.y, clamp(log2(t * 0.004), 0.0, 4.0)).x;
            float c = smoothstep(-soft, soft, (h - 4.0) / t - rise);
            if (c > cover) {
                cover = c;
                hit = q;
            }
            if (cover > 0.98) {
                break;
            }
            t *= 1.26;
        }
        if (cover <= 0.0) {
            return vec4(0.0);
        }
        vec2 uv = hit * level.x + level.y;
        vec4 surface = texture2DLod(uSurface1, uv, 1.0);
        float lit = smoothstep(-20.0, 20.0, texture2DLod(uRelief1, uv, 1.0).y);
        vec2 lean = surface.xy * 2.0 - 1.0;
        vec3 N = vec3(lean.x, sqrt(max(1.0 - dot(lean, lean), 0.01)), lean.y);
        vec3 ground = mix(vec3(0.06, 0.08, 0.026), vec3(0.13, 0.126, 0.115), smoothstep(0.2, 0.4, 1.0 - N.y));
        #ifdef WINTER
            ground = mix(vec3(0.52, 0.56, 0.62), vec3(0.2), smoothstep(0.25, 0.42, 1.0 - N.y));
        #endif
        return vec4(ground * (sun * max(dot(N, uSunDir), 0.0) * lit + sky * surface.w), cover);
    }

    #ifdef WINTER
    // The floes of one size - the map of their shapes, turned, with this many meters from one floe to the next. There
    // are as many of them as there is ice. Returns how much of the water they cover, how much of what shows through
    // it is the ice under it around them, how bright they are, and how much their edges face the sun.
    vec4 waterFloe(vec2 p, vec2 dx, vec2 dy, vec2 sun, float size, float turn, float amount, float ragged, float footprint) {
        float c = cos(turn);
        float s = sin(turn);
        float scale = 1.0 / (size * ${FLOES}.0);
        vec2 uv = vec2(p.x * c - p.y * s, p.x * s + p.y * c) * scale + turn;
        vec2 du = vec2(dx.x * c - dx.y * s, dx.x * s + dx.y * c) * scale;
        vec2 dv = vec2(dy.x * c - dy.y * s, dy.x * s + dy.y * c) * scale;
        vec4 floe = textureGrad(uFloes, uv, du, dv);
        float there = smoothstep(-0.02, 0.02, amount - floe.g);

        // the less ice there is, the further apart the floes are, and the more of them has broken off
        float gap = size * (mix(0.2, 0.045, amount) + ragged * 0.16);
        float inside = floe.r * size * ${FLOE_DEPTH} - gap;
        float soft = max(footprint * 0.5, 0.12);
        float cover = smoothstep(-soft, soft, inside) * there;
        float around = smoothstep(-min(gap, 1.2 + size * 0.05), 0.0, inside) * there;

        // the edge that faces the sun is where the next step towards the sun leads off the floe
        vec2 toSun = vec2(sun.x * c - sun.y * s, sun.x * s + sun.y * c) * scale * max(1.1, footprint);
        float edge = (floe.r - textureGrad(uFloes, uv + toSun, du, dv).r) * size * ${FLOE_DEPTH} / max(1.1, footprint);
        float rim = clamp(edge, -1.0, 1.0) * (1.0 - smoothstep(0.7, 1.9 + footprint, inside));

        // where they are too small to see, only how much of the water they cover shows
        float far = smoothstep(size * 0.22, size * 0.7, footprint);
        cover = mix(cover, amount * mix(0.38, 0.8, amount), far);
        return vec4(cover, around * (1.0 - far), mix(floe.b, 0.5, far), rim * (1.0 - far));
    }
    #endif

    void main(void) {
        vec2 p = vWorldPos.xz;
        vec3 toCamera = view_position - vWorldPos;
        float dist = length(toCamera);
        vec3 V = toCamera / dist;
        float time = uTime;
        vec2 wind = uWind.xy;
        vec2 dx = dFdx(p);
        vec2 dy = dFdy(p);
        float footprint = length(abs(dx) + abs(dy));

        // Where the wind reaches the water and where it does not - broad calms and fresher patches, and
        // the slicks, streaks of smooth water drawn out downwind.
        vec2 downwind = vec2(dot(p, wind), dot(p, vec2(-wind.y, wind.x)));
        vec4 calmA = texture2D(uNoise, p / 10600.0 + time * 0.0001);
        vec4 calmB = texture2D(uNoise, downwind / vec2(7800.0, 2300.0) - vec2(time * 0.0003, 0.0));
        vec4 streaks = texture2D(uNoise, downwind / vec2(3000.0, 520.0) - vec2(time * 0.001, 0.0));
        vec4 detail = texture2D(uNoise, vec2(p.x * 0.8 - p.y * 0.6, p.x * 0.6 + p.y * 0.8) / 346.0) * 0.6 +
                      texture2D(uNoise, vec2(p.x * 0.35 + p.y * 0.94, p.y * 0.35 - p.x * 0.94) / 502.0) * 0.6 - 0.1;
        float gust = smoothstep(0.25, 0.75, calmA.r * 0.45 + calmB.g * 0.55);
        float slick = smoothstep(0.45, 0.8, streaks.b * 0.6 + detail.a * 0.4);
        float fresh = uWind.z * mix(0.6, 1.1, gust) * (1.0 - slick * 0.35);

        // the ground under the water, and the shadow of the mountains on it
        vec2 relief = waterRelief(p, dx, dy);
        float depth = max(-relief.x, 0.0);
        float lit = smoothstep(-10.0, 8.0, relief.y - relief.x);

        // In winter ice grows on the water that lies still, in the inner bays and all over the lakes. It is thin
        // and dark at its edges, and white where snow has settled on it.
        float ice = 0.0;
        float frost = 0.0;
        #ifdef WINTER
        float inside = step(max(abs(p.x), abs(p.y)), uLevels[0].z);
        vec4 shelterMap = texture2DLod(uShelter, p * uLevels[0].x + uLevels[0].y, 0.0);
        float shelter = shelterMap.r * inside;
        vec4 floes = texture2DLod(uNoise, p / 1220.0, log2(max(footprint * 0.21, 1.0))) * 0.62 + texture2DLod(uNoise, p.yx / 234.0, log2(max(footprint * 1.1, 1.0))) * 0.38;
        float grown = shelter * 1.25 - 0.32 - floes.r;
        ice = smoothstep(0.0, 0.015 + footprint * 0.003, grown);
        frost = ice * smoothstep(0.02, 0.16, grown + (floes.g - 0.5) * 0.7) * mix(0.25, 1.0, smoothstep(0.36, 0.56, floes.b * 0.45 + streaks.g * 0.35 + detail.r * 0.2 + grown * 0.08));

        // Further out it drifts. The wind and the currents draw it out into bands, and break it up.
        float glow = 0.0;
        float rim = 0.0;
        float slush = 0.0;
        vec2 outer = p * uLevels[1].x + uLevels[1].y;
        float drifting = mix(texture2DLod(uDrift, outer, 0.0).r, shelterMap.g, inside) * step(max(abs(p.x), abs(p.y)), uLevels[1].z);
        if (drifting > 0.004) {
            float bands = calmB.b * 0.3 + streaks.r * 0.3 + floes.a * 0.4 - 0.5;
            float amount = clamp(drifting * 1.1 + bands * 1.7 * smoothstep(0.0, 0.25, drifting), 0.0, 1.0);
            float ragged = floes.g * 0.4 + detail.r * 0.6 - 0.5;
            vec2 toSun = normalize(uSunDir.xz + 0.0001);
            vec4 large = waterFloe(p, dx, dy, toSun, 74.0, 0.4, smoothstep(0.3, 1.0, amount) * 0.62, ragged, footprint);
            vec4 middling = waterFloe(p, dx, dy, toSun, 23.0, 1.7, smoothstep(0.12, 0.9, amount) * 0.62, ragged, footprint);
            vec4 small = waterFloe(p, dx, dy, toSun, 6.5, 2.9, smoothstep(0.04, 0.75, amount) * 0.6, ragged, footprint);
            float drift = 1.0 - (1.0 - large.x) * (1.0 - middling.x) * (1.0 - small.x);
            glow = max(max(large.y, middling.y), small.y * 0.7) * (1.0 - drift);
            rim = mix(mix(small.w * 0.5, middling.w, middling.x), large.w, large.x) * drift;
            slush = mix(mix(small.z * 0.5 + 0.35, middling.z * 0.45, middling.x), large.z * 0.22, large.x);
            frost = max(frost, drift * (1.0 - slush * 0.32) * mix(1.0, mix(0.55, 1.04, smoothstep(0.3, 0.56, detail.g * 0.55 + floes.b * 0.45)), 1.0 - smoothstep(4.0, 14.0, footprint)));
            ice = max(ice, drift);
        }
        #endif

        // The variance of the slopes of the waves, all of them together and in each of the bands. A band
        // fades out as its waves shrink below the size of a pixel, and what is lost adds to the roughness.
        // Ice lies on them, and calms the water between it.
        float variance = (0.0016 + 0.017 * fresh) * (1.0 - ice * 0.85);
        #ifdef WINTER
            variance *= (1.0 - drifting * 0.6);
        #endif
        vec3 fade = 1.0 - smoothstep(vec3(9.0, 31.0, 97.0) / 110.0, vec3(9.0, 31.0, 97.0) / 26.0, vec3(footprint));
        vec3 share = vec3(0.42, 0.33, 0.15) * variance;
        vec3 strength = sqrt(share) / uWind.w;
        vec2 waves = waterBand(p, wind, 9.0, 0.7, 1.7) * strength.x * fade.x +
                     waterBand(p, wind, 31.0, -0.35, 3.1) * strength.y * fade.y +
                     waterBand(p, wind, 97.0, 0.2, 5.4) * strength.z * fade.z;
        vec3 N = normalize(vec3(-waves.x, 1.0, -waves.y));
        float rough = variance - dot(share, fade * fade);
        float sigma = sqrt(rough);

        // The color of the water, lit from above - the sea bed, dimmed by the water over it, red first,
        // and past that the faint blue the depths scatter back.
        float sunUp = max(uSunDir.y, 0.0);
        lit *= cloudShadow(vWorldPos);
        vec3 sun = uSunColor * lit;
        float bedDepth = depth * (0.6 + detail.r * 0.8) + 0.3;
        vec3 bed = mix(vec3(0.03, 0.034, 0.018), vec3(0.19, 0.18, 0.14), smoothstep(0.38, 0.72, detail.g * 0.6 + calmB.a * 0.4));
        vec3 through = exp(-bedDepth * vec3(0.7, 0.2, 0.19));
        vec3 deep = mix(vec3(0.0022, 0.0125, 0.024), vec3(0.003, 0.0165, 0.0235), calmA.a);
        vec3 body = bed * through + deep * (1.0 - through);
        body = mix(body, mix(vec3(0.13, 0.17, 0.19), vec3(0.72, 0.75, 0.79), frost), ice * mix(0.7, 1.0, frost));
        vec3 light = uSkyColor * 0.85 + sun * sunUp * 0.95;
        #ifdef WINTER
            body = mix(body, vec3(0.018, 0.17, 0.185), glow * 0.75) * (1.0 + rim * 0.4);
            vec3 snowSky = snowAmbient(uSkyColor);
            light = mix(light, mix(snowSky, vec3(dot(snowSky, vec3(0.3, 0.6, 0.1))), 0.45 - 0.35 * snow_ambient.a) * vec3(1.5, 1.4, 1.25) + sun * snow_tint * sunUp * 0.95, frost);
        #endif
        vec3 color = body * light;

        // How much is reflected, over all the slopes of the waves in the pixel - those that face the
        // viewer take up more of the view, so at a glancing angle rough water reflects less, and higher up.
        float facing = max(dot(N, V), 0.0);
        float fresnel = (0.02 + 0.98 * pow(1.0 - facing, 5.0 * exp(-2.69 * sigma)) / (1.0 + 22.7 * rough * sigma * 22.7)) * (1.0 - max(ice * 0.4, frost * 0.95));
        vec3 R = reflect(-V, normalize(N + vec3(V.x, 0.0, V.z) * sigma * 0.7));
        R = normalize(vec3(R.x, abs(R.y) + 0.004, R.z));
        vec3 reflection = cloudReflect(atmosphereSky(R), vWorldPos, R, uSunColor, uSkyColor);
        if (fresnel > 0.03) {
            vec4 land = waterLand(p, R, 0.012 + sigma * 0.55, uSunColor, uSkyColor);
            reflection = mix(reflection, land.rgb, land.a);
        }
        color = mix(color, reflection, fresnel);

        // The sun glittering off the waves that face just the right way.
        vec3 H = normalize(uSunDir + V);
        vec2 toward = vec2(H.x, H.z) / max(H.y, 0.001) - vec2(N.x, N.z) / N.y;
        float axis = max(rough * 0.5, 0.0007);
        float density = exp(-dot(toward, toward) / (2.0 * axis)) / (6.2832 * axis * H.y * H.y * H.y * H.y);
        float mirror = 0.02 + 0.98 * pow(1.0 - max(dot(V, H), 0.0), 5.0);
        float glint = min(mirror * density * 3.1416 / (4.0 * max(V.y, 0.06)), 40.0) * (1.0 - max(ice * 0.6, frost));
        if (glint > 0.002) {
            glint *= waterSparkle(p + wind * time * 1.3, footprint) / (1.0 + glint);
            color += sun * glint * smoothstep(-0.02, 0.04, uSunDir.y);
        }

        // the wash along the shore - a thin line of foam, coming and going with the swell
        vec4 foamNoise = texture2D(uNoise, p / 38.0 + time * vec2(0.0055, -0.004));
        float swell = 0.5 + 0.5 * sin(time * 0.7 + calmB.r * 40.0 + detail.b * 6.0);
        float wash = (1.0 - smoothstep(0.0, 0.5 + swell * 0.9 + footprint * 0.05, depth)) * smoothstep(0.42, 0.62, foamNoise.r * 0.6 + detail.a * 0.4);
        float foam = wash * (0.35 + 0.45 * uWind.z) / (1.0 + footprint * 0.7) * (1.0 - ice);
        color = mix(color, (uSkyColor + sun * sunUp) * 0.65, foam);

        // fading in over the shallowest water, so the shoreline has no hard edge
        float alpha = smoothstep(0.0, 0.7, depth);

        color = atmosphereApply(color, view_position, vWorldPos, 1.0);
        gl_FragColor = vec4(gammaCorrectOutput(color), alpha);
    }
`;

const waterVertexWGSL = /* wgsl */ `
    attribute vertex_position: vec3f;

    uniform matrix_model: mat4x4f;
    uniform matrix_viewProjection: mat4x4f;

    varying vWorldPos: vec3f;

    @vertex
    fn vertexMain(input: VertexInput) -> VertexOutput {
        var output: VertexOutput;
        let world = uniform.matrix_model * vec4f(input.vertex_position, 1.0);
        output.position = uniform.matrix_viewProjection * world;
        output.vWorldPos = world.xyz;
        return output;
    }
`;

const waterFragmentWGSL = /* wgsl */ `
    #include "gammaPS"

    ${atmosphereChunks.wgsl}
    ${cloudShadowChunks.wgsl}
    ${cloudReflectionChunks.wgsl}

    uniform view_position: vec3f;
    var uWaves: texture_2d<f32>;
    var uWavesSampler: sampler;
    var uNoise: texture_2d<f32>;
    var uNoiseSampler: sampler;

    // the maps of the landscape, from the finest level to the widest, and of the middle one also its surface
    var uRelief0: texture_2d<f32>;
    var uRelief0Sampler: sampler;
    var uRelief1: texture_2d<f32>;
    var uRelief1Sampler: sampler;
    var uRelief2: texture_2d<f32>;
    var uRelief2Sampler: sampler;
    var uSurface1: texture_2d<f32>;
    var uSurface1Sampler: sampler;

    // per level - the scale from the world to its maps, the offset, and how far it reaches
    uniform uLevels: array<vec4f, 3>;

    uniform uTime: f32;
    uniform uSunDir: vec3f;
    uniform uSunColor: vec3f;
    uniform uSkyColor: vec3f;

    // the direction of the wind, its strength, and the spread of the slopes in the texture of waves
    uniform uWind: vec4f;

    // how sheltered the water is, for the ice of the winter to grow on, how much ice drifts, and its shapes
    #ifdef WINTER
        var uShelter: texture_2d<f32>;
        var uShelterSampler: sampler;
        var uDrift: texture_2d<f32>;
        var uDriftSampler: sampler;
        var uFloes: texture_2d<f32>;
        var uFloesSampler: sampler;

        ${snowLightWGSL}
    #endif

    varying vWorldPos: vec3f;

    // the height of the ground under a point, and how far it is above the shadow of the mountains
    fn waterRelief(p: vec2f, dx: vec2f, dy: vec2f) -> vec2f {
        let reach = max(abs(p.x), abs(p.y));
        if (reach < uniform.uLevels[0].z) {
            let level = uniform.uLevels[0];
            return textureSampleGrad(uRelief0, uRelief0Sampler, p * level.x + level.y, dx * level.x, dy * level.x).xy;
        }
        if (reach < uniform.uLevels[1].z) {
            let level = uniform.uLevels[1];
            return textureSampleGrad(uRelief1, uRelief1Sampler, p * level.x + level.y, dx * level.x, dy * level.x).xy;
        }
        let level = uniform.uLevels[2];
        return textureSampleGrad(uRelief2, uRelief2Sampler, p * level.x + level.y, dx * level.x, dy * level.x).xy;
    }

    // One band of waves - the wave texture at its own size, turned a little off the wind, and drifting
    // downwind at about the speed waves that long travel. Returns the slope of the water in the world.
    fn waterBand(p: vec2f, wind: vec2f, size: f32, turn: f32, speed: f32) -> vec2f {
        let c = cos(turn);
        let s = sin(turn);
        let along = vec2f(wind.x * c - wind.y * s, wind.x * s + wind.y * c);
        let across = vec2f(-along.y, along.x);
        let q = vec2f(dot(p, along) - uniform.uTime * speed, dot(p, across));
        let n = textureSample(uWaves, uWavesSampler, q / size + turn).xy * 2.0 - 1.0;
        return along * n.x + across * n.y;
    }

    // noise of a random value at every whole point, with a hash from multiplies alone (after Dave Hoskins,
    // Hash without Sine)
    fn waterHash(p: vec2f) -> f32 {
        var q = fract(p.xyx * 0.1031);
        q = q + dot(q, q.yzx + 33.33);
        return fract((q.x + q.y) * q.z);
    }

    fn waterGrain(p: vec2f) -> f32 {
        let i = floor(p);
        var f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(waterHash(i), waterHash(i + vec2f(1.0, 0.0)), f.x), mix(waterHash(i + vec2f(0.0, 1.0)), waterHash(i + 1.0), f.x), f.y);
    }

    // The grain of the glitter. Waves too small to see still flash one by one, whatever the distance, so
    // it is a noise at the scale that keeps it a few pixels wide, blended from one scale to the next.
    // Averages about one.
    fn waterSparkle(p: vec2f, footprint: f32) -> f32 {
        let octave = log2(max(footprint, 0.06));
        let size = exp2(floor(octave)) * 1.15;
        return mix(0.6, 1.8, smoothstep(0.35, 0.85, mix(waterGrain(p / size), waterGrain(p / (size * 2.0)), fract(octave))));
    }

    // The land across the water, reflected in it - a march along the reflected ray over the map of the
    // landscape, in steps that grow with the distance. The rougher the water, the softer the edge of the
    // reflection. Returns the color of the land, and how much of the reflection it covers.
    fn waterLand(p: vec2f, R: vec3f, soft: f32, sun: vec3f, sky: vec3f) -> vec4f {
        let level = uniform.uLevels[1];
        let flat_ = max(length(R.xz), 0.001);
        let dir = R.xz / flat_;
        let rise = R.y / flat_;
        var t = 45.0;
        var cover = 0.0;
        var hit = p;
        for (var k: i32 = 0; k < 24; k = k + 1) {
            let q = p + dir * t;
            if (max(abs(q.x), abs(q.y)) > level.z || t * rise > 1200.0) {
                break;
            }
            let h = textureSampleLevel(uRelief1, uRelief1Sampler, q * level.x + level.y, clamp(log2(t * 0.004), 0.0, 4.0)).x;
            let c = smoothstep(-soft, soft, (h - 4.0) / t - rise);
            if (c > cover) {
                cover = c;
                hit = q;
            }
            if (cover > 0.98) {
                break;
            }
            t = t * 1.26;
        }
        if (cover <= 0.0) {
            return vec4f(0.0);
        }
        let uv = hit * level.x + level.y;
        let surface = textureSampleLevel(uSurface1, uSurface1Sampler, uv, 1.0);
        let lit = smoothstep(-20.0, 20.0, textureSampleLevel(uRelief1, uRelief1Sampler, uv, 1.0).y);
        let lean = surface.xy * 2.0 - 1.0;
        let N = vec3f(lean.x, sqrt(max(1.0 - dot(lean, lean), 0.01)), lean.y);
        var ground = mix(vec3f(0.06, 0.08, 0.026), vec3f(0.13, 0.126, 0.115), vec3f(smoothstep(0.2, 0.4, 1.0 - N.y)));
        #ifdef WINTER
            ground = mix(vec3f(0.52, 0.56, 0.62), vec3f(0.2), vec3f(smoothstep(0.25, 0.42, 1.0 - N.y)));
        #endif
        return vec4f(ground * (sun * max(dot(N, uniform.uSunDir), 0.0) * lit + sky * surface.w), cover);
    }

    #ifdef WINTER
    // The floes of one size - the map of their shapes, turned, with this many meters from one floe to the next. There
    // are as many of them as there is ice. Returns how much of the water they cover, how much of what shows through
    // it is the ice under it around them, how bright they are, and how much their edges face the sun.
    fn waterFloe(p: vec2f, dx: vec2f, dy: vec2f, sun: vec2f, size: f32, turn: f32, amount: f32, ragged: f32, footprint: f32) -> vec4f {
        let c = cos(turn);
        let s = sin(turn);
        let scale = 1.0 / (size * ${FLOES}.0);
        let uv = vec2f(p.x * c - p.y * s, p.x * s + p.y * c) * scale + turn;
        let du = vec2f(dx.x * c - dx.y * s, dx.x * s + dx.y * c) * scale;
        let dv = vec2f(dy.x * c - dy.y * s, dy.x * s + dy.y * c) * scale;
        let floe = textureSampleGrad(uFloes, uFloesSampler, uv, du, dv);
        let there = smoothstep(-0.02, 0.02, amount - floe.g);

        // the less ice there is, the further apart the floes are, and the more of them has broken off
        let gap = size * (mix(0.2, 0.045, amount) + ragged * 0.16);
        let inside = floe.r * size * ${FLOE_DEPTH} - gap;
        let soft = max(footprint * 0.5, 0.12);
        var cover = smoothstep(-soft, soft, inside) * there;
        let around = smoothstep(-min(gap, 1.2 + size * 0.05), 0.0, inside) * there;

        // the edge that faces the sun is where the next step towards the sun leads off the floe
        let toSun = vec2f(sun.x * c - sun.y * s, sun.x * s + sun.y * c) * scale * max(1.1, footprint);
        let edge = (floe.r - textureSampleGrad(uFloes, uFloesSampler, uv + toSun, du, dv).r) * size * ${FLOE_DEPTH} / max(1.1, footprint);
        let rim = clamp(edge, -1.0, 1.0) * (1.0 - smoothstep(0.7, 1.9 + footprint, inside));

        // where they are too small to see, only how much of the water they cover shows
        let far = smoothstep(size * 0.22, size * 0.7, footprint);
        cover = mix(cover, amount * mix(0.38, 0.8, amount), far);
        return vec4f(cover, around * (1.0 - far), mix(floe.b, 0.5, far), rim * (1.0 - far));
    }
    #endif

    @fragment
    fn fragmentMain(input: FragmentInput) -> FragmentOutput {
        var output: FragmentOutput;
        let p = input.vWorldPos.xz;
        let toCamera = uniform.view_position - input.vWorldPos;
        let dist = length(toCamera);
        let V = toCamera / dist;
        let time = uniform.uTime;
        let wind = uniform.uWind.xy;
        let dx = dpdx(p);
        let dy = dpdy(p);
        let footprint = length(abs(dx) + abs(dy));

        // Where the wind reaches the water and where it does not - broad calms and fresher patches, and
        // the slicks, streaks of smooth water drawn out downwind.
        let downwind = vec2f(dot(p, wind), dot(p, vec2f(-wind.y, wind.x)));
        let calmA = textureSample(uNoise, uNoiseSampler, p / 10600.0 + time * 0.0001);
        let calmB = textureSample(uNoise, uNoiseSampler, downwind / vec2f(7800.0, 2300.0) - vec2f(time * 0.0003, 0.0));
        let streaks = textureSample(uNoise, uNoiseSampler, downwind / vec2f(3000.0, 520.0) - vec2f(time * 0.001, 0.0));
        let detail = textureSample(uNoise, uNoiseSampler, vec2f(p.x * 0.8 - p.y * 0.6, p.x * 0.6 + p.y * 0.8) / 346.0) * 0.6 +
                     textureSample(uNoise, uNoiseSampler, vec2f(p.x * 0.35 + p.y * 0.94, p.y * 0.35 - p.x * 0.94) / 502.0) * 0.6 - 0.1;
        let gust = smoothstep(0.25, 0.75, calmA.r * 0.45 + calmB.g * 0.55);
        let slick = smoothstep(0.45, 0.8, streaks.b * 0.6 + detail.a * 0.4);
        let fresh = uniform.uWind.z * mix(0.6, 1.1, gust) * (1.0 - slick * 0.35);

        // the ground under the water, and the shadow of the mountains on it
        let relief = waterRelief(p, dx, dy);
        let depth = max(-relief.x, 0.0);
        let lit = smoothstep(-10.0, 8.0, relief.y - relief.x);

        // In winter ice grows on the water that lies still, in the inner bays and all over the lakes. It is thin
        // and dark at its edges, and white where snow has settled on it.
        var ice = 0.0;
        var frost = 0.0;
        #ifdef WINTER
        let inside = step(max(abs(p.x), abs(p.y)), uniform.uLevels[0].z);
        let shelterMap = textureSampleLevel(uShelter, uShelterSampler, p * uniform.uLevels[0].x + uniform.uLevels[0].y, 0.0);
        let shelter = shelterMap.r * inside;
        let floes = textureSampleLevel(uNoise, uNoiseSampler, p / 1220.0, log2(max(footprint * 0.21, 1.0))) * 0.62 +
                    textureSampleLevel(uNoise, uNoiseSampler, p.yx / 234.0, log2(max(footprint * 1.1, 1.0))) * 0.38;
        let grown = shelter * 1.25 - 0.32 - floes.r;
        ice = smoothstep(0.0, 0.015 + footprint * 0.003, grown);
        frost = ice * smoothstep(0.02, 0.16, grown + (floes.g - 0.5) * 0.7) * mix(0.25, 1.0, smoothstep(0.36, 0.56, floes.b * 0.45 + streaks.g * 0.35 + detail.r * 0.2 + grown * 0.08));

        // Further out it drifts. The wind and the currents draw it out into bands, and break it up.
        var glow = 0.0;
        var rim = 0.0;
        var slush = 0.0;
        let outer = p * uniform.uLevels[1].x + uniform.uLevels[1].y;
        let drifting = mix(textureSampleLevel(uDrift, uDriftSampler, outer, 0.0).r, shelterMap.g, inside) * step(max(abs(p.x), abs(p.y)), uniform.uLevels[1].z);
        if (drifting > 0.004) {
            let bands = calmB.b * 0.3 + streaks.r * 0.3 + floes.a * 0.4 - 0.5;
            let amount = clamp(drifting * 1.1 + bands * 1.7 * smoothstep(0.0, 0.25, drifting), 0.0, 1.0);
            let ragged = floes.g * 0.4 + detail.r * 0.6 - 0.5;
            let toSun = normalize(uniform.uSunDir.xz + 0.0001);
            let large = waterFloe(p, dx, dy, toSun, 74.0, 0.4, smoothstep(0.3, 1.0, amount) * 0.62, ragged, footprint);
            let middling = waterFloe(p, dx, dy, toSun, 23.0, 1.7, smoothstep(0.12, 0.9, amount) * 0.62, ragged, footprint);
            let small = waterFloe(p, dx, dy, toSun, 6.5, 2.9, smoothstep(0.04, 0.75, amount) * 0.6, ragged, footprint);
            let drift = 1.0 - (1.0 - large.x) * (1.0 - middling.x) * (1.0 - small.x);
            glow = max(max(large.y, middling.y), small.y * 0.7) * (1.0 - drift);
            rim = mix(mix(small.w * 0.5, middling.w, middling.x), large.w, large.x) * drift;
            slush = mix(mix(small.z * 0.5 + 0.35, middling.z * 0.45, middling.x), large.z * 0.22, large.x);
            frost = max(frost, drift * (1.0 - slush * 0.32) * mix(1.0, mix(0.55, 1.04, smoothstep(0.3, 0.56, detail.g * 0.55 + floes.b * 0.45)), 1.0 - smoothstep(4.0, 14.0, footprint)));
            ice = max(ice, drift);
        }
        #endif

        // The variance of the slopes of the waves, all of them together and in each of the bands. A band
        // fades out as its waves shrink below the size of a pixel, and what is lost adds to the roughness.
        // Ice lies on them, and calms the water between it.
        var variance = (0.0016 + 0.017 * fresh) * (1.0 - ice * 0.85);
        #ifdef WINTER
            variance = variance * (1.0 - drifting * 0.6);
        #endif
        let fade = vec3f(1.0) - smoothstep(vec3f(9.0, 31.0, 97.0) / 110.0, vec3f(9.0, 31.0, 97.0) / 26.0, vec3f(footprint));
        let share = vec3f(0.42, 0.33, 0.15) * variance;
        let strength = sqrt(share) / uniform.uWind.w;
        let waves = waterBand(p, wind, 9.0, 0.7, 1.7) * strength.x * fade.x +
                    waterBand(p, wind, 31.0, -0.35, 3.1) * strength.y * fade.y +
                    waterBand(p, wind, 97.0, 0.2, 5.4) * strength.z * fade.z;
        let N = normalize(vec3f(-waves.x, 1.0, -waves.y));
        let rough = variance - dot(share, fade * fade);
        let sigma = sqrt(rough);

        // The color of the water, lit from above - the sea bed, dimmed by the water over it, red first,
        // and past that the faint blue the depths scatter back.
        let sunUp = max(uniform.uSunDir.y, 0.0);
        let sun = uniform.uSunColor * lit * cloudShadow(input.vWorldPos);
        let bedDepth = depth * (0.6 + detail.r * 0.8) + 0.3;
        let bed = mix(vec3f(0.03, 0.034, 0.018), vec3f(0.19, 0.18, 0.14), vec3f(smoothstep(0.38, 0.72, detail.g * 0.6 + calmB.a * 0.4)));
        let through = exp(-bedDepth * vec3f(0.7, 0.2, 0.19));
        let deep = mix(vec3f(0.0022, 0.0125, 0.024), vec3f(0.003, 0.0165, 0.0235), vec3f(calmA.a));
        var body = bed * through + deep * (1.0 - through);
        body = mix(body, mix(vec3f(0.13, 0.17, 0.19), vec3f(0.72, 0.75, 0.79), vec3f(frost)), vec3f(ice * mix(0.7, 1.0, frost)));
        var light = uniform.uSkyColor * 0.85 + sun * sunUp * 0.95;
        #ifdef WINTER
            body = mix(body, vec3f(0.018, 0.17, 0.185), vec3f(glow * 0.75)) * (1.0 + rim * 0.4);
            let snowSky = snowAmbient(uniform.uSkyColor);
            light = mix(light, mix(snowSky, vec3f(dot(snowSky, vec3f(0.3, 0.6, 0.1))), 0.45 - 0.35 * uniform.snow_ambient.a) * vec3f(1.5, 1.4, 1.25) + sun * uniform.snow_tint * sunUp * 0.95, vec3f(frost));
        #endif
        var color = body * light;

        // How much is reflected, over all the slopes of the waves in the pixel - those that face the
        // viewer take up more of the view, so at a glancing angle rough water reflects less, and higher up.
        let facing = max(dot(N, V), 0.0);
        let fresnel = (0.02 + 0.98 * pow(1.0 - facing, 5.0 * exp(-2.69 * sigma)) / (1.0 + 22.7 * rough * sigma * 22.7)) * (1.0 - max(ice * 0.4, frost * 0.95));
        let R0 = reflect(-V, normalize(N + vec3f(V.x, 0.0, V.z) * sigma * 0.7));
        let R = normalize(vec3f(R0.x, abs(R0.y) + 0.004, R0.z));
        var reflection = cloudReflect(atmosphereSky(R), input.vWorldPos, R, uniform.uSunColor, uniform.uSkyColor);
        if (fresnel > 0.03) {
            let land = waterLand(p, R, 0.012 + sigma * 0.55, uniform.uSunColor, uniform.uSkyColor);
            reflection = mix(reflection, land.rgb, vec3f(land.a));
        }
        color = mix(color, reflection, vec3f(fresnel));

        // The sun glittering off the waves that face just the right way.
        let H = normalize(uniform.uSunDir + V);
        let toward = vec2f(H.x, H.z) / max(H.y, 0.001) - vec2f(N.x, N.z) / N.y;
        let axis = max(rough * 0.5, 0.0007);
        let density = exp(-dot(toward, toward) / (2.0 * axis)) / (6.2832 * axis * H.y * H.y * H.y * H.y);
        let mirror = 0.02 + 0.98 * pow(1.0 - max(dot(V, H), 0.0), 5.0);
        var glint = min(mirror * density * 3.1416 / (4.0 * max(V.y, 0.06)), 40.0) * (1.0 - max(ice * 0.6, frost));
        if (glint > 0.002) {
            glint = glint * waterSparkle(p + wind * time * 1.3, footprint) / (1.0 + glint);
            color = color + sun * glint * smoothstep(-0.02, 0.04, uniform.uSunDir.y);
        }

        // the wash along the shore - a thin line of foam, coming and going with the swell
        let foamNoise = textureSample(uNoise, uNoiseSampler, p / 38.0 + time * vec2f(0.0055, -0.004));
        let swell = 0.5 + 0.5 * sin(time * 0.7 + calmB.r * 40.0 + detail.b * 6.0);
        let wash = (1.0 - smoothstep(0.0, 0.5 + swell * 0.9 + footprint * 0.05, depth)) * smoothstep(0.42, 0.62, foamNoise.r * 0.6 + detail.a * 0.4);
        let foam = wash * (0.35 + 0.45 * uniform.uWind.z) / (1.0 + footprint * 0.7) * (1.0 - ice);
        color = mix(color, (uniform.uSkyColor + sun * sunUp) * 0.65, vec3f(foam));

        // fading in over the shallowest water, so the shoreline has no hard edge
        let alpha = smoothstep(0.0, 0.7, depth);

        color = atmosphereApply(color, uniform.view_position, input.vWorldPos, 1.0);
        output.color = vec4f(gammaCorrectOutput(color), alpha);
        return output;
    }
`;

// the lighting of the water, and the wind on it, as uniform values
const _sunDir = new Float32Array(3);
const _wind = new Float32Array(4);
const _sunColor = new Float32Array(3);
const _skyColor = new Float32Array(3);

export class Water {
    /**
     * Creates the sheet of water at sea level, reaching out to the horizon.
     *
     * @param {AppBase} app - The application.
     * @param {object} options - The options.
     * @param {number} options.seed - The seed of the waves.
     * @param {number} options.extent - How far it reaches from the center.
     * @param {Layer} options.layer - The layer it is drawn in.
     * @param {Texture} options.noise - The noise of the terrain.
     * @param {{ relief: Texture, surface: Texture, transform: number[], extent: number }[]} options.levels - The
     * maps of the landscape, from the finest level to the widest.
     * @param {Texture|null} options.shelter - How sheltered the water of the finest level is, for the ice of the
     * winter, or nothing in summer.
     * @param {Texture|null} options.drift - How much ice drifts on the water of the middle level, in winter.
     */
    constructor(app, { seed, extent, layer, noise, levels, shelter, drift }) {
        const device = app.graphicsDevice;
        const { texture, spread } = createWaveTexture(device, seed);
        this.waves = texture;
        this._spread = spread;

        const material = new ShaderMaterial({
            uniqueName: 'SplashOneWater',
            vertexGLSL: waterVertexGLSL,
            fragmentGLSL: waterFragmentGLSL,
            vertexWGSL: waterVertexWGSL,
            fragmentWGSL: waterFragmentWGSL,
            attributes: {
                vertex_position: SEMANTIC_POSITION
            }
        });
        material.blendType = BLEND_NORMAL;
        material.depthWrite = true;
        material.setParameter('uWaves', texture);
        material.setParameter('uNoise', noise);
        material.setParameter('uTime', 0);
        if (shelter) {
            material.setDefine('WINTER', true);
            material.setParameter('uShelter', shelter);
            material.setParameter('uDrift', drift);
            this.floes = createFloeTexture(device);
            material.setParameter('uFloes', this.floes);
        }
        const transforms = new Float32Array(12);
        levels.forEach((level, i) => {
            material.setParameter(`uRelief${i}`, level.relief);
            transforms.set([...level.transform, level.extent * 0.985], i * 4);
        });
        material.setParameter('uSurface1', levels[1].surface);
        material.setParameter('uLevels[0]', transforms);
        material.update();
        this.material = material;
        this.setWind(3, 0);

        // divided up rather than two triangles, as triangles kilometers across interpolate their depth poorly
        const geometry = new PlaneGeometry({
            halfExtents: new Vec2(extent, extent),
            widthSegments: 64,
            lengthSegments: 64
        });
        this.entity = new Entity('Water');
        this.entity.addComponent('render', {
            meshInstances: [new MeshInstance(Mesh.fromGeometry(device, geometry), material)],
            castShadows: false,
            receiveShadows: false,
            layers: [layer.id]
        });
        app.root.addChild(this.entity);
    }

    destroy() {
        this.entity.destroy();
        this.waves.destroy();
        this.floes?.destroy();
        this.material.destroy();
    }

    /**
     * Drifts the waves.
     *
     * @param {number} time - The current time.
     */
    update(time) {
        this.material.setParameter('uTime', time);
    }

    /**
     * Sets the wind the waves are raised by.
     *
     * @param {number} x - The x of the wind's velocity, in meters per second.
     * @param {number} z - The z of the wind's velocity.
     */
    setWind(x, z) {
        const speed = Math.hypot(x, z);
        _wind[0] = speed > 0 ? x / speed : 1;
        _wind[1] = speed > 0 ? z / speed : 0;
        _wind[2] = math.clamp(speed / 7, 0.15, 1);
        _wind[3] = this._spread;
        this.material.setParameter('uWind', _wind);
    }

    /**
     * Sets the light the water picks up.
     *
     * @param {Vec3} sunDir - The direction towards the sun.
     * @param {Color} sunColor - The color of the sunlight, scaled by its intensity.
     * @param {Color} skyColor - The light coming from the sky.
     */
    setLighting(sunDir, sunColor, skyColor) {
        _sunDir[0] = sunDir.x;
        _sunDir[1] = sunDir.y;
        _sunDir[2] = sunDir.z;
        _sunColor[0] = sunColor.r;
        _sunColor[1] = sunColor.g;
        _sunColor[2] = sunColor.b;
        _skyColor[0] = skyColor.r;
        _skyColor[1] = skyColor.g;
        _skyColor[2] = skyColor.b;
        this.material.setParameter('uSunDir', _sunDir);
        this.material.setParameter('uSunColor', _sunColor);
        this.material.setParameter('uSkyColor', _skyColor);
    }
}
