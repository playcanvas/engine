// What the sand looks like, as shader chunks for a StandardMaterial.
//
// Its normal is added up from slopes: those of the dunes, of the bumps, of two layers of wind ripples and of
// the tracks. The ripples are missing on the lee of the dunes, where sand keeps sliding, and wherever a wheel
// has churned it up. Sand is a rough surface which looks almost as bright from the side as from above, and a
// few of its grains catch the sun. How much of the sun gets to it takes in the shadows of the dunes and of
// the dust in the air, on top of the shadow map of whatever drives on it.

import { desertLightChunks } from './desert-light.mjs';
import { RIPPLE_TILE } from './sand-ripples.mjs';
import { TRACK_FAR, TRACK_NEAR, TRACK_SIZE, sandTrackChunks } from './sand-tracks.mjs';

const nearStep = (1.5 * TRACK_NEAR) / TRACK_SIZE;
const farStep = (1.2 * TRACK_FAR) / TRACK_SIZE;

// --------------------------------------------------------------------------------------------
// the ground, vertex by vertex

const vertexGLSL = /* glsl */ `
    ${sandTrackChunks.glsl}
    uniform vec4 sandEye;
    uniform sampler2D duneSurfaceMap;

    vec4 getPosition() {
        // a square of the ground, whose corners slide onto those of the next coarser level as it nears it
        vec2 grid = vertex_position.xz;
        vec2 p = sandNode.xy + grid * sandNode.z;
        float range = sandNode.z * sandNode.w;
        float morph = clamp((distance(p, sandEye.xz) / range - 0.9) / 0.08, 0.0, 1.0);
        p -= fract(grid * 32.0) / 32.0 * sandNode.z * morph;

        float away = distance(p, sandEye.xz);
        float height = duneShape(p);
        float fine = 1.0 - smoothstep(70.0, 170.0, away);
        if (fine > 0.0) {
            height += textureLod(duneDetailMap, p / 256.0, 0.0).b * fine;
        }
        float close = 1.0 - smoothstep(14.0, 32.0, away);
        if (close > 0.0) {
            height += sandTrackHeight(p) * close;
        }
        dPositionW = vec3(p.x, height, p.y);
        return matrix_viewProjection * vec4(dPositionW, 1.0);
    }

    vec3 getWorldPosition() {
        return dPositionW;
    }
`;

const vertexWGSL = /* wgsl */ `
    ${sandTrackChunks.wgsl}
    uniform sandEye: vec4f;
    var duneSurfaceMap: texture_2d<f32>;
    var duneSurfaceMapSampler: sampler;

    fn getPosition() -> vec4f {
        // a square of the ground, whose corners slide onto those of the next coarser level as it nears it
        let grid = vertex_position.xz;
        var p = sandNode.xy + grid * sandNode.z;
        let range = sandNode.z * sandNode.w;
        let morph = clamp((distance(p, uniform.sandEye.xz) / range - 0.9) / 0.08, 0.0, 1.0);
        p -= fract(grid * 32.0) / 32.0 * sandNode.z * morph;

        let away = distance(p, uniform.sandEye.xz);
        var height = duneShape(p);
        let fine = 1.0 - smoothstep(70.0, 170.0, away);
        if (fine > 0.0) {
            height += textureSampleLevel(duneDetailMap, duneDetailMapSampler, p / 256.0, 0.0).b * fine;
        }
        let close = 1.0 - smoothstep(14.0, 32.0, away);
        if (close > 0.0) {
            height += sandTrackHeight(p) * close;
        }
        dPositionW = vec3f(p.x, height, p.y);
        return uniform.matrix_viewProjection * vec4f(dPositionW, 1.0);
    }

    fn getWorldPosition() -> vec3f {
        return dPositionW;
    }
`;

const instanceGLSL = /* glsl */ `
    // the corner of the square, its size, and how far it is drawn, in sizes
    attribute vec4 sandNode;

    mat4 getModelMatrix() {
        return mat4(1.0);
    }
`;

const instanceWGSL = /* wgsl */ `
    // the corner of the square, its size, and how far it is drawn, in sizes
    attribute sandNode: vec4f;

    fn getModelMatrix() -> mat4x4f {
        return mat4x4f(1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 1.0);
    }
`;

const normalGLSL = /* glsl */ `
    vec3 getNormal() {
        dNormalMatrix = mat3(1.0);
        vec2 slope = textureLod(duneSurfaceMap, dPositionW.xz / 3072.0, 0.0).rg;
        return normalize(vec3(-slope.x, 1.0, -slope.y));
    }
`;

const normalWGSL = /* wgsl */ `
    fn getNormal() -> vec3f {
        dNormalMatrix = mat3x3f(1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0);
        let slope = textureSampleLevel(duneSurfaceMap, duneSurfaceMapSampler, dPositionW.xz / 3072.0, 0.0).rg;
        return normalize(vec3f(-slope.x, 1.0, -slope.y));
    }
`;

// --------------------------------------------------------------------------------------------
// the ground, pixel by pixel

const declarationGLSL = /* glsl */ `
    ${desertLightChunks.glsl}
    ${sandTrackChunks.glsl}

    // the normal, how open it is to the sky, and how much its grains sparkle
    vec3 sandNormal = vec3(0.0, 1.0, 0.0);
    float sandOpen = 1.0;
    float sandSparkle = 0.0;

    // where its light is looked up
    vec3 sandPlace = vec3(0.0);
`;

const declarationWGSL = /* wgsl */ `
    ${desertLightChunks.wgsl}
    ${sandTrackChunks.wgsl}

    // the normal, how open it is to the sky, and how much its grains sparkle
    var<private> sandNormal: vec3f = vec3f(0.0, 1.0, 0.0);
    var<private> sandOpen: f32 = 1.0;
    var<private> sandSparkle: f32 = 0.0;

    // where its light is looked up
    var<private> sandPlace: vec3f = vec3f(0.0);
`;

const surfaceGLSL = /* glsl */ `
    uniform sampler2D duneSurfaceMap;
    uniform sampler2D sandRippleMap;
    uniform vec3 sandColor;
    uniform vec3 sandDeepColor;

    // the box above the ground which keeps the light of the sky off it - its place in the world, the other
    // way round, and half of its size
    uniform mat4 sandShelter;
    uniform vec3 sandShelterSize;

    float sandHash31(vec3 p) {
        p = fract(p * 0.1031);
        p += dot(p, p.zyx + 31.32);
        return fract((p.x + p.y) * p.z);
    }

    float sandTrackAt(vec2 p, vec2 reach) {
        float rise = 0.0;
        if (reach.x < 1.0) {
            rise = sandTrackRise(texture2D(sandTrackFar, p / ${TRACK_FAR.toFixed(2)})) * reach.y;
        }
        if (reach.x > 0.0) {
            rise = mix(rise, sandTrackRise(texture2D(sandTrackNear, p / ${TRACK_NEAR.toFixed(2)})), reach.x);
        }
        return rise;
    }

    void getAlbedo() {
        vec2 p = vPositionW.xz;
        float away = distance(view_position, vPositionW);

        // The dunes, and the bumps on them. The corners of the ground are far apart in the distance, and cut the
        // crests off. What is seen past a crest there is given the looks of the near side, as nobody could see
        // the other side, and the shadows are looked up for the ground as it really is.
        vec4 dune = textureLod(duneSurfaceMap, p / 3072.0, 0.0);
        vec3 back = view_position - vPositionW;
        sandPlace = vPositionW;
        if (away > 60.0 && dot(vec3(-dune.x, 1.0, -dune.y), back) < 0.0) {
            sandPlace.xz += normalize(back.xz) * away * 0.02;
        }
        float rough = smoothstep(50.0, 110.0, away);
        if (rough > 0.0) {
            sandPlace.y = mix(sandPlace.y, max(sandPlace.y, duneShapeFast(sandPlace.xz)), rough);
        }
        dune = textureGrad(duneSurfaceMap, sandPlace.xz / 3072.0, dFdx(p) / 3072.0, dFdy(p) / 3072.0);
        vec4 bumps = texture2D(duneDetailMap, p / 256.0);
        vec4 broad = texture2D(duneDetailMap, p.yx / 611.0);
        float steep = length(dune.xy);
        float lee = smoothstep(0.4, 0.54, steep);
        vec2 slope = dune.xy + bumps.xy * (1.0 - lee * 0.7);

        // how churned up it is
        vec2 reach = sandTrackReach(p);
        float churned = 0.0;
        if (reach.y > 0.0) {
            churned = mix(texture2D(sandTrackFar, p / ${TRACK_FAR.toFixed(2)}).b * reach.y,
                          texture2D(sandTrackNear, p / ${TRACK_NEAR.toFixed(2)}).b, reach.x);
        }

        // two layers of ripples, bent around slowly so they never line up
        vec2 bent = p + vec2(broad.b * 26.0, broad.b * -9.0);
        vec4 small = texture2D(sandRippleMap, bent / ${RIPPLE_TILE.toFixed(2)});
        const vec2 turn = vec2(0.9553, 0.2955);
        vec2 q = vec2(bent.x * turn.x - bent.y * turn.y, bent.x * turn.y + bent.y * turn.x);
        vec4 large = texture2D(sandRippleMap, q / ${(RIPPLE_TILE * 2.1).toFixed(3)} + 0.37);
        large.xy = vec2(large.x * turn.x + large.y * turn.y, large.y * turn.x - large.x * turn.y);
        float mixed = smoothstep(-0.035, 0.05, broad.b + bumps.b * 0.4);
        float calm = 0.4 + 0.6 * smoothstep(-0.05, 0.03, broad.x + bumps.x * 0.3);
        float strength = (1.0 - lee) * (1.0 - churned) * calm * (0.62 + 0.38 * smoothstep(-1.0, 1.5, dune.w));
        slope += mix(small.xy, large.xy, mixed) * strength * 0.7;
        float ridge = mix(small.z, large.z, mixed) * strength;

        // the tracks
        if (churned > 0.003) {
            float s = mix(${farStep.toFixed(4)}, ${nearStep.toFixed(4)}, step(0.5, reach.x));
            float dx = sandTrackAt(p + vec2(s, 0.0), reach) - sandTrackAt(p - vec2(s, 0.0), reach);
            float dz = sandTrackAt(p + vec2(0.0, s), reach) - sandTrackAt(p - vec2(0.0, s), reach);
            slope += clamp(vec2(dx, dz) / (2.0 * s), -1.2, 1.2);

            // and the clods in them
            slope += (texture2D(sandRippleMap, p / 2.9).ww - 0.5) * vec2(0.5, -0.4) * churned;
        }
        sandNormal = normalize(vec3(-slope.x, 1.0, -slope.y));

        // under and around whatever stands on it, there is less of the sky
        vec3 local = (sandShelter * vec4(vPositionW, 1.0)).xyz;
        vec2 beside = max(abs(local.xz) - sandShelterSize.xz, 0.0);
        float gap = max(-local.y, 0.0);
        float shelter = exp(-dot(beside, beside) / (0.12 + gap * 0.5)) * exp(-gap * gap * 0.55) * step(local.y, sandShelterSize.y);
        float rut = churned > 0.003 ? max(-sandTrackAt(p, reach), 0.0) : 0.0;
        sandOpen = dune.z * (1.0 - 0.82 * shelter) * (1.0 - min(rut * 3.0, 0.5));

        // Its color. The finest sand is the brightest, which the wind drops on the crests, and it is darker
        // where it is freshly dug up. Up close the grains show.
        float shade = 0.94 + broad.b * 0.7 + clamp(dune.w * 0.012, -0.05, 0.08) + lee * 0.05;
        shade *= mix(1.0, 0.86 + ridge * 0.22, strength);
        vec3 color = mix(sandColor, sandDeepColor, churned * 0.65);
        float grain = small.w - 0.5;
        float close = 1.0 - smoothstep(5.0, 26.0, away);
        dAlbedo = color * shade * (1.0 + grain * 0.42 * close);

        // a grain here and there mirrors the sun
        float near = 1.0 - smoothstep(6.0, 22.0, away);
        if (near > 0.0) {
            vec3 cell = floor(vec3(p * 210.0, 3.0));
            float pick = sandHash31(cell);
            if (pick > 0.985) {
                vec3 tilt = vec3(sandHash31(cell + 17.0), sandHash31(cell + 31.0), sandHash31(cell + 47.0)) - 0.5;
                vec3 facet = normalize(sandNormal + tilt * 1.7);
                vec3 half_ = normalize(normalize(view_position - vPositionW) + desertSunDirection);
                sandSparkle = pow(max(dot(facet, half_), 0.0), 260.0) * near * 2.4;
            }
        }
    }
`;

const surfaceWGSL = /* wgsl */ `
    var duneSurfaceMap: texture_2d<f32>;
    var duneSurfaceMapSampler: sampler;
    var sandRippleMap: texture_2d<f32>;
    var sandRippleMapSampler: sampler;
    uniform sandColor: vec3f;
    uniform sandDeepColor: vec3f;

    // the box above the ground which keeps the light of the sky off it - its place in the world, the other
    // way round, and half of its size
    uniform sandShelter: mat4x4f;
    uniform sandShelterSize: vec3f;

    fn sandHash31(pIn: vec3f) -> f32 {
        var p = fract(pIn * 0.1031);
        p += dot(p, p.zyx + 31.32);
        return fract((p.x + p.y) * p.z);
    }

    fn sandTrackAt(p: vec2f, reach: vec2f, dx: vec2f, dy: vec2f) -> f32 {
        var rise = 0.0;
        if (reach.x < 1.0) {
            const scale = ${(1 / TRACK_FAR).toFixed(8)};
            rise = sandTrackRise(textureSampleGrad(sandTrackFar, sandTrackFarSampler, p * scale, dx * scale, dy * scale)) * reach.y;
        }
        if (reach.x > 0.0) {
            const scale = ${(1 / TRACK_NEAR).toFixed(8)};
            rise = mix(rise, sandTrackRise(textureSampleGrad(sandTrackNear, sandTrackNearSampler, p * scale, dx * scale, dy * scale)), reach.x);
        }
        return rise;
    }

    fn getAlbedo() {
        let p = vPositionW.xz;
        let px = dpdx(p);
        let py = dpdy(p);
        let away = distance(uniform.view_position, vPositionW);

        // The dunes, and the bumps on them. The corners of the ground are far apart in the distance, and cut the
        // crests off. What is seen past a crest there is given the looks of the near side, as nobody could see
        // the other side, and the shadows are looked up for the ground as it really is.
        let exact = textureSampleLevel(duneSurfaceMap, duneSurfaceMapSampler, p / 3072.0, 0.0);
        let back = uniform.view_position - vPositionW;
        sandPlace = vPositionW;
        if (away > 60.0 && dot(vec3f(-exact.x, 1.0, -exact.y), back) < 0.0) {
            let shift = normalize(back.xz) * away * 0.02;
            sandPlace += vec3f(shift.x, 0.0, shift.y);
        }
        let rough = smoothstep(50.0, 110.0, away);
        if (rough > 0.0) {
            sandPlace.y = mix(sandPlace.y, max(sandPlace.y, duneShapeFast(sandPlace.xz)), rough);
        }
        let dune = textureSampleGrad(duneSurfaceMap, duneSurfaceMapSampler, sandPlace.xz / 3072.0, px / 3072.0, py / 3072.0);
        let bumps = textureSample(duneDetailMap, duneDetailMapSampler, p / 256.0);
        let broad = textureSample(duneDetailMap, duneDetailMapSampler, p.yx / 611.0);
        let steep = length(dune.xy);
        let lee = smoothstep(0.4, 0.54, steep);
        var slope = dune.xy + bumps.xy * (1.0 - lee * 0.7);

        // how churned up it is
        let reach = sandTrackReach(p);
        let churnedFar = textureSample(sandTrackFar, sandTrackFarSampler, p / ${TRACK_FAR.toFixed(2)}).b;
        let churnedNear = textureSample(sandTrackNear, sandTrackNearSampler, p / ${TRACK_NEAR.toFixed(2)}).b;
        let churned = mix(churnedFar * reach.y, churnedNear, reach.x);

        // two layers of ripples, bent around slowly so they never line up
        let bent = p + vec2f(broad.b * 26.0, broad.b * -9.0);
        let small = textureSample(sandRippleMap, sandRippleMapSampler, bent / ${RIPPLE_TILE.toFixed(2)});
        const turn = vec2f(0.9553, 0.2955);
        let q = vec2f(bent.x * turn.x - bent.y * turn.y, bent.x * turn.y + bent.y * turn.x);
        let large = textureSample(sandRippleMap, sandRippleMapSampler, q / ${(RIPPLE_TILE * 2.1).toFixed(3)} + 0.37);
        let largeSlope = vec2f(large.x * turn.x + large.y * turn.y, large.y * turn.x - large.x * turn.y);
        let mixed = smoothstep(-0.035, 0.05, broad.b + bumps.b * 0.4);
        let calm = 0.4 + 0.6 * smoothstep(-0.05, 0.03, broad.x + bumps.x * 0.3);
        let strength = (1.0 - lee) * (1.0 - churned) * calm * (0.62 + 0.38 * smoothstep(-1.0, 1.5, dune.w));
        slope += mix(small.xy, largeSlope, mixed) * strength * 0.7;
        let ridge = mix(small.z, large.z, mixed) * strength;

        // the tracks
        let clods = textureSample(sandRippleMap, sandRippleMapSampler, p / 2.9).ww - 0.5;
        var rut = 0.0;
        if (churned > 0.003) {
            let s = mix(${farStep.toFixed(4)}, ${nearStep.toFixed(4)}, step(0.5, reach.x));
            let dx = sandTrackAt(p + vec2f(s, 0.0), reach, px, py) - sandTrackAt(p - vec2f(s, 0.0), reach, px, py);
            let dz = sandTrackAt(p + vec2f(0.0, s), reach, px, py) - sandTrackAt(p - vec2f(0.0, s), reach, px, py);
            slope += clamp(vec2f(dx, dz) / (2.0 * s), vec2f(-1.2), vec2f(1.2));
            rut = max(-sandTrackAt(p, reach, px, py), 0.0);

            // and the clods in them
            slope += clods * vec2f(0.5, -0.4) * churned;
        }
        sandNormal = normalize(vec3f(-slope.x, 1.0, -slope.y));

        // under and around whatever stands on it, there is less of the sky
        let local = (uniform.sandShelter * vec4f(vPositionW, 1.0)).xyz;
        let beside = max(abs(local.xz) - uniform.sandShelterSize.xz, vec2f(0.0));
        let gap = max(-local.y, 0.0);
        let shelter = exp(-dot(beside, beside) / (0.12 + gap * 0.5)) * exp(-gap * gap * 0.55) * step(local.y, uniform.sandShelterSize.y);
        sandOpen = dune.z * (1.0 - 0.82 * shelter) * (1.0 - min(rut * 3.0, 0.5));

        // Its color. The finest sand is the brightest, which the wind drops on the crests, and it is darker
        // where it is freshly dug up. Up close the grains show.
        var shade = 0.94 + broad.b * 0.7 + clamp(dune.w * 0.012, -0.05, 0.08) + lee * 0.05;
        shade *= mix(1.0, 0.86 + ridge * 0.22, strength);
        let color = mix(uniform.sandColor, uniform.sandDeepColor, churned * 0.65);
        let grain = small.w - 0.5;
        let close = 1.0 - smoothstep(5.0, 26.0, away);
        dAlbedo = color * shade * (1.0 + grain * 0.42 * close);

        // a grain here and there mirrors the sun
        let near = 1.0 - smoothstep(6.0, 22.0, away);
        if (near > 0.0) {
            let cell = floor(vec3f(p * 210.0, 3.0));
            let pick = sandHash31(cell);
            if (pick > 0.985) {
                let tilt = vec3f(sandHash31(cell + 17.0), sandHash31(cell + 31.0), sandHash31(cell + 47.0)) - 0.5;
                let facet = normalize(sandNormal + tilt * 1.7);
                let halfway = normalize(normalize(uniform.view_position - vPositionW) + uniform.desertSunDirection);
                sandSparkle = pow(max(dot(facet, halfway), 0.0), 260.0) * near * 2.4;
            }
        }
    }
`;

const pixelNormalGLSL = /* glsl */ `
    void getNormal() {
        dNormalW = sandNormal;
    }
`;

const pixelNormalWGSL = /* wgsl */ `
    fn getNormal() {
        dNormalW = sandNormal;
    }
`;

// the light of the sun on a rough surface, after Oren and Nayar - flatter than a smooth one, and brighter
// when seen from the side the light comes from
const lightGLSL = /* glsl */ `
    float getLightDiffuse(vec3 worldNormal, vec3 viewDir, vec3 lightDirNorm) {
        float light = dot(worldNormal, -lightDirNorm);
        float view = max(dot(worldNormal, dViewDirW), 0.0);
        float lit = clamp((light + 0.03) / 1.03, 0.0, 1.0);
        float s = dot(-lightDirNorm, dViewDirW) - light * view;
        float t = s > 0.0 ? max(max(light, view), 0.05) : 1.0;
        return lit * max(0.74 + 0.34 * s / t, 0.35) * desertSun(sandPlace);
    }
`;

const lightWGSL = /* wgsl */ `
    fn getLightDiffuse(worldNormal: vec3f, viewDir: vec3f, lightDirNorm: vec3f) -> f32 {
        let light = dot(worldNormal, -lightDirNorm);
        let view = max(dot(worldNormal, dViewDirW), 0.0);
        let lit = clamp((light + 0.03) / 1.03, 0.0, 1.0);
        let s = dot(-lightDirNorm, dViewDirW) - light * view;
        let t = select(1.0, max(max(light, view), 0.05), s > 0.0);
        return lit * max(0.74 + 0.34 * s / t, 0.35) * desertSun(sandPlace);
    }
`;

// the light of the sky, and what the lit sand around sends into the hollows
const ambientGLSL = /* glsl */ `
    uniform vec3 sandBounce;

    vec3 modifyAmbient(vec3 ambient, vec3 worldNormal) {
        return ambient * sandOpen + sandBounce * (1.0 - sandOpen) * sandOpen;
    }

    float getReflectionOcclusion() {
        return sandOpen;
    }
`;

const ambientWGSL = /* wgsl */ `
    uniform sandBounce: vec3f;

    fn modifyAmbient(ambient: vec3f, worldNormal: vec3f) -> vec3f {
        return ambient * sandOpen + uniform.sandBounce * (1.0 - sandOpen) * sandOpen;
    }

    fn getReflectionOcclusion() -> f32 {
        return sandOpen;
    }
`;

const endGLSL = /* glsl */ `
    vec3 finalRgb = combineColor(litArgs_albedo, litArgs_sheen_specularity, litArgs_clearcoat_specularity);
    finalRgb += litArgs_emission + dDiffuseLight * sandSparkle;
    finalRgb = addFog(finalRgb);
    finalRgb = toneMap(finalRgb);
    finalRgb = gammaCorrectOutput(finalRgb);
    gl_FragColor.rgb = finalRgb;
`;

const endWGSL = /* wgsl */ `
    var finalRgb: vec3f = combineColor(litArgs_albedo, litArgs_sheen_specularity, litArgs_clearcoat_specularity);
    finalRgb += litArgs_emission + dDiffuseLight * sandSparkle;
    finalRgb = addFog(finalRgb);
    finalRgb = toneMap(finalRgb);
    finalRgb = gammaCorrectOutput(finalRgb);
    output.color = vec4f(finalRgb, output.color.a);
`;

/**
 * The shader chunks of the sand, for the shader chunks of a StandardMaterial. The vertices are the corners of
 * a grid, drawn with instancing, see `SandTerrain`. They need the attribute `sandNode`.
 *
 * @param {{ glsl: string, wgsl: string }} field - The chunks of the height field.
 * @returns {{ glsl: Object<string, string>, wgsl: Object<string, string> }} The chunks.
 */
export const createSandChunks = (field) => ({
    glsl: {
        transformInstancingVS: instanceGLSL,
        transformVS: field.glsl + vertexGLSL,
        normalCoreVS: 'mat3 dNormalMatrix;',
        normalVS: normalGLSL,
        litUserDeclarationPS: field.glsl + declarationGLSL,
        diffusePS: surfaceGLSL,
        normalMapPS: pixelNormalGLSL,
        lightDiffuseLambertPS: lightGLSL,
        ambientModifierPS: ambientGLSL,
        endPS: endGLSL
    },
    wgsl: {
        transformInstancingVS: instanceWGSL,
        transformVS: field.wgsl + vertexWGSL,
        normalCoreVS: 'var<private> dNormalMatrix: mat3x3f;',
        normalVS: normalWGSL,
        litUserDeclarationPS: field.wgsl + declarationWGSL,
        diffusePS: surfaceWGSL,
        normalMapPS: pixelNormalWGSL,
        lightDiffuseLambertPS: lightWGSL,
        ambientModifierPS: ambientWGSL,
        endPS: endWGSL
    }
});
