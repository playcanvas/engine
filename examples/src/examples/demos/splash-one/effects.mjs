// Smoke, fire and trails for the Splash One demo.
//
// Everything that burns or smokes - fireballs, burning wrecks, debris, flares, launches - is a
// particle in one shared pool, drawn with a single instanced draw call. The particles are simulated on
// the CPU and sorted back to front every frame, which is what lets dense white missile smoke and black
// smoke from a burning plane overlap correctly however the camera looks through them.
//
// The smoke is lit rather than painted: each puff is a small cloud, traced through while the demo loads and
// kept as pictures of it lit from six sides (see smoke.mjs), so the sun picks out its billows from whichever
// side it shines, the sky fills in the shade, and thin smoke glows between the camera and the sun. Fire is the
// same particle running hot - an emissive heat that is highest deep between the billows and cools over its
// life, so a fireball breaks up into soot from the outside in and rolls over into the smoke it leaves behind.
// Premultiplied alpha lets a particle be anything from an additive glow to opaque smoke, so both live in the
// one sorted draw. Old smoke does not just fade but is eaten away into wisps. Particles soften where they meet
// the ground (using the scene depth map) and as the camera flies through them.
//
// The long trails - missile smoke, exhaust, contrails and the vapor off the wingtips - are volumes of their own
// rather than particles (see trails.mjs). The wakes of the ships are strips laid flat on the water behind them.

import {
    BLEND_ADDITIVE,
    BLEND_NORMAL,
    BLEND_PREMULTIPLIED,
    BUFFER_DYNAMIC,
    BUFFER_STATIC,
    BoundingBox,
    CULLFACE_BACK,
    CULLFACE_NONE,
    Color,
    Entity,
    INDEXFORMAT_UINT32,
    IndexBuffer,
    LIGHTFALLOFF_INVERSESQUARED,
    Mesh,
    MeshInstance,
    PRIMITIVE_TRIANGLES,
    SEMANTIC_ATTR10,
    SEMANTIC_ATTR11,
    SEMANTIC_ATTR12,
    SEMANTIC_ATTR13,
    SEMANTIC_POSITION,
    ShaderMaterial,
    TYPE_FLOAT32,
    Vec3,
    VertexBuffer,
    VertexFormat,
    math
} from 'playcanvas';

import { atmosphereChunks, cloudVeilChunks } from './atmosphere.mjs';
import { TrailRenderer } from './trails.mjs';
import { ATLAS_CELLS, FRAME_DEBRIS, FRAME_FLAMES, FRAME_PUFFS, FRAME_WISPS, createSmokeAtlas } from './smoke.mjs';

/**
 * @import { AppBase, CameraComponent, Layer, Texture } from 'playcanvas'
 */

// --------------------------------------------------------------------------------------------
// shaders

// drawn analytically rather than from the atlas - a round glow, for sparks, flares and flashes, and the
// ring of a shock wave
const FRAME_GLOW = ATLAS_CELLS * ATLAS_CELLS;
const FRAME_RING = FRAME_GLOW + 1;

const particleVertexGLSL = /* glsl */ `
    // the sky comes with stars, which are not drawn here - and need this, which only fragment shaders have
    #define fwidth(x) (x)
    ${atmosphereChunks.glsl}
    ${cloudVeilChunks.glsl}

    attribute vec3 vertex_position;
    attribute vec4 aPosSize;
    attribute vec4 aColor;
    attribute vec4 aParams;
    attribute vec4 aStretch;

    uniform mat4 matrix_viewProjection;
    uniform mat4 matrix_view;
    uniform vec3 view_position;
    uniform vec3 uSunDir;

    varying vec4 vColor;
    varying vec4 vParams;
    varying vec4 vHaze;
    varying vec2 vUv;
    varying vec2 vQuad;
    varying vec3 vSun;
    varying vec3 vSky;
    varying vec4 vShape;

    void main(void) {
        vec3 camRight = vec3(matrix_view[0][0], matrix_view[1][0], matrix_view[2][0]);
        vec3 camUp = vec3(matrix_view[0][1], matrix_view[1][1], matrix_view[2][1]);
        vec3 center = aPosSize.xyz;
        float size = aPosSize.w;
        vec2 corner = vertex_position.xy;
        vec3 toCamera = normalize(view_position - center);

        vec3 right;
        vec3 up;
        vec3 offset;
        float stretch = length(aStretch.xyz);
        if (stretch > 0.001) {
            // a streak, laid along the direction it moves in as seen on screen, trailing behind it
            vec3 axis = aStretch.xyz - toCamera * dot(aStretch.xyz, toCamera);
            float axisLength = length(axis);
            up = axisLength > 0.0001 ? axis / axisLength : camUp;
            right = normalize(cross(up, toCamera));
            center += up * axisLength * 0.5;
            offset = right * corner.x * size + up * corner.y * (size + axisLength * 0.5);
        } else {
            float s = sin(aParams.x);
            float c = cos(aParams.x);
            right = camRight * c + camUp * s;
            up = camUp * c - camRight * s;
            offset = (right * corner.x + up * corner.y) * size;
        }

        vec3 worldPos = center + offset;
        gl_Position = matrix_viewProjection * vec4(worldPos, 1.0);

        // the whole part is the picture, the fraction how much of it has been eaten away
        float frame = floor(aParams.y);
        vec2 cell = vec2(mod(frame, ${ATLAS_CELLS}.0), floor(frame / ${ATLAS_CELLS}.0));
        vUv = (cell + corner * 0.5 + 0.5) / ${ATLAS_CELLS}.0;
        vQuad = corner;
        vColor = vec4(aColor.rgb, aColor.a * cloudVeil(gl_Position, distance(view_position, worldPos)));
        vParams = vec4(aParams.z, aParams.w, aStretch.w, frame);
        vShape = vec4(-(matrix_view * vec4(worldPos, 1.0)).z, size, (aParams.y - frame) / 0.99, worldPos.y);

        // the sun and the sky as seen by the puff, which turns with its picture
        vSun = vec3(dot(uSunDir, right), dot(uSunDir, up), dot(uSunDir, toCamera));
        vSky = vec3(right.y, up.y, toCamera.y);

        // the same haze all over a puff, which is small next to the distances it builds up over
        vHaze = vec4(atmosphereSky(-toCamera), atmosphereAmount(view_position, center));
    }
`;

const particleFragmentGLSL = /* glsl */ `
    #include "gammaPS"
    #include "screenDepthPS"

    uniform sampler2D uAtlas;
    uniform sampler2D uAtlasBack;
    uniform vec3 uSunColor;
    uniform vec3 uSkyColor;
    uniform vec3 uGroundColor;
    uniform float uEmissiveScale;

    varying vec4 vColor;
    varying vec4 vParams;
    varying vec4 vHaze;
    varying vec2 vUv;
    varying vec2 vQuad;
    varying vec3 vSun;
    varying vec3 vSky;
    varying vec4 vShape;

    // the color of something burning at a given heat, from a dull red ember up to white hot
    vec3 fireColor(float heat) {
        vec3 color = mix(vec3(0.32, 0.018, 0.0), vec3(1.0, 0.2, 0.012), smoothstep(0.0, 0.38, heat));
        color = mix(color, vec3(1.0, 0.46, 0.09), smoothstep(0.35, 0.72, heat));
        return mix(color, vec3(1.0, 0.78, 0.42), smoothstep(0.7, 1.15, heat));
    }

    // how brightly the puff is lit from a direction, out of the pictures of it lit from six sides
    float smokeLit(vec3 dir, vec4 front, vec4 back) {
        vec3 w = dir * dir;
        return (w.x * (dir.x > 0.0 ? front.x : front.y) +
            w.y * (dir.y > 0.0 ? front.z : back.x) +
            w.z * (dir.z > 0.0 ? back.y : back.z)) / max(w.x + w.y + w.z, 0.001);
    }

    void main(void) {
        // soft where the particle cuts into the ground, a wreck or the sea, and faded out as the camera
        // flies into it, which would otherwise fill the screen with one flat puff
        float fade = clamp(vShape.w / max(vShape.y * 0.5, 0.5), 0.0, 1.0) * clamp((getLinearScreenDepth() - vShape.x) / max(vShape.y * 0.6, 0.5), 0.0, 1.0) *
            clamp((vShape.x - 1.5) / max(vShape.y * 1.5, 1.0), 0.0, 1.0);

        vec3 color;
        float alpha;
        float coverage;
        if (vParams.w > ${FRAME_DEBRIS}.5) {
            // light alone. One with a color of its own takes that instead of the color of its heat
            float r2 = dot(vQuad, vQuad);
            float ring = (sqrt(r2) - 0.84) / (vQuad.x * 0.02 + 0.07);
            float shape = vParams.w > ${FRAME_GLOW}.5 ? exp(-ring * ring) + smoothstep(0.2, 0.84, sqrt(r2)) * step(r2, 0.7) * 0.18 : exp(-r2 * 4.0);
            alpha = shape * (1.0 - smoothstep(0.7, 1.0, r2)) * vColor.a * fade;
            float heat = clamp(vParams.x * (shape * 1.5 - 0.15), 0.0, 1.0);
            vec3 tint = dot(vColor.rgb, vec3(1.0)) > 0.0 ? vColor.rgb * 2.0 : fireColor(heat);
            color = tint * heat * vParams.y * uEmissiveScale * alpha;
            coverage = alpha * (1.0 - vParams.z);
        } else {
            vec4 front = texture2D(uAtlas, vUv);
            vec4 back = texture2D(uAtlasBack, vUv);

            // an old puff is not just fainter, it is eaten away from its edges and its hollows
            float density = clamp((front.w - vShape.z * (0.45 + back.w)) / mix(1.0, 0.5, vShape.z), 0.0, 1.0);
            alpha = density * vColor.a * fade;

            // lit by the sun, with much of the light which shines through a thin puff going straight on
            float sun = smokeLit(vSun, front, back);
            float ahead = max(-vSun.z, 0.0);
            sun *= 1.0 + 2.2 * ahead * ahead * ahead * ahead * (1.0 - density * 0.7);
            vec3 ambient = uSkyColor * (0.2 + 0.62 * smokeLit(vSky, front, back)) + uGroundColor * (0.12 + 0.4 * smokeLit(-vSky, front, back));
            vec3 lit = vColor.rgb * (ambient + uSunColor * sun * 0.85);

            // fire is hottest deep in the puff and shows between its billows, whose outsides cool to soot
            float heat = vParams.x * (0.12 + 1.15 * back.w) * (0.55 + 0.45 * density);
            float burning = clamp(heat * 1.5 - 0.12, 0.0, 1.0);
            vec3 fire = fireColor(heat) * burning * burning * min(heat, 1.6) * vParams.y * uEmissiveScale;

            color = (lit * (1.0 - burning) + fire) * alpha;
            coverage = alpha * (1.0 - vParams.z * burning);
        }

        if (alpha < 0.002) {
            discard;
        }

        color = mix(color, vHaze.rgb * coverage, vHaze.a);
        gl_FragColor = vec4(gammaCorrectOutput(color), coverage);
    }
`;

const particleVertexWGSL = /* wgsl */ `
    ${atmosphereChunks.wgsl}
    ${cloudVeilChunks.wgsl}

    attribute vertex_position: vec3f;
    attribute aPosSize: vec4f;
    attribute aColor: vec4f;
    attribute aParams: vec4f;
    attribute aStretch: vec4f;

    uniform matrix_viewProjection: mat4x4f;
    uniform matrix_view: mat4x4f;
    uniform view_position: vec3f;
    uniform uSunDir: vec3f;

    varying vColor: vec4f;
    varying vParams: vec4f;
    varying vHaze: vec4f;
    varying vUv: vec2f;
    varying vQuad: vec2f;
    varying vSun: vec3f;
    varying vSky: vec3f;
    varying vShape: vec4f;

    @vertex
    fn vertexMain(input: VertexInput) -> VertexOutput {
        var output: VertexOutput;

        let view = uniform.matrix_view;
        let camRight = vec3f(view[0][0], view[1][0], view[2][0]);
        let camUp = vec3f(view[0][1], view[1][1], view[2][1]);
        var center = input.aPosSize.xyz;
        let size = input.aPosSize.w;
        let corner = input.vertex_position.xy;
        let toCamera = normalize(uniform.view_position - center);

        var right: vec3f;
        var up: vec3f;
        var offset: vec3f;
        let stretch = length(input.aStretch.xyz);
        if (stretch > 0.001) {
            // a streak, laid along the direction it moves in as seen on screen, trailing behind it
            let axis = input.aStretch.xyz - toCamera * dot(input.aStretch.xyz, toCamera);
            let axisLength = length(axis);
            up = camUp;
            if (axisLength > 0.0001) {
                up = axis / axisLength;
            }
            right = normalize(cross(up, toCamera));
            center = center + up * axisLength * 0.5;
            offset = right * corner.x * size + up * corner.y * (size + axisLength * 0.5);
        } else {
            let s = sin(input.aParams.x);
            let c = cos(input.aParams.x);
            right = camRight * c + camUp * s;
            up = camUp * c - camRight * s;
            offset = (right * corner.x + up * corner.y) * size;
        }

        let worldPos = center + offset;
        output.position = uniform.matrix_viewProjection * vec4f(worldPos, 1.0);

        // the whole part is the picture, the fraction how much of it has been eaten away
        let frame = floor(input.aParams.y);
        let cell = vec2f(frame - floor(frame / ${ATLAS_CELLS}.0) * ${ATLAS_CELLS}.0, floor(frame / ${ATLAS_CELLS}.0));
        output.vUv = (cell + corner * 0.5 + 0.5) / ${ATLAS_CELLS}.0;
        output.vQuad = corner;
        output.vColor = vec4f(input.aColor.rgb, input.aColor.a * cloudVeil(output.position, distance(uniform.view_position, worldPos)));
        output.vParams = vec4f(input.aParams.z, input.aParams.w, input.aStretch.w, frame);
        output.vShape = vec4f(-(view * vec4f(worldPos, 1.0)).z, size, (input.aParams.y - frame) / 0.99, worldPos.y);

        // the sun and the sky as seen by the puff, which turns with its picture
        output.vSun = vec3f(dot(uniform.uSunDir, right), dot(uniform.uSunDir, up), dot(uniform.uSunDir, toCamera));
        output.vSky = vec3f(right.y, up.y, toCamera.y);

        // the same haze all over a puff, which is small next to the distances it builds up over
        output.vHaze = vec4f(atmosphereSky(-toCamera), atmosphereAmount(uniform.view_position, center));
        return output;
    }
`;

const particleFragmentWGSL = /* wgsl */ `
    #include "gammaPS"
    #include "screenDepthPS"

    var uAtlas: texture_2d<f32>;
    var uAtlasSampler: sampler;
    var uAtlasBack: texture_2d<f32>;
    var uAtlasBackSampler: sampler;
    uniform uSunColor: vec3f;
    uniform uSkyColor: vec3f;
    uniform uGroundColor: vec3f;
    uniform uEmissiveScale: f32;

    varying vColor: vec4f;
    varying vParams: vec4f;
    varying vHaze: vec4f;
    varying vUv: vec2f;
    varying vQuad: vec2f;
    varying vSun: vec3f;
    varying vSky: vec3f;
    varying vShape: vec4f;

    // the color of something burning at a given heat, from a dull red ember up to white hot
    fn fireColor(heat: f32) -> vec3f {
        var color = mix(vec3f(0.32, 0.018, 0.0), vec3f(1.0, 0.2, 0.012), smoothstep(0.0, 0.38, heat));
        color = mix(color, vec3f(1.0, 0.46, 0.09), smoothstep(0.35, 0.72, heat));
        return mix(color, vec3f(1.0, 0.78, 0.42), smoothstep(0.7, 1.15, heat));
    }

    // how brightly the puff is lit from a direction, out of the pictures of it lit from six sides
    fn smokeLit(dir: vec3f, front: vec4f, back: vec4f) -> f32 {
        let w = dir * dir;
        return (w.x * select(front.y, front.x, dir.x > 0.0) +
            w.y * select(back.x, front.z, dir.y > 0.0) +
            w.z * select(back.z, back.y, dir.z > 0.0)) / max(w.x + w.y + w.z, 0.001);
    }

    @fragment
    fn fragmentMain(input: FragmentInput) -> FragmentOutput {
        var output: FragmentOutput;

        // sampled unconditionally, as texture sampling needs uniform control flow
        let front = textureSample(uAtlas, uAtlasSampler, input.vUv);
        let back = textureSample(uAtlasBack, uAtlasBackSampler, input.vUv);
        let params = input.vParams;
        let shape = input.vShape;

        // soft where the particle cuts into the ground, a wreck or the sea, and faded out as the camera
        // flies into it, which would otherwise fill the screen with one flat puff
        let fade = clamp(shape.w / max(shape.y * 0.5, 0.5), 0.0, 1.0) * clamp((getLinearScreenDepthFrag() - shape.x) / max(shape.y * 0.6, 0.5), 0.0, 1.0) *
            clamp((shape.x - 1.5) / max(shape.y * 1.5, 1.0), 0.0, 1.0);

        var color: vec3f;
        var alpha: f32;
        var coverage: f32;
        if (params.w > ${FRAME_DEBRIS}.5) {
            // light alone. One with a color of its own takes that instead of the color of its heat
            let r2 = dot(input.vQuad, input.vQuad);
            let ring = (sqrt(r2) - 0.84) / (input.vQuad.x * 0.02 + 0.07);
            var glow = exp(-r2 * 4.0);
            if (params.w > ${FRAME_GLOW}.5) {
                glow = exp(-ring * ring) + smoothstep(0.2, 0.84, sqrt(r2)) * step(r2, 0.7) * 0.18;
            }
            alpha = glow * (1.0 - smoothstep(0.7, 1.0, r2)) * input.vColor.a * fade;
            let heat = clamp(params.x * (glow * 1.5 - 0.15), 0.0, 1.0);
            var tint = fireColor(heat);
            if (dot(input.vColor.rgb, vec3f(1.0)) > 0.0) {
                tint = input.vColor.rgb * 2.0;
            }
            color = tint * heat * params.y * uniform.uEmissiveScale * alpha;
            coverage = alpha * (1.0 - params.z);
        } else {
            // an old puff is not just fainter, it is eaten away from its edges and its hollows
            let density = clamp((front.w - shape.z * (0.45 + back.w)) / mix(1.0, 0.5, shape.z), 0.0, 1.0);
            alpha = density * input.vColor.a * fade;

            // lit by the sun, with much of the light which shines through a thin puff going straight on
            let ahead = max(-input.vSun.z, 0.0);
            let sun = smokeLit(input.vSun, front, back) * (1.0 + 2.2 * ahead * ahead * ahead * ahead * (1.0 - density * 0.7));
            let ambient = uniform.uSkyColor * (0.2 + 0.62 * smokeLit(input.vSky, front, back)) +
                uniform.uGroundColor * (0.12 + 0.4 * smokeLit(-input.vSky, front, back));
            let lit = input.vColor.rgb * (ambient + uniform.uSunColor * sun * 0.85);

            // fire is hottest deep in the puff and shows between its billows, whose outsides cool to soot
            let heat = params.x * (0.12 + 1.15 * back.w) * (0.55 + 0.45 * density);
            let burning = clamp(heat * 1.5 - 0.12, 0.0, 1.0);
            let fire = fireColor(heat) * burning * burning * min(heat, 1.6) * params.y * uniform.uEmissiveScale;

            color = (lit * (1.0 - burning) + fire) * alpha;
            coverage = alpha * (1.0 - params.z * burning);
        }

        if (alpha < 0.002) {
            discard;
            return output;
        }

        color = mix(color, input.vHaze.rgb * coverage, input.vHaze.a);
        output.color = vec4f(gammaCorrectOutput(color), coverage);
        return output;
    }
`;

// The afterburner - a jet of glowing gas, traced through as a volume. The mesh is only the space it is in.
// The gas leaves the nozzle faster than sound, and bounces between the walls of the air around it in a train
// of shock waves, which cross on the axis in the bright diamonds. Around them it burns blue, then violet and
// orange further back, where it breaks up into ragged tongues. Additive, so it is only ever light.
const flameVertexGLSL = /* glsl */ `
    attribute vec3 vertex_position;

    uniform mat4 matrix_model;
    uniform mat4 matrix_view;
    uniform mat4 matrix_viewProjection;
    uniform vec3 view_position;

    // the length, the time, the brightness and how hard it burns, and then the radius of the nozzle and
    // whether it is a rocket
    uniform vec4 uFlame;
    uniform vec2 uFlameShape;

    ${cloudVeilChunks.glsl}

    varying vec3 vLocal;
    varying vec3 vEye;
    varying float vDepth;
    varying float vVeil;

    void main(void) {
        vec3 local = vertex_position * vec3(uFlameShape.x * 2.0, uFlameShape.x * 2.0, uFlame.x);
        vec4 world = matrix_model * vec4(local, 1.0);
        gl_Position = matrix_viewProjection * world;
        vLocal = local;

        // the model can be scaled, by the same amount all around
        vEye = (view_position - matrix_model[3].xyz) * mat3(matrix_model) / dot(matrix_model[0].xyz, matrix_model[0].xyz);
        vDepth = -(matrix_view * world).z;
        vVeil = cloudVeil(gl_Position, distance(view_position, world.xyz));
    }
`;

const flameFragmentGLSL = /* glsl */ `
    #include "gammaPS"
    #include "screenDepthPS"

    uniform vec4 uFlame;
    uniform vec2 uFlameShape;
    uniform mediump sampler3D uVolumeNoise;

    varying vec3 vLocal;
    varying vec3 vEye;
    varying float vDepth;
    varying float vVeil;

    vec3 flameGas(vec3 p) {
        float z = p.z / uFlame.x;
        float r = length(p.xy) / uFlameShape.x;
        float burn = uFlame.w;

        // rushing back, and torn up more the further it gets
        vec3 q = vec3(p.xy * 0.16, p.z * 0.045 - uFlame.y * 2.1) / uFlameShape.x * 0.42 + uFlame.y * 0.13;
        float noise = texture(uVolumeNoise, q).g * 0.65 + texture(uVolumeNoise, q * 2.3).b * 0.35 - 0.45;
        r += noise * (0.12 + 2.0 * z);

        // the jet itself, which narrows to a ragged point
        float width = mix(0.92, 0.3, z * z);
        float jet = smoothstep(width, width * 0.35, r) * smoothstep(1.0, 0.45, z);

        // a wider and dimmer glow around it
        float halo = exp(-r * r * 1.1) * (1.0 - z) * (1.0 - z);

        // the shock waves, further apart the harder it burns
        float cell = p.z / (uFlameShape.x * (1.9 + burn * 0.9));
        float k = fract(cell);
        float cross_ = (r - 0.72 * (1.0 - abs(k * 2.0 - 1.0))) / 0.2;
        float shocks = exp(-cross_ * cross_) * exp(-cell * 0.42) * smoothstep(0.0, 0.35, cell);
        float node = min(k, 1.0 - k);
        float diamonds = exp(-node * node * 46.0 - r * r * 4.5) * exp(-cell * 0.3) * step(0.5, cell);

        vec3 blue = vec3(0.16, 0.34, 1.0);
        vec3 violet = vec3(0.75, 0.3, 0.75);
        vec3 orange = vec3(1.0, 0.34, 0.07);
        vec3 body = mix(blue, violet, smoothstep(0.02, 0.3, z));
        body = mix(body, orange, smoothstep(0.16, 0.6, z + r * 0.12));

        // the motor of a rocket burns with a dense, blinding flame instead
        body = mix(body, mix(vec3(1.6, 1.25, 0.8), orange * 1.3, smoothstep(0.1, 0.75, z + r * 0.3)) * 2.0, uFlameShape.y);
        vec3 color = body * jet * (0.55 + noise) * mix(0.5, 0.95, burn);
        color += mix(vec3(0.5, 0.65, 1.0), vec3(1.0, 0.72, 0.5), smoothstep(0.1, 0.5, z)) * (shocks * 1.1 + diamonds * 9.0) * burn;
        color += mix(vec3(0.3, 0.25, 0.7), orange, smoothstep(0.0, 0.4, z)) * halo * 0.09;

        // the mouth of the nozzle glows
        color += vec3(1.0, 0.55, 0.24) * exp(-p.z / (uFlameShape.x * 0.5)) * smoothstep(1.0, 0.5, r) * (0.25 + burn * 2.0);
        return color;
    }

    void main(void) {
        vec3 dir = vLocal - vEye;
        float start = length(dir);
        dir /= start;

        // where the ray leaves the space of the jet, at its side or at one of its ends, or runs into something
        float a = max(dot(dir.xy, dir.xy), 0.00001);
        float b = dot(vEye.xy, dir.xy);
        float side = uFlameShape.x * 2.0;
        float c = dot(vEye.xy, vEye.xy) - side * side;
        float end = (-b + sqrt(max(b * b - a * c, 0.0))) / a;
        float cap = ((dir.z > 0.0 ? uFlame.x : 0.0) - vEye.z) / (abs(dir.z) < 0.00001 ? 0.00001 : dir.z);
        end = min(end, cap);
        end = min(end, start * getLinearScreenDepth() / vDepth);

        const int STEPS = 18;
        float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
        float stepSize = max(end - start, 0.0) / float(STEPS);
        vec3 light = vec3(0.0);
        for (int i = 0; i < STEPS; i++) {
            light += flameGas(vEye + dir * (start + (float(i) + jitter) * stepSize));
        }

        // end on there is a lot of it to look through, which the eye takes less of
        light *= stepSize / uFlameShape.x * uFlame.z;
        light = light / (1.0 + max(light.r, light.b) * 0.05) * vVeil;
        gl_FragColor = vec4(gammaCorrectOutput(max(light, vec3(0.0))), 1.0);
    }
`;

const flameVertexWGSL = /* wgsl */ `
    attribute vertex_position: vec3f;

    uniform matrix_model: mat4x4f;
    uniform matrix_view: mat4x4f;
    uniform matrix_viewProjection: mat4x4f;
    uniform view_position: vec3f;

    // the length, the time, the brightness and how hard it burns, and then the radius of the nozzle and
    // whether it is a rocket
    uniform uFlame: vec4f;
    uniform uFlameShape: vec2f;

    ${cloudVeilChunks.wgsl}

    varying vLocal: vec3f;
    varying vEye: vec3f;
    varying vDepth: f32;
    varying vVeil: f32;

    @vertex
    fn vertexMain(input: VertexInput) -> VertexOutput {
        var output: VertexOutput;
        let local = input.vertex_position * vec3f(uniform.uFlameShape.x * 2.0, uniform.uFlameShape.x * 2.0, uniform.uFlame.x);
        let model = uniform.matrix_model;
        let world = model * vec4f(local, 1.0);
        output.position = uniform.matrix_viewProjection * world;
        output.vLocal = local;

        // the model can be scaled, by the same amount all around
        output.vEye = (uniform.view_position - model[3].xyz) * mat3x3f(model[0].xyz, model[1].xyz, model[2].xyz) / dot(model[0].xyz, model[0].xyz);
        output.vDepth = -(uniform.matrix_view * world).z;
        output.vVeil = cloudVeil(output.position, distance(uniform.view_position, world.xyz));
        return output;
    }
`;

const flameFragmentWGSL = /* wgsl */ `
    #include "gammaPS"
    #include "screenDepthPS"

    uniform uFlame: vec4f;
    uniform uFlameShape: vec2f;
    var uVolumeNoise: texture_3d<f32>;
    var uVolumeNoiseSampler: sampler;

    varying vLocal: vec3f;
    varying vEye: vec3f;
    varying vDepth: f32;
    varying vVeil: f32;

    fn flameGas(p: vec3f) -> vec3f {
        let z = p.z / uniform.uFlame.x;
        var r = length(p.xy) / uniform.uFlameShape.x;
        let burn = uniform.uFlame.w;

        // rushing back, and torn up more the further it gets
        let q = vec3f(p.xy * 0.16, p.z * 0.045 - uniform.uFlame.y * 2.1) / uniform.uFlameShape.x * 0.42 + uniform.uFlame.y * 0.13;
        let noise = textureSampleLevel(uVolumeNoise, uVolumeNoiseSampler, q, 0.0).g * 0.65 +
            textureSampleLevel(uVolumeNoise, uVolumeNoiseSampler, q * 2.3, 0.0).b * 0.35 - 0.45;
        r += noise * (0.12 + 2.0 * z);

        // the jet itself, which narrows to a ragged point
        let width = mix(0.92, 0.3, z * z);
        let jet = (1.0 - smoothstep(width * 0.35, width, r)) * (1.0 - smoothstep(0.45, 1.0, z));

        // a wider and dimmer glow around it
        let halo = exp(-r * r * 1.1) * (1.0 - z) * (1.0 - z);

        // the shock waves, further apart the harder it burns
        let cell = p.z / (uniform.uFlameShape.x * (1.9 + burn * 0.9));
        let k = fract(cell);
        let cross_ = (r - 0.72 * (1.0 - abs(k * 2.0 - 1.0))) / 0.2;
        let shocks = exp(-cross_ * cross_) * exp(-cell * 0.42) * smoothstep(0.0, 0.35, cell);
        let node = min(k, 1.0 - k);
        let diamonds = exp(-node * node * 46.0 - r * r * 4.5) * exp(-cell * 0.3) * step(0.5, cell);

        let blue = vec3f(0.16, 0.34, 1.0);
        let violet = vec3f(0.75, 0.3, 0.75);
        let orange = vec3f(1.0, 0.34, 0.07);
        var body = mix(blue, violet, smoothstep(0.02, 0.3, z));
        body = mix(body, orange, smoothstep(0.16, 0.6, z + r * 0.12));

        // the motor of a rocket burns with a dense, blinding flame instead
        body = mix(body, mix(vec3f(1.6, 1.25, 0.8), orange * 1.3, smoothstep(0.1, 0.75, z + r * 0.3)) * 2.0, uniform.uFlameShape.y);
        var color = body * jet * (0.55 + noise) * mix(0.5, 0.95, burn);
        color += mix(vec3f(0.5, 0.65, 1.0), vec3f(1.0, 0.72, 0.5), smoothstep(0.1, 0.5, z)) * (shocks * 1.1 + diamonds * 9.0) * burn;
        color += mix(vec3f(0.3, 0.25, 0.7), orange, smoothstep(0.0, 0.4, z)) * halo * 0.09;

        // the mouth of the nozzle glows
        color += vec3f(1.0, 0.55, 0.24) * exp(-p.z / (uniform.uFlameShape.x * 0.5)) * (1.0 - smoothstep(0.5, 1.0, r)) * (0.25 + burn * 2.0);
        return color;
    }

    @fragment
    fn fragmentMain(input: FragmentInput) -> FragmentOutput {
        var output: FragmentOutput;
        let eye = input.vEye;
        var dir = input.vLocal - eye;
        let start = length(dir);
        dir = dir / start;

        // where the ray leaves the space of the jet, at its side or at one of its ends, or runs into something
        let a = max(dot(dir.xy, dir.xy), 0.00001);
        let b = dot(eye.xy, dir.xy);
        let side = uniform.uFlameShape.x * 2.0;
        let c = dot(eye.xy, eye.xy) - side * side;
        var end = (-b + sqrt(max(b * b - a * c, 0.0))) / a;
        let cap = (select(0.0, uniform.uFlame.x, dir.z > 0.0) - eye.z) / select(dir.z, 0.00001, abs(dir.z) < 0.00001);
        end = min(end, cap);
        end = min(end, start * getLinearScreenDepthFrag() / input.vDepth);

        const STEPS: i32 = 18;
        let jitter = fract(52.9829189 * fract(dot(pcPosition.xy, vec2f(0.06711056, 0.00583715))));
        let stepSize = max(end - start, 0.0) / f32(STEPS);
        var light = vec3f(0.0);
        for (var i = 0; i < STEPS; i++) {
            light += flameGas(eye + dir * (start + (f32(i) + jitter) * stepSize));
        }

        // end on there is a lot of it to look through, which the eye takes less of
        light *= stepSize / uniform.uFlameShape.x * uniform.uFlame.z;
        light = light / (1.0 + max(light.r, light.b) * 0.05) * input.vVeil;
        output.color = vec4f(gammaCorrectOutput(max(light, vec3f(0.0))), 1.0);
        return output;
    }
`;

// --------------------------------------------------------------------------------------------
// the particle pool

/**
 * How a kind of particle looks and moves. Sizes are the half width of the quad, in meters.
 *
 * @typedef {object} ParticlePreset
 * @property {number[]} life - The range of lifetimes, in seconds.
 * @property {number} size0 - The size it is born at.
 * @property {number} size1 - The size it grows to by the end of its life.
 * @property {number} growth - How front loaded the growth is - larger values expand faster early.
 * @property {number[]} color0 - The albedo it is born with.
 * @property {number[]} color1 - The albedo it ends its life with.
 * @property {number} alpha - Its peak opacity.
 * @property {number} fadeIn - The fraction of its life it takes to fade in.
 * @property {number} fadeOut - The exponent of the fade out over its life.
 * @property {number} heat - How hot it is born, from zero for cold smoke to one and above for fire.
 * @property {number} cool - The fraction of its life it takes to cool down completely.
 * @property {number} emissive - How bright its fire is.
 * @property {number} additive - How additive it is, from zero for smoke to one for pure light.
 * @property {number} drag - How quickly it loses its initial speed.
 * @property {number} buoyancy - How quickly it rises, as an acceleration.
 * @property {number} gravity - How quickly it falls, as an acceleration.
 * @property {number} wind - How much the wind carries it.
 * @property {number} spin - The range of spin speeds, in radians per second.
 * @property {number[]} frames - The first and last atlas frame to pick from.
 * @property {number} stretch - How far it streaks along its velocity, in seconds of travel.
 * @property {boolean} collide - Whether it bounces off the ground.
 * @property {number} erode - How much of it is eaten away by the end of its life.
 * @property {number} turbulence - How hard the swirling of the air pushes it around, as an acceleration.
 * @property {number} lean - How far from upright it can be turned, in radians.
 * @property {number} [index] - Its position in PRESET_LIST, set once all the presets are defined.
 */

// what a kind of particle is like unless it says otherwise
const DEFAULTS = {
    growth: 1,
    alpha: 1,
    fadeIn: 0,
    fadeOut: 1,
    heat: 0,
    cool: 1,
    emissive: 0,
    additive: 0,
    drag: 0,
    buoyancy: 0,
    gravity: 0,
    wind: 0,
    spin: 0,
    stretch: 0,
    collide: false,
    erode: 0,
    turbulence: 0,
    lean: Math.PI
};

// a glow in the color of its heat, or in one of its own
const GLOW = {
    ...DEFAULTS,
    color0: [0, 0, 0],
    color1: [0, 0, 0],
    heat: 1,
    cool: 1e9,
    additive: 1,
    frames: [FRAME_GLOW, FRAME_GLOW]
};

/** @type {Record<string, ParticlePreset>} */
export const PRESETS = {
    // the puff of dense white smoke a missile motor lights up with
    missileSmoke: {
        ...DEFAULTS,
        life: [4, 6.5],
        size0: 0.85,
        size1: 5.8,
        growth: 2.6,
        color0: [0.8, 0.79, 0.78],
        color1: [0.7, 0.71, 0.73],
        alpha: 0.75,
        fadeIn: 0.004,
        fadeOut: 1.1,
        heat: 1.4,
        cool: 0.016,
        emissive: 7,
        additive: 0.8,
        drag: 1.1,
        buoyancy: 0.5,
        wind: 1,
        spin: 0.7,
        turbulence: 5,
        frames: [0, FRAME_PUFFS],
        erode: 0.85
    },

    // black smoke pouring out of something burning, with fire still in it as it leaves
    burningSmoke: {
        ...DEFAULTS,
        life: [3.4, 5.4],
        size0: 2,
        size1: 15,
        growth: 1.9,
        color0: [0.035, 0.03, 0.027],
        color1: [0.12, 0.115, 0.11],
        alpha: 0.92,
        fadeIn: 0.012,
        fadeOut: 1.1,
        heat: 1.9,
        cool: 0.17,
        emissive: 9,
        additive: 0.85,
        drag: 1.4,
        buoyancy: 2.5,
        wind: 1,
        spin: 0.6,
        turbulence: 7,
        frames: [0, FRAME_PUFFS],
        erode: 0.85
    },

    // the rolling fireball of a detonation, breaking up into soot
    fireball: {
        ...DEFAULTS,
        life: [1.1, 2.3],
        size0: 2.6,
        size1: 12,
        growth: 3,
        color0: [0.03, 0.026, 0.024],
        color1: [0.1, 0.095, 0.09],
        alpha: 1,
        fadeIn: 0.008,
        fadeOut: 1,
        heat: 2.3,
        cool: 0.78,
        emissive: 9,
        additive: 0.85,
        drag: 2.8,
        buoyancy: 6,
        wind: 0.4,
        spin: 1.1,
        turbulence: 12,
        frames: [0, FRAME_PUFFS],
        erode: 0.75
    },

    // the smoke a detonation leaves hanging in the air
    blastSmoke: {
        ...DEFAULTS,
        life: [5, 9],
        size0: 3.4,
        size1: 18,
        growth: 1.9,
        color0: [0.04, 0.036, 0.033],
        color1: [0.19, 0.18, 0.17],
        alpha: 0.85,
        fadeIn: 0.03,
        fadeOut: 1.1,
        heat: 1.3,
        cool: 0.09,
        emissive: 7,
        additive: 0.6,
        drag: 1.9,
        buoyancy: 2.2,
        wind: 1,
        spin: 0.35,
        turbulence: 6,
        frames: [0, FRAME_PUFFS],
        erode: 0.9
    },

    // the trail of fire and smoke behind a burning piece flung out of a blast
    streamer: {
        ...DEFAULTS,
        life: [1.5, 2.8],
        size0: 0.7,
        size1: 4.4,
        growth: 1.8,
        color0: [0.05, 0.045, 0.04],
        color1: [0.24, 0.23, 0.22],
        alpha: 0.9,
        fadeOut: 1,
        heat: 1.8,
        cool: 0.16,
        emissive: 11,
        additive: 0.9,
        drag: 1.6,
        buoyancy: 1,
        wind: 1,
        spin: 0.9,
        turbulence: 5,
        frames: [0, FRAME_PUFFS],
        erode: 0.95
    },

    // the flames of something burning on the ground
    flame: {
        ...DEFAULTS,
        life: [0.45, 0.95],
        size0: 2.2,
        size1: 3.4,
        color0: [0.04, 0.035, 0.03],
        color1: [0.06, 0.055, 0.05],
        alpha: 0.95,
        fadeIn: 0.12,
        fadeOut: 0.8,
        heat: 1.9,
        cool: 1.5,
        emissive: 7,
        additive: 0.95,
        drag: 0.6,
        buoyancy: 7,
        wind: 1,
        spin: 0.5,
        turbulence: 9,
        frames: [FRAME_FLAMES, FRAME_WISPS - 1],
        erode: 0.7,
        lean: 0.35
    },

    // dust driven out along the ground by a blast
    dust: {
        ...DEFAULTS,
        life: [4, 7],
        size0: 2.6,
        size1: 16,
        growth: 1.9,
        color0: [0.27, 0.225, 0.17],
        color1: [0.44, 0.4, 0.34],
        alpha: 0.6,
        fadeIn: 0.03,
        fadeOut: 1.3,
        drag: 2.1,
        buoyancy: 0.9,
        wind: 1,
        spin: 0.35,
        turbulence: 4,
        frames: [0, FRAME_PUFFS],
        erode: 0.85
    },

    // the dirt thrown up in a fountain, falling back out of its own dust
    dirt: {
        ...DEFAULTS,
        life: [1.8, 3.2],
        size0: 1,
        size1: 5.4,
        growth: 1.2,
        color0: [0.1, 0.08, 0.06],
        color1: [0.27, 0.235, 0.19],
        alpha: 0.95,
        fadeIn: 0.01,
        fadeOut: 0.9,
        drag: 0.5,
        gravity: 13,
        wind: 0.5,
        spin: 0.7,
        frames: [0, FRAME_PUFFS],
        stretch: 0.075,
        erode: 0.95
    },

    // white water thrown up by a ship's bow, falling back into the sea
    spray: {
        ...DEFAULTS,
        life: [1.2, 2],
        size0: 1.4,
        size1: 6,
        growth: 1.8,
        color0: [0.92, 0.94, 0.95],
        color1: [0.86, 0.89, 0.9],
        alpha: 0.4,
        fadeIn: 0.05,
        fadeOut: 1.2,
        drag: 1.4,
        gravity: 5,
        wind: 0.6,
        spin: 0.6,
        frames: [0, FRAME_PUFFS],
        erode: 0.9
    },

    // the column of water something hitting the sea throws up
    water: {
        ...DEFAULTS,
        life: [2, 3.4],
        size0: 0.55,
        size1: 3.4,
        growth: 1.1,
        color0: [0.84, 0.87, 0.89],
        color1: [0.8, 0.83, 0.86],
        alpha: 0.75,
        fadeIn: 0.01,
        fadeOut: 0.9,
        drag: 0.35,
        gravity: 11.5,
        wind: 0.4,
        spin: 0.6,
        frames: [0, FRAME_PUFFS],
        stretch: 0.32,
        erode: 1
    },

    // the mist left hanging where the water fell back
    mist: {
        ...DEFAULTS,
        life: [3, 5.5],
        size0: 3,
        size1: 15,
        growth: 1.7,
        color0: [0.92, 0.94, 0.95],
        color1: [0.86, 0.89, 0.9],
        alpha: 0.4,
        fadeIn: 0.3,
        fadeOut: 1.2,
        drag: 1.8,
        wind: 1,
        spin: 0.3,
        turbulence: 3,
        frames: [0, FRAME_PUFFS],
        erode: 0.9
    },

    // the column of smoke that rises off a wreck for a long while after
    wreckSmoke: {
        ...DEFAULTS,
        life: [9, 14],
        size0: 2.6,
        size1: 32,
        growth: 1.35,
        color0: [0.03, 0.026, 0.024],
        color1: [0.2, 0.19, 0.19],
        alpha: 0.88,
        fadeIn: 0.03,
        fadeOut: 1.2,
        heat: 1.4,
        cool: 0.05,
        emissive: 7,
        additive: 0.7,
        drag: 0.8,
        buoyancy: 5,
        wind: 1.6,
        spin: 0.25,
        turbulence: 5,
        frames: [0, FRAME_PUFFS],
        erode: 0.85
    },

    // white hot sparks flung out of a blast, streaking as they fly and arcing down
    spark: {
        ...GLOW,
        life: [0.6, 1.6],
        size0: 0.3,
        size1: 0.12,
        fadeOut: 0.7,
        cool: 2.4,
        emissive: 34,
        drag: 0.9,
        gravity: 9.8,
        stretch: 0.05,
        collide: true
    },

    // embers left glowing in the air, drifting about on it
    ember: {
        ...GLOW,
        life: [1.4, 4],
        size0: 0.2,
        size1: 0.08,
        fadeOut: 0.6,
        cool: 1.25,
        emissive: 20,
        drag: 1.3,
        gravity: 2.5,
        wind: 1,
        turbulence: 26,
        stretch: 0.03
    },

    // the tracers of the missile defense gun, streaking straight out
    tracer: {
        ...GLOW,
        life: [0.35, 0.45],
        size0: 0.16,
        size1: 0.12,
        color0: [1, 0.75, 0.35],
        color1: [1, 0.6, 0.25],
        fadeOut: 0.5,
        emissive: 14,
        stretch: 0.02
    },

    // tumbling chunks of the airframe
    debris: {
        ...DEFAULTS,
        life: [2.5, 4.5],
        size0: 0.55,
        size1: 0.55,
        color0: [0.05, 0.05, 0.05],
        color1: [0.03, 0.03, 0.03],
        fadeOut: 0.15,
        heat: 0.8,
        cool: 0.3,
        emissive: 5,
        drag: 0.25,
        gravity: 9.8,
        spin: 9,
        frames: [FRAME_DEBRIS, FRAME_DEBRIS],
        collide: true
    },

    // the flash of a detonation, gone in a few frames
    flash: {
        ...GLOW,
        life: [0.1, 0.14],
        size0: 10,
        size1: 22,
        growth: 2,
        color0: [1, 0.8, 0.55],
        color1: [1, 0.72, 0.42],
        fadeOut: 1.5,
        cool: 2,
        emissive: 11
    },

    // the light of it on the air around, wider and longer
    bloom: {
        ...GLOW,
        life: [0.35, 0.5],
        size0: 26,
        size1: 34,
        color0: [1, 0.5, 0.18],
        color1: [1, 0.3, 0.08],
        alpha: 0.5,
        fadeOut: 2,
        emissive: 1.1
    },

    // the shock wave, racing out as a thin shell of squeezed air
    shock: {
        ...GLOW,
        life: [0.3, 0.38],
        size0: 6,
        size1: 78,
        growth: 1.7,
        color0: [0.8, 0.86, 1],
        color1: [0.8, 0.86, 1],
        alpha: 0.26,
        fadeOut: 1.4,
        emissive: 0.9,
        frames: [FRAME_RING, FRAME_RING]
    },

    // the thin white smoke a flare leaves behind
    flareSmoke: {
        ...DEFAULTS,
        life: [1.8, 3],
        size0: 0.5,
        size1: 3.6,
        growth: 2,
        color0: [0.88, 0.88, 0.88],
        color1: [0.72, 0.72, 0.74],
        alpha: 0.6,
        fadeIn: 0.01,
        fadeOut: 1.2,
        heat: 1.4,
        cool: 0.06,
        emissive: 8,
        additive: 0.8,
        drag: 1,
        buoyancy: 0.4,
        wind: 1,
        spin: 0.6,
        turbulence: 4,
        frames: [0, FRAME_PUFFS],
        erode: 0.9
    },

    // the shreds of cloud the air over the wings condenses into in a hard turn
    vapor: {
        ...DEFAULTS,
        life: [0.09, 0.16],
        size0: 1.6,
        size1: 2.6,
        color0: [0.95, 0.96, 0.98],
        color1: [0.95, 0.96, 0.98],
        alpha: 0.34,
        fadeIn: 0.3,
        fadeOut: 1,
        frames: [FRAME_WISPS, FRAME_WISPS],
        stretch: 0.012,
        erode: 0.5
    },

    // a shred of a cloud, rushing past while flying through it
    shred: {
        ...DEFAULTS,
        life: [0.9, 1.3],
        size0: 26,
        size1: 32,
        color0: [0.82, 0.84, 0.87],
        color1: [0.82, 0.84, 0.87],
        alpha: 0.1,
        fadeIn: 0.45,
        fadeOut: 0.8,
        frames: [0, FRAME_PUFFS],
        erode: 0.1
    },

    // the glow of the navigation lights, drawn for one frame
    navRed: {
        ...GLOW,
        life: [0, 0],
        size0: 0.3,
        size1: 0.3,
        color0: [1, 0.06, 0.03],
        color1: [1, 0.06, 0.03],
        alpha: 0.6,
        fadeOut: 0,
        emissive: 4
    },

    navGreen: {
        ...GLOW,
        life: [0, 0],
        size0: 0.3,
        size1: 0.3,
        color0: [0.05, 1, 0.25],
        color1: [0.05, 1, 0.25],
        alpha: 0.6,
        fadeOut: 0,
        emissive: 4
    },

    // a billboard drawn for exactly one frame, such as the glow in a jet nozzle
    glow: {
        ...GLOW,
        life: [0, 0],
        size0: 1,
        size1: 1,
        fadeOut: 0,
        emissive: 12
    }
};

const PRESET_LIST = Object.values(PRESETS);
PRESET_LIST.forEach((preset, index) => {
    preset.index = index;
});

// four vec4 per particle - position and size, albedo and opacity, rotation / frame / heat / emissive,
// and the streak vector with the additive amount
const FLOATS_PER_PARTICLE = 16;

// the swirling of the air, a grid of pushes which repeats
const SWIRL_CELLS = 16;
const SWIRL_CELL_SIZE = 5;

/**
 * Creates the swirling of the air - the curl of a smooth random field, which goes round in eddies and never
 * bunches the smoke up.
 *
 * @returns {Float32Array} The push in each cell of the grid, of about one.
 */
const createSwirl = () => {
    const n = SWIRL_CELLS;
    const mask = n - 1;
    const at = (x, y, z) => ((z & mask) * n + (y & mask)) * n + (x & mask);

    // three random fields, blurred
    const fields = [0, 1, 2].map(() => {
        let field = new Float32Array(n * n * n).map(() => Math.random() * 2 - 1);
        for (let pass = 0; pass < 2; pass++) {
            const from = field;
            field = new Float32Array(from.length);
            for (let z = 0; z < n; z++) {
                for (let y = 0; y < n; y++) {
                    for (let x = 0; x < n; x++) {
                        let sum = from[at(x, y, z)] * 2;
                        sum += from[at(x + 1, y, z)] + from[at(x - 1, y, z)];
                        sum += from[at(x, y + 1, z)] + from[at(x, y - 1, z)];
                        sum += from[at(x, y, z + 1)] + from[at(x, y, z - 1)];
                        field[at(x, y, z)] = sum / 8;
                    }
                }
            }
        }
        return field;
    });

    const [a, b, c] = fields;
    const swirl = new Float32Array(n * n * n * 3);
    let total = 0;
    for (let z = 0; z < n; z++) {
        for (let y = 0; y < n; y++) {
            for (let x = 0; x < n; x++) {
                const o = at(x, y, z) * 3;
                const slope = (field, dx, dy, dz) =>
                    field[at(x + dx, y + dy, z + dz)] - field[at(x - dx, y - dy, z - dz)];
                swirl[o] = slope(c, 0, 1, 0) - slope(b, 0, 0, 1);
                swirl[o + 1] = slope(a, 0, 0, 1) - slope(c, 1, 0, 0);
                swirl[o + 2] = slope(b, 1, 0, 0) - slope(a, 0, 1, 0);
                total += Math.hypot(swirl[o], swirl[o + 1], swirl[o + 2]);
            }
        }
    }
    const scale = (n * n * n) / total;
    return swirl.map((value) => value * scale);
};

/**
 * Finds the cell of the grid of {@link createSwirl} a point is in.
 *
 * @param {number} x - The x coordinate.
 * @param {number} y - The y coordinate.
 * @param {number} z - The z coordinate.
 * @returns {number} Where the push of the cell starts.
 */
const swirlCell = (x, y, z) => {
    const mask = SWIRL_CELLS - 1;
    const cx = Math.floor(x / SWIRL_CELL_SIZE) & mask;
    const cy = Math.floor(y / SWIRL_CELL_SIZE) & mask;
    const cz = Math.floor(z / SWIRL_CELL_SIZE) & mask;
    return ((cz * SWIRL_CELLS + cy) * SWIRL_CELLS + cx) * 3;
};

/**
 * The shared pool of smoke and fire particles, drawn in one instanced, depth sorted draw call.
 */
class ParticleSystem {
    /**
     * @param {AppBase} app - The application.
     * @param {number} capacity - The most particles that can be alive at once.
     * @param {(x: number, z: number) => number} groundHeight - The height of the ground.
     * @param {Texture} noise - The volume of noise.
     */
    constructor(app, capacity, groundHeight, noise) {
        const device = app.graphicsDevice;
        this.capacity = capacity;
        this.groundHeight = groundHeight;
        this.count = 0;

        // the wind that carries all smoke along, which is what makes trails drift and lean
        this.wind = new Vec3(3, 0, 1);

        // the state of every live particle, packed so the live ones are always the first `count`
        this.px = new Float32Array(capacity);
        this.py = new Float32Array(capacity);
        this.pz = new Float32Array(capacity);
        this.vx = new Float32Array(capacity);
        this.vy = new Float32Array(capacity);
        this.vz = new Float32Array(capacity);
        this.age = new Float32Array(capacity);
        this.life = new Float32Array(capacity);
        this.rotation = new Float32Array(capacity);
        this.spin = new Float32Array(capacity);
        this.scale = new Float32Array(capacity);
        this.opacity = new Float32Array(capacity);
        this.frame = new Float32Array(capacity);
        this.preset = new Uint8Array(capacity);

        // the per frame view of the particles, as rendered
        this.size = new Float32Array(capacity);
        this.keys = new Uint32Array(capacity);
        this.instanceData = new Float32Array(capacity * FLOATS_PER_PARTICLE);

        const format = new VertexFormat(device, [
            { semantic: SEMANTIC_ATTR10, components: 4, type: TYPE_FLOAT32 },
            { semantic: SEMANTIC_ATTR11, components: 4, type: TYPE_FLOAT32 },
            { semantic: SEMANTIC_ATTR12, components: 4, type: TYPE_FLOAT32 },
            { semantic: SEMANTIC_ATTR13, components: 4, type: TYPE_FLOAT32 }
        ]);
        this.instanceBuffer = new VertexBuffer(device, format, capacity, {
            usage: BUFFER_DYNAMIC,
            data: this.instanceData
        });

        const quad = new Mesh(device);
        quad.setPositions(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]));
        quad.setIndices([0, 1, 2, 0, 2, 3]);
        quad.update(PRIMITIVE_TRIANGLES);

        this.swirl = createSwirl();

        const material = new ShaderMaterial({
            uniqueName: 'SplashOneParticles',
            vertexGLSL: particleVertexGLSL,
            fragmentGLSL: particleFragmentGLSL,
            vertexWGSL: particleVertexWGSL,
            fragmentWGSL: particleFragmentWGSL,
            attributes: {
                vertex_position: SEMANTIC_POSITION,
                aPosSize: SEMANTIC_ATTR10,
                aColor: SEMANTIC_ATTR11,
                aParams: SEMANTIC_ATTR12,
                aStretch: SEMANTIC_ATTR13
            }
        });
        material.blendType = BLEND_PREMULTIPLIED;
        material.depthWrite = false;
        material.cull = CULLFACE_NONE;
        const [front, back] = createSmokeAtlas(device, noise);
        material.setParameter('uAtlas', front);
        material.setParameter('uAtlasBack', back);
        material.update();
        this.material = material;

        this.meshInstance = new MeshInstance(quad, material);
        this.meshInstance.setInstancing(this.instanceBuffer);
        this.meshInstance.instancingCount = 0;
        this.meshInstance.cull = false;

        this.entity = new Entity('Particles');
        this.entity.addComponent('render', {
            meshInstances: [this.meshInstance],
            castShadows: false,
            receiveShadows: false
        });
        app.root.addChild(this.entity);
    }

    /**
     * Spawns a particle.
     *
     * @param {ParticlePreset} preset - What kind of particle it is.
     * @param {number} x - The x coordinate.
     * @param {number} y - The y coordinate.
     * @param {number} z - The z coordinate.
     * @param {number} vx - The x velocity.
     * @param {number} vy - The y velocity.
     * @param {number} vz - The z velocity.
     * @param {number} [scale] - A scale applied to its size.
     * @param {number} [opacity] - A scale applied to its opacity.
     * @param {number} [lifeScale] - A scale applied to its lifetime.
     */
    spawn(preset, x, y, z, vx, vy, vz, scale = 1, opacity = 1, lifeScale = 1) {
        if (this.count >= this.capacity) {
            return;
        }
        const i = this.count++;
        this.px[i] = x;
        this.py[i] = y;
        this.pz[i] = z;
        this.vx[i] = vx;
        this.vy[i] = vy;
        this.vz[i] = vz;
        this.age[i] = 0;
        this.life[i] = math.lerp(preset.life[0], preset.life[1], Math.random()) * lifeScale;
        this.rotation[i] = (Math.random() * 2 - 1) * preset.lean;
        this.spin[i] = (Math.random() * 2 - 1) * preset.spin;
        this.scale[i] = scale;
        this.opacity[i] = opacity;
        this.frame[i] = preset.frames[0] + Math.floor(Math.random() * (preset.frames[1] - preset.frames[0] + 0.999));
        this.preset[i] = preset.index ?? 0;
    }

    /**
     * Removes every particle.
     */
    clear() {
        this.count = 0;
    }

    /**
     * Moves a particle into the slot of a dead one, keeping the live particles packed.
     *
     * @param {number} from - The slot to move.
     * @param {number} to - The slot to move it to.
     * @private
     */
    _move(from, to) {
        this.px[to] = this.px[from];
        this.py[to] = this.py[from];
        this.pz[to] = this.pz[from];
        this.vx[to] = this.vx[from];
        this.vy[to] = this.vy[from];
        this.vz[to] = this.vz[from];
        this.age[to] = this.age[from];
        this.life[to] = this.life[from];
        this.rotation[to] = this.rotation[from];
        this.spin[to] = this.spin[from];
        this.scale[to] = this.scale[from];
        this.opacity[to] = this.opacity[from];
        this.frame[to] = this.frame[from];
        this.preset[to] = this.preset[from];
    }

    /**
     * Simulates the particles, sorts them back to front and uploads them for rendering.
     *
     * @param {number} dt - The time step.
     * @param {Vec3} cameraPosition - The position of the camera.
     * @param {Vec3} cameraForward - The direction the camera looks in.
     */
    update(dt, cameraPosition, cameraForward) {
        const { px, py, pz, vx, vy, vz, age, life, size, keys } = this;
        const windX = this.wind.x * dt;
        const windY = this.wind.y * dt;
        const windZ = this.wind.z * dt;
        const groundHeight = this.groundHeight;
        const swirl = this.swirl;

        let i = 0;
        while (i < this.count) {
            // retired after being drawn at the very end of its life, so even a particle meant to
            // last a single frame is seen once
            if (age[i] >= life[i] && age[i] > 0) {
                this.count--;
                if (i !== this.count) {
                    this._move(this.count, i);
                }
                continue;
            }

            const preset = PRESET_LIST[this.preset[i]];
            age[i] += dt;

            const drag = Math.exp(-preset.drag * dt);
            vx[i] *= drag;
            vy[i] = vy[i] * drag + (preset.buoyancy - preset.gravity) * dt;
            vz[i] *= drag;

            // the air swirls, which curls the smoke as it spreads
            if (preset.turbulence > 0) {
                const push = preset.turbulence * dt;
                const o = swirlCell(px[i], py[i], pz[i]);
                vx[i] += swirl[o] * push;
                vy[i] += swirl[o + 1] * push;
                vz[i] += swirl[o + 2] * push;
            }

            px[i] += vx[i] * dt + windX * preset.wind;
            py[i] += vy[i] * dt + windY * preset.wind;
            pz[i] += vz[i] * dt + windZ * preset.wind;

            if (preset.collide) {
                const ground = groundHeight(px[i], pz[i]);
                if (py[i] < ground) {
                    py[i] = ground;
                    vy[i] = Math.abs(vy[i]) * 0.3;
                    vx[i] *= 0.5;
                    vz[i] *= 0.5;
                    this.spin[i] *= 0.5;
                }
            }

            this.rotation[i] += this.spin[i] * dt;
            i++;
        }

        // sort far to near, packing the quantized depth and the slot into one key so the typed
        // array sorts natively, without a comparison callback
        const count = this.count;
        const fx = cameraForward.x;
        const fy = cameraForward.y;
        const fz = cameraForward.z;
        const cx = cameraPosition.x;
        const cy = cameraPosition.y;
        const cz = cameraPosition.z;
        for (let p = 0; p < count; p++) {
            const depth = (px[p] - cx) * fx + (py[p] - cy) * fy + (pz[p] - cz) * fz;
            const quantized = math.clamp(Math.floor(depth * 4) + 4096, 0, 65535);
            keys[p] = (((65535 - quantized) << 16) | p) >>> 0;
        }
        const sorted = keys.subarray(0, count);
        sorted.sort();

        const data = this.instanceData;
        for (let s = 0; s < count; s++) {
            const p = sorted[s] & 0xffff;
            const preset = PRESET_LIST[this.preset[p]];
            const t = life[p] > 0 ? Math.min(age[p] / life[p], 1) : 0;

            const grown = 1 - Math.pow(1 - t, preset.growth);
            size[p] = math.lerp(preset.size0, preset.size1, grown) * this.scale[p];

            const fadeIn = preset.fadeIn > 0 ? Math.min(t / preset.fadeIn, 1) : 1;
            const fadeOut = preset.fadeOut > 0 ? Math.pow(1 - t, preset.fadeOut) : 1;
            const alpha = preset.alpha * fadeIn * fadeOut * this.opacity[p];

            const heat = preset.heat * Math.max(0, 1 - t / preset.cool);

            const o = s * FLOATS_PER_PARTICLE;
            data[o] = px[p];
            data[o + 1] = py[p];
            data[o + 2] = pz[p];
            data[o + 3] = size[p];
            data[o + 4] = math.lerp(preset.color0[0], preset.color1[0], t);
            data[o + 5] = math.lerp(preset.color0[1], preset.color1[1], t);
            data[o + 6] = math.lerp(preset.color0[2], preset.color1[2], t);
            data[o + 7] = alpha;
            data[o + 8] = this.rotation[p];
            data[o + 9] = this.frame[p] + Math.min(preset.erode * t * Math.sqrt(t), 1) * 0.99;
            data[o + 10] = heat;
            data[o + 11] = preset.emissive;

            // streaks trail behind the way they came
            const stretch = preset.stretch;
            data[o + 12] = -vx[p] * stretch;
            data[o + 13] = -vy[p] * stretch;
            data[o + 14] = -vz[p] * stretch;
            data[o + 15] = preset.additive;
        }

        if (count > 0) {
            this.instanceBuffer.unlock(0, count * FLOATS_PER_PARTICLE * 4);
        }
        this.meshInstance.instancingCount = count;
        this.meshInstance.visible = count > 0;
    }
}

// --------------------------------------------------------------------------------------------
// wakes

// The foam of a wake on the water, lit like the foam of the water itself. Each vertex carries how far
// across its strip it is, its opacity, and which kind of strip it is - the churned water behind the
// stern, or an arm of the bow wave. The foam is clumped by noise in world space, so it stays put on
// the water as the ship sails on, and the strips are lifted off the water a little more with distance,
// where the depth buffer can no longer tell them apart.
const wakeVertexGLSL = /* glsl */ `
    attribute vec3 vertex_position;
    attribute vec4 aData;

    uniform mat4 matrix_viewProjection;
    uniform vec3 view_position;

    varying vec4 vData;
    varying vec3 vWorldPos;

    void main(void) {
        vec3 p = vertex_position;
        p.y += 0.25 + distance(view_position, p) * 0.0004;
        gl_Position = matrix_viewProjection * vec4(p, 1.0);
        vData = aData;
        vWorldPos = p;
    }
`;

const wakeFragmentGLSL = /* glsl */ `
    #include "gammaPS"

    ${atmosphereChunks.glsl}

    uniform vec3 view_position;
    uniform vec3 uSunDir;
    uniform vec3 uSunColor;
    uniform vec3 uSkyColor;

    varying vec4 vData;
    varying vec3 vWorldPos;

    float wakeHash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
    }

    float wakeNoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        float a = wakeHash(i);
        float b = wakeHash(i + vec2(1.0, 0.0));
        float c = wakeHash(i + vec2(0.0, 1.0));
        float d = wakeHash(i + vec2(1.0, 1.0));
        return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
    }

    void main(void) {
        vec2 p = vWorldPos.xz;
        float n = wakeNoise(p * 0.3) * 0.55 + wakeNoise(p * 1.1 + 7.3) * 0.3 + wakeNoise(p * 3.7 - 2.1) * 0.15;
        float across = abs(vData.x);
        float body = 1.0 - across;
        // the foam thins out into patches as it ages
        float age = vData.w;
        float foam = vData.z < 0.5 ?
            smoothstep(0.3 + age * 0.3, 0.72 + age * 0.15, n + body * 0.45 - 0.15) * smoothstep(0.0, 0.35, body) :
            smoothstep(0.42 + age * 0.25, 0.68 + age * 0.15, n + body * 0.45 - 0.2) * body;
        float alpha = foam * vData.y;
        float sunUp = max(uSunDir.y, 0.0);
        vec3 color = (uSkyColor + uSunColor * sunUp) * 0.75;
        color = atmosphereApply(color, view_position, vWorldPos, 1.0);
        gl_FragColor = vec4(gammaCorrectOutput(color), alpha);
    }
`;

const wakeVertexWGSL = /* wgsl */ `
    attribute vertex_position: vec3f;
    attribute aData: vec4f;

    uniform matrix_viewProjection: mat4x4f;
    uniform view_position: vec3f;

    varying vData: vec4f;
    varying vWorldPos: vec3f;

    @vertex
    fn vertexMain(input: VertexInput) -> VertexOutput {
        var output: VertexOutput;
        var p = input.vertex_position;
        p.y = p.y + 0.25 + distance(uniform.view_position, p) * 0.0004;
        output.position = uniform.matrix_viewProjection * vec4f(p, 1.0);
        output.vData = input.aData;
        output.vWorldPos = p;
        return output;
    }
`;

const wakeFragmentWGSL = /* wgsl */ `
    #include "gammaPS"

    ${atmosphereChunks.wgsl}

    uniform view_position: vec3f;
    uniform uSunDir: vec3f;
    uniform uSunColor: vec3f;
    uniform uSkyColor: vec3f;

    varying vData: vec4f;
    varying vWorldPos: vec3f;

    fn wakeHash(p: vec2f) -> f32 {
        return fract(sin(dot(p, vec2f(127.1, 311.7))) * 43758.5453);
    }

    fn wakeNoise(p: vec2f) -> f32 {
        let i = floor(p);
        var f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        let a = wakeHash(i);
        let b = wakeHash(i + vec2f(1.0, 0.0));
        let c = wakeHash(i + vec2f(0.0, 1.0));
        let d = wakeHash(i + vec2f(1.0, 1.0));
        return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
    }

    @fragment
    fn fragmentMain(input: FragmentInput) -> FragmentOutput {
        var output: FragmentOutput;
        let p = input.vWorldPos.xz;
        let n = wakeNoise(p * 0.3) * 0.55 + wakeNoise(p * 1.1 + 7.3) * 0.3 + wakeNoise(p * 3.7 - 2.1) * 0.15;
        let across = abs(input.vData.x);
        let body = 1.0 - across;
        // the foam thins out into patches as it ages
        let age = input.vData.w;
        var foam: f32;
        if (input.vData.z < 0.5) {
            foam = smoothstep(0.3 + age * 0.3, 0.72 + age * 0.15, n + body * 0.45 - 0.15) * smoothstep(0.0, 0.35, body);
        } else {
            foam = smoothstep(0.42 + age * 0.25, 0.68 + age * 0.15, n + body * 0.45 - 0.2) * body;
        }
        let alpha = foam * input.vData.y;
        let sunUp = max(uniform.uSunDir.y, 0.0);
        var color = (uniform.uSkyColor + uniform.uSunColor * sunUp) * 0.75;
        color = atmosphereApply(color, uniform.view_position, input.vWorldPos, 1.0);
        output.color = vec4f(gammaCorrectOutput(color), alpha);
        return output;
    }
`;

// the floats stored for each point of a wake - x, z, the direction across the path, the distance sailed
// when it was laid, the time it was laid, and the speed of the ship then
const WAKE_POINT_FLOATS = 7;

// the angle the arms of a bow wave spread at, whatever the speed - the Kelvin angle
const KELVIN_SPREAD = Math.tan(19.47 * math.DEG_TO_RAD);

/**
 * The wake of a ship - a history of where its bow has been, from which the wake is drawn: the churned
 * water behind the stern, widening and fading as it falls behind, and the two arms of the bow wave
 * spreading out from the bow.
 */
export class Wake {
    /**
     * @param {number} capacity - The most points it keeps.
     * @param {number} length - The length of the ship.
     * @param {number} beam - The width of the ship.
     */
    constructor(capacity, length, beam) {
        this.capacity = capacity;
        this.length = length;
        this.beam = beam;
        this.points = new Float32Array(capacity * WAKE_POINT_FLOATS);
        this.count = 0;
        this.head = 0;
        this.distance = 0;
        this.lastX = 0;
        this.lastZ = 0;
        this.started = false;
    }

    /**
     * Moves the wake on with the ship.
     *
     * @param {number} x - The x of the bow.
     * @param {number} z - The z of the bow.
     * @param {number} dirX - The x of the direction the ship sails in.
     * @param {number} dirZ - The z of the direction the ship sails in.
     * @param {number} speed - How fast it sails.
     * @param {number} time - The current time.
     */
    update(x, z, dirX, dirZ, speed, time) {
        if (!this.started) {
            this.started = true;
            this.lastX = x;
            this.lastZ = z;
        }
        const moved = Math.hypot(x - this.lastX, z - this.lastZ);
        if (moved < 4 && this.count > 0) {
            return;
        }
        this.distance += moved;
        this.lastX = x;
        this.lastZ = z;
        const o = this.head * WAKE_POINT_FLOATS;
        const points = this.points;
        points[o] = x;
        points[o + 1] = z;
        points[o + 2] = -dirZ;
        points[o + 3] = dirX;
        points[o + 4] = this.distance;
        points[o + 5] = time;
        points[o + 6] = speed;
        this.head = (this.head + 1) % this.capacity;
        this.count = Math.min(this.count + 1, this.capacity);
    }

    /**
     * Clears the wake.
     */
    reset() {
        this.count = 0;
        this.head = 0;
        this.distance = 0;
        this.started = false;
    }
}

// the strips of a wake - the churned water, and the two arms of the bow wave
const WAKE_STRIPS = 3;

/**
 * Draws every wake in one dynamic mesh, on the water's own layer, just after the water.
 */
class WakeRenderer {
    /**
     * @param {AppBase} app - The application.
     * @param {Layer} layer - The layer the water is drawn in.
     * @param {number} maxWakes - The most wakes.
     * @param {number} maxPoints - The most points a wake keeps.
     */
    constructor(app, layer, maxWakes, maxPoints) {
        const device = app.graphicsDevice;
        this.maxWakes = maxWakes;
        this.maxPoints = maxPoints;

        // how long the churned water and the arms of the bow wave last, in seconds
        this.trailLife = 70;
        this.armLife = 32;

        /** @type {Wake[]} */
        this.wakes = [];

        const strips = maxWakes * WAKE_STRIPS;
        const maxVertices = strips * maxPoints * 2;
        this.vertexData = new Float32Array(maxVertices * 7);
        const format = new VertexFormat(device, [
            { semantic: SEMANTIC_POSITION, components: 3, type: TYPE_FLOAT32 },
            { semantic: SEMANTIC_ATTR10, components: 4, type: TYPE_FLOAT32 }
        ]);
        this.vertexBuffer = new VertexBuffer(device, format, maxVertices, {
            usage: BUFFER_DYNAMIC,
            data: this.vertexData
        });
        const indices = new Uint32Array(strips * (maxPoints - 1) * 6);
        let index = 0;
        for (let r = 0; r < strips; r++) {
            for (let k = 0; k < maxPoints - 1; k++) {
                const v = (r * maxPoints + k) * 2;
                indices[index++] = v;
                indices[index++] = v + 1;
                indices[index++] = v + 2;
                indices[index++] = v + 1;
                indices[index++] = v + 3;
                indices[index++] = v + 2;
            }
        }
        this.indexBuffer = new IndexBuffer(device, INDEXFORMAT_UINT32, indices.length, BUFFER_STATIC, indices);

        const mesh = new Mesh(device);
        mesh.vertexBuffer = this.vertexBuffer;
        mesh.indexBuffer[0] = this.indexBuffer;
        mesh.primitive[0].type = PRIMITIVE_TRIANGLES;
        mesh.primitive[0].base = 0;
        mesh.primitive[0].count = 0;
        mesh.primitive[0].indexed = true;
        this.mesh = mesh;

        const material = new ShaderMaterial({
            uniqueName: 'SplashOneWakes',
            vertexGLSL: wakeVertexGLSL,
            fragmentGLSL: wakeFragmentGLSL,
            vertexWGSL: wakeVertexWGSL,
            fragmentWGSL: wakeFragmentWGSL,
            attributes: {
                vertex_position: SEMANTIC_POSITION,
                aData: SEMANTIC_ATTR10
            }
        });
        material.blendType = BLEND_NORMAL;
        material.depthWrite = false;
        material.cull = CULLFACE_NONE;
        material.update();
        this.material = material;

        // drawn after the water, which is drawn first in the layer
        this.meshInstance = new MeshInstance(mesh, material);
        this.meshInstance.cull = false;
        this.meshInstance.drawOrder = 1;

        this.entity = new Entity('Wakes');
        this.entity.addComponent('render', {
            meshInstances: [this.meshInstance],
            layers: [layer.id],
            castShadows: false,
            receiveShadows: false
        });
        app.root.addChild(this.entity);
    }

    /**
     * Creates a wake.
     *
     * @param {number} length - The length of the ship.
     * @param {number} beam - The width of the ship.
     * @returns {Wake} The wake.
     */
    create(length, beam) {
        const wake = new Wake(this.maxPoints, length, beam);
        if (this.wakes.length < this.maxWakes) {
            this.wakes.push(wake);
        }
        return wake;
    }

    /**
     * Removes a wake.
     *
     * @param {Wake} wake - The wake.
     */
    remove(wake) {
        const index = this.wakes.indexOf(wake);
        if (index !== -1) {
            this.wakes.splice(index, 1);
        }
    }

    /**
     * Rebuilds the strips.
     *
     * @param {number} time - The current time.
     */
    update(time) {
        const data = this.vertexData;
        const maxPoints = this.maxPoints;
        let strip = 0;
        let used = 0;

        /**
         * Writes a vertex.
         *
         * @param {number} v - The vertex.
         * @param {number} x - The x coordinate.
         * @param {number} z - The z coordinate.
         * @param {number} across - Where across its strip it is, -1 to 1.
         * @param {number} alpha - Its opacity.
         * @param {number} kind - The kind of strip.
         * @param {number} age - How old it is, as a fraction of the strip's life.
         */
        const vertex = (v, x, z, across, alpha, kind, age) => {
            const o = v * 7;
            data[o] = x;
            data[o + 1] = 0;
            data[o + 2] = z;
            data[o + 3] = across;
            data[o + 4] = alpha;
            data[o + 5] = kind;
            data[o + 6] = age;
        };

        for (let w = 0; w < this.wakes.length; w++) {
            const wake = this.wakes[w];
            const { points, capacity, count, length, beam } = wake;
            for (let s = 0; s < WAKE_STRIPS; s++) {
                const base = strip * maxPoints;
                let written = 0;
                for (let k = 0; k < count; k++) {
                    const o = ((wake.head - count + k + capacity) % capacity) * WAKE_POINT_FLOATS;
                    const x = points[o];
                    const z = points[o + 1];
                    const sx = points[o + 2];
                    const sz = points[o + 3];
                    const behind = wake.distance - points[o + 4];
                    const age = time - points[o + 5];
                    const strength = math.clamp(points[o + 6] / 12, 0, 1);
                    const v = (base + written) * 2;
                    if (s === 0) {
                        // the churned water, from the stern back, spreading slowly
                        const half = beam * 0.5 + Math.max(behind - length, 0) * 0.05 + age * 0.12;
                        const life = Math.min(age / this.trailLife, 1);
                        const alpha =
                            strength * 0.85 * math.smoothstep(length * 0.8, length * 1.02, behind) * (1 - life);
                        vertex(v, x - sx * half, z - sz * half, -1, alpha, 0, life);
                        vertex(v + 1, x + sx * half, z + sz * half, 1, alpha, 0, life);
                    } else {
                        // an arm of the bow wave, along the hull and then out at the Kelvin angle
                        const side = s === 1 ? -1 : 1;
                        const offset = Math.max(behind * KELVIN_SPREAD, Math.min(behind * 0.55, beam * 0.5)) + 0.5;
                        const half = 1.6 + behind * 0.015 + age * 0.08;
                        const life = Math.min(age / this.armLife, 1);
                        const alpha = strength * 0.55 * math.smoothstep(2, 14, behind) * (1 - life) * (1 - life);
                        const cx = x + sx * side * offset;
                        const cz = z + sz * side * offset;
                        vertex(v, cx - sx * half, cz - sz * half, -1, alpha, 1, life);
                        vertex(v + 1, cx + sx * half, cz + sz * half, 1, alpha, 1, life);
                    }
                    written++;
                }
                // the unused tail collapsed onto the last point, drawing nothing
                const last = written > 0 ? (base + written - 1) * 2 : -1;
                for (let k = written; k < maxPoints; k++) {
                    const v = (base + k) * 2;
                    for (let c = 0; c < 14; c++) {
                        data[v * 7 + c] = last >= 0 ? data[last * 7 + (c % 7)] : 0;
                    }
                    data[v * 7 + 4] = 0;
                    data[v * 7 + 11] = 0;
                }
                strip++;
                used = strip * maxPoints * 2;
            }
        }
        if (used > 0) {
            this.vertexBuffer.unlock(0, used * 7 * 4);
        }
        this.mesh.primitive[0].count = strip * (maxPoints - 1) * 6;
        this.meshInstance.visible = strip > 0;
    }
}

// --------------------------------------------------------------------------------------------
// the effects

/**
 * The state of something leaving a trail of particles behind it, so that they are laid evenly
 * along its path whatever the frame rate and however fast it moves.
 */
export class TrailState {
    hasLast = false;

    lastX = 0;

    lastY = 0;

    lastZ = 0;

    // how far along the path the next particle is due
    carry = 0;

    reset() {
        this.hasLast = false;
        this.carry = 0;
    }
}

/**
 * A burning piece flung out of a blast.
 *
 * @typedef {object} Streamer
 * @property {Vec3} position - Where it is.
 * @property {Vec3} velocity - How it moves.
 * @property {number} age - How long it has burned, in seconds.
 * @property {number} life - How long it burns for.
 * @property {number} scale - Its size.
 * @property {TrailState} trail - The trail it drags.
 */

// the most burning pieces in the air at once
const MAX_STREAMERS = 90;

const _tmp = new Vec3();
const _lobe = new Vec3();

/**
 * Creates the space a jet of burning gas is drawn in - a closed cylinder with a radius of one, along the first
 * meter of the z axis.
 *
 * @param {AppBase} app - The application.
 * @returns {Mesh} The mesh.
 */
const createFlameMesh = (app) => {
    const segments = 16;

    // a little wider, so that its flat sides stay outside of the circle
    const radius = 1 / Math.cos(Math.PI / segments);
    const positions = [0, 0, 0, 0, 0, 1];
    const indices = [];
    for (let i = 0; i < segments; i++) {
        const angle = (i / segments) * Math.PI * 2;
        const x = Math.cos(angle) * radius;
        const y = Math.sin(angle) * radius;
        positions.push(x, y, 0, x, y, 1);
        const a = 2 + i * 2;
        const b = 2 + ((i + 1) % segments) * 2;
        indices.push(a, b, a + 1, b, b + 1, a + 1, 0, b, a, 1, a + 1, b + 1);
    }
    const mesh = new Mesh(app.graphicsDevice);
    mesh.setPositions(positions);
    mesh.setIndices(indices);
    mesh.update(PRIMITIVE_TRIANGLES);
    return mesh;
};

/**
 * A uniformly distributed random direction.
 *
 * @param {Vec3} out - Receives the direction.
 * @returns {Vec3} The direction.
 */
export const randomDirection = (out) => {
    const y = Math.random() * 2 - 1;
    const angle = Math.random() * Math.PI * 2;
    const r = Math.sqrt(1 - y * y);
    return out.set(Math.cos(angle) * r, y, Math.sin(angle) * r);
};

/**
 * Smoke, fire, flashes and trails, and the lights that go with them.
 */
export class Effects {
    /**
     * @param {AppBase} app - The application.
     * @param {(x: number, z: number) => number} groundHeight - The height of the ground.
     * @param {Layer} waterLayer - The layer the water is drawn in, which the wakes are drawn in too.
     * @param {Texture} noise - The volume of noise the smoke is made of.
     */
    constructor(app, groundHeight, waterLayer, noise) {
        this.app = app;
        this.groundHeight = groundHeight;
        this.particles = new ParticleSystem(app, 24000, groundHeight, noise);
        this.trails = new TrailRenderer(app, noise);
        this.wakes = new WakeRenderer(app, waterLayer, 8, 240);
        this.time = 0;

        // the lighting the smoke picks up, refreshed from the sky every frame
        // how much the brightness of fire is held back - below one at night, when the exposure is high
        this.emissiveScale = 1;
        this.particles.material.setParameter('uEmissiveScale', 1);

        this.sunDir = new Vec3(0, 1, 0);
        this.sunColor = new Color(1, 1, 1);
        this.skyColor = new Color(0.4, 0.5, 0.7);
        this.groundColor = new Color(0.15, 0.15, 0.12);

        // a few omni lights, borrowed by detonations to light up their surroundings
        this.lights = [];
        for (let i = 0; i < 8; i++) {
            const entity = new Entity('BlastLight');
            entity.addComponent('light', {
                type: 'omni',
                color: new Color(1, 0.55, 0.25),
                intensity: 0,
                range: 100,
                falloffMode: LIGHTFALLOFF_INVERSESQUARED,
                castShadows: false
            });
            entity.enabled = false;
            app.root.addChild(entity);
            this.lights.push({ entity, age: 0, duration: 1, intensity: 0, range: 0 });
        }

        /**
         * The shader parameters of every flame, its full length and its phase.
         *
         * @type {Map<Entity, { params: Float32Array, length: number, phase: number }>}
         */
        this.flames = new Map();

        // the afterburner material, shared by every flame
        this.flameMaterial = new ShaderMaterial({
            uniqueName: 'SplashOneFlame',
            vertexGLSL: flameVertexGLSL,
            fragmentGLSL: flameFragmentGLSL,
            vertexWGSL: flameVertexWGSL,
            fragmentWGSL: flameFragmentWGSL,
            attributes: {
                vertex_position: SEMANTIC_POSITION
            }
        });
        this.flameMaterial.blendType = BLEND_ADDITIVE;
        this.flameMaterial.depthWrite = false;
        this.flameMaterial.cull = CULLFACE_BACK;
        this.flameMaterial.setParameter('uVolumeNoise', noise);
        this.flameMaterial.update();
        this.flameMesh = createFlameMesh(app);

        /**
         * The burning pieces flung out of the blasts, each dragging a trail of fire and smoke.
         *
         * @type {Streamer[]}
         */
        this.streamers = [];

        /**
         * What is about to go off as part of a blast.
         *
         * @type {{ time: number, callback: () => void }[]}
         */
        this.fuses = [];
    }

    /**
     * Sets the lighting the smoke and trails pick up.
     *
     * @param {Vec3} sunDir - The direction towards the sun.
     * @param {Color} sunColor - The color of the sunlight, scaled by its intensity.
     * @param {Color} skyColor - The light coming from the sky.
     * @param {Color} groundColor - The light bouncing off the ground.
     */
    setLighting(sunDir, sunColor, skyColor, groundColor) {
        this.sunDir.copy(sunDir);
        this.sunColor.copy(sunColor);
        this.skyColor.copy(skyColor);
        this.groundColor.copy(groundColor);

        const sun = [sunDir.x, sunDir.y, sunDir.z];
        const sunLight = [sunColor.r, sunColor.g, sunColor.b];
        const sky = [skyColor.r, skyColor.g, skyColor.b];
        const ground = [groundColor.r, groundColor.g, groundColor.b];
        const material = this.particles.material;
        material.setParameter('uSunDir', sun);
        material.setParameter('uSunColor', sunLight);
        material.setParameter('uSkyColor', sky);
        material.setParameter('uGroundColor', ground);
        this.trails.setLighting(sunDir, sunColor, skyColor, groundColor);
        this.wakes.material.setParameter('uSunDir', sun);
        this.wakes.material.setParameter('uSunColor', sunLight);
        this.wakes.material.setParameter('uSkyColor', sky);
    }

    /**
     * Sets how much the brightness of fire is held back.
     *
     * @param {number} scale - The scale, one for full brightness.
     */
    setEmissiveScale(scale) {
        this.emissiveScale = scale;
        this.particles.material.setParameter('uEmissiveScale', scale);
        this.trails.material.setParameter('uEmissiveScale', scale);
    }

    /**
     * Spawns a particle.
     *
     * @param {ParticlePreset} preset - The kind of particle.
     * @param {number} x - The x coordinate.
     * @param {number} y - The y coordinate.
     * @param {number} z - The z coordinate.
     * @param {number} [vx] - The x velocity.
     * @param {number} [vy] - The y velocity.
     * @param {number} [vz] - The z velocity.
     * @param {number} [scale] - The size scale.
     * @param {number} [opacity] - The opacity scale.
     * @param {number} [lifeScale] - The lifetime scale.
     */
    spawn(preset, x, y, z, vx = 0, vy = 0, vz = 0, scale = 1, opacity = 1, lifeScale = 1) {
        this.particles.spawn(preset, x, y, z, vx, vy, vz, scale, opacity, lifeScale);
    }

    /**
     * Draws a glowing billboard for this frame only.
     *
     * @param {number} x - The x coordinate.
     * @param {number} y - The y coordinate.
     * @param {number} z - The z coordinate.
     * @param {number} size - Its size.
     * @param {number} brightness - Its brightness.
     */
    glow(x, y, z, size, brightness) {
        this.particles.spawn(PRESETS.glow, x, y, z, 0, 0, 0, size, brightness);
    }

    /**
     * Lays particles evenly along the path from where an emitter was last time to where it is now.
     *
     * @param {TrailState} state - The emitter's trail state.
     * @param {Vec3} position - Where the emitter is now.
     * @param {number} spacing - How far apart to lay the particles, in meters.
     * @param {(x: number, y: number, z: number, t: number) => void} emit - Called for each particle, with
     * its position and how far along this frame's path it is.
     */
    trail(state, position, spacing, emit) {
        if (!state.hasLast) {
            state.hasLast = true;
            state.lastX = position.x;
            state.lastY = position.y;
            state.lastZ = position.z;
            state.carry = 0;
            return;
        }

        const dx = position.x - state.lastX;
        const dy = position.y - state.lastY;
        const dz = position.z - state.lastZ;
        const distance = Math.sqrt(dx * dx + dy * dy + dz * dz);

        // a jump - a respawn or a teleport - restarts the trail rather than drawing a line across
        if (distance > 400) {
            state.reset();
            this.trail(state, position, spacing, emit);
            return;
        }

        let along = state.carry;
        while (along < distance) {
            const t = along / distance;
            emit(state.lastX + dx * t, state.lastY + dy * t, state.lastZ + dz * t, t);
            along += spacing;
        }
        state.carry = along - distance;
        state.lastX = position.x;
        state.lastY = position.y;
        state.lastZ = position.z;
    }

    /**
     * Lights the surroundings of a detonation for a moment.
     *
     * @param {Vec3} position - Where the light is.
     * @param {number} intensity - How bright it starts.
     * @param {number} range - How far it reaches.
     * @param {number} duration - How long it takes to fade out, in seconds.
     */
    flashLight(position, intensity, range, duration) {
        let light = this.lights[0];
        for (let i = 0; i < this.lights.length; i++) {
            if (this.lights[i].age >= this.lights[i].duration) {
                light = this.lights[i];
                break;
            }
            if (this.lights[i].age / this.lights[i].duration > light.age / light.duration) {
                light = this.lights[i];
            }
        }
        light.age = 0;
        light.duration = duration;
        light.intensity = intensity;
        light.range = range;
        light.entity.enabled = true;
        light.entity.setPosition(position);
        light.entity.light.range = range;
    }

    /**
     * Sets something off a moment later.
     *
     * @param {number} time - The delay, in seconds.
     * @param {() => void} callback - What to do.
     * @private
     */
    _fuse(time, callback) {
        this.fuses.push({ time, callback });
    }

    /**
     * Burns down the fuses.
     *
     * @param {number} dt - The time step.
     * @private
     */
    _updateFuses(dt) {
        for (let i = this.fuses.length - 1; i >= 0; i--) {
            const fuse = this.fuses[i];
            fuse.time -= dt;
            if (fuse.time <= 0) {
                this.fuses.splice(i, 1);
                fuse.callback();
            }
        }
    }

    /**
     * Flings out a burning piece, which arcs down dragging a trail of fire and smoke.
     *
     * @param {number} x - The x coordinate.
     * @param {number} y - The y coordinate.
     * @param {number} z - The z coordinate.
     * @param {number} vx - The x velocity.
     * @param {number} vy - The y velocity.
     * @param {number} vz - The z velocity.
     * @param {number} scale - Its size.
     */
    streamer(x, y, z, vx, vy, vz, scale) {
        if (this.streamers.length < MAX_STREAMERS) {
            this.streamers.push({
                position: new Vec3(x, y, z),
                velocity: new Vec3(vx, vy, vz),
                age: 0,
                life: 0.8 + Math.random() * 1.3,
                scale,
                trail: new TrailState()
            });
        }
    }

    /**
     * Moves the burning pieces and lays their trails.
     *
     * @param {number} dt - The time step.
     * @private
     */
    _updateStreamers(dt) {
        for (let i = this.streamers.length - 1; i >= 0; i--) {
            const streamer = this.streamers[i];
            const { position, velocity, scale } = streamer;
            streamer.age += dt;
            const left = 1 - streamer.age / streamer.life;
            if (left <= 0 || position.y < this.groundHeight(position.x, position.z)) {
                this.streamers.splice(i, 1);
                continue;
            }
            velocity.mulScalar(Math.exp(-0.75 * dt));
            velocity.y -= 14 * dt;
            position.x += velocity.x * dt;
            position.y += velocity.y * dt;
            position.z += velocity.z * dt;

            // thinning out as it burns up
            const size = scale * (0.35 + 0.65 * left);
            this.trail(streamer.trail, position, 0.75 * size, (x, y, z) => {
                this.spawn(
                    PRESETS.streamer,
                    x,
                    y,
                    z,
                    velocity.x * 0.12 + (Math.random() - 0.5) * 3,
                    velocity.y * 0.12 + (Math.random() - 0.5) * 3,
                    velocity.z * 0.12 + (Math.random() - 0.5) * 3,
                    size * (0.75 + Math.random() * 0.5),
                    0.55 + 0.45 * left
                );
            });
            this.glow(position.x, position.y, position.z, 1.1 * size, 0.9 * left);
        }
    }

    /**
     * The fire and the soot of a blast. A blast is never round - most of it bursts out in a few directions.
     *
     * @param {number} x - The x coordinate.
     * @param {number} y - The y coordinate.
     * @param {number} z - The z coordinate.
     * @param {Vec3} drift - The velocity all of it keeps.
     * @param {number} scale - How big the blast is.
     * @param {number} rise - How much of it goes up rather than all around, from zero to one.
     * @private
     */
    _burst(x, y, z, drift, scale, rise) {
        const direction = (out) => {
            randomDirection(out);
            if (rise > 0) {
                out.y = math.lerp(out.y, Math.abs(out.y) * 1.5 + 0.3, rise);
            }
            return out;
        };
        const amount = Math.sqrt(scale);

        // the ball of fire in the middle
        const core = Math.round(9 * amount + 5);
        for (let i = 0; i < core; i++) {
            direction(_tmp);
            const speed = (4 + Math.random() * 17) * scale;
            this.spawn(
                PRESETS.fireball,
                x + _tmp.x * 2 * scale,
                y + _tmp.y * 2 * scale,
                z + _tmp.z * 2 * scale,
                drift.x + _tmp.x * speed,
                drift.y + _tmp.y * speed,
                drift.z + _tmp.z * speed,
                scale * (0.65 + Math.random() * 0.5)
            );
        }

        // the bursts out of it, each a row of puffs that get smaller and faster towards its tip
        const lobes = 4 + Math.floor(Math.random() * 3);
        for (let l = 0; l < lobes; l++) {
            direction(_lobe);
            const reach = 0.7 + Math.random() * 0.8;
            const puffs = Math.round(3 + 2 * amount);
            for (let i = 0; i < puffs; i++) {
                const t = (i + Math.random()) / puffs;
                randomDirection(_tmp).mulScalar(0.16).add(_lobe);
                const speed = (12 + 34 * t) * reach * scale;
                this.spawn(
                    PRESETS.fireball,
                    x + _tmp.x * 3 * scale,
                    y + _tmp.y * 3 * scale,
                    z + _tmp.z * 3 * scale,
                    drift.x + _tmp.x * speed,
                    drift.y + _tmp.y * speed,
                    drift.z + _tmp.z * speed,
                    scale * (0.75 - 0.42 * t) * (0.8 + Math.random() * 0.4),
                    1,
                    1 - 0.35 * t
                );
            }
        }

        // and the black smoke that rolls out around them and stays
        const smokes = Math.round(12 * amount + 2);
        for (let i = 0; i < smokes; i++) {
            direction(_tmp);
            const speed = (5 + Math.random() * 19) * scale;
            this.spawn(
                PRESETS.blastSmoke,
                x + _tmp.x * 3 * scale,
                y + _tmp.y * 3 * scale,
                z + _tmp.z * 3 * scale,
                drift.x * 0.6 + _tmp.x * speed,
                drift.y * 0.6 + _tmp.y * speed,
                drift.z * 0.6 + _tmp.z * speed,
                scale * (0.55 + Math.random() * 0.5)
            );
        }
    }

    /**
     * What a blast flings out - sparks, embers, and burning pieces with their trails.
     *
     * @param {number} x - The x coordinate.
     * @param {number} y - The y coordinate.
     * @param {number} z - The z coordinate.
     * @param {Vec3} drift - The velocity all of it keeps.
     * @param {number} scale - How big the blast is.
     * @param {number} rise - How much of it goes up rather than all around, from zero to one.
     * @private
     */
    _fling(x, y, z, drift, scale, rise) {
        const direction = () => {
            randomDirection(_tmp);
            if (rise > 0) {
                _tmp.y = math.lerp(_tmp.y, Math.abs(_tmp.y) + 0.35, rise);
            }
        };

        // seen from further off a blast is drawn bigger, and so is what flies out of it
        const size = Math.max(1, scale * 0.8);
        const sparks = Math.round(34 * Math.min(scale, 2.5));
        for (let i = 0; i < sparks; i++) {
            direction();
            const speed = (28 + Math.random() * 80) * size;
            this.spawn(
                PRESETS.spark,
                x,
                y,
                z,
                drift.x + _tmp.x * speed,
                drift.y + _tmp.y * speed + 8,
                drift.z + _tmp.z * speed,
                size
            );
        }
        const embers = Math.round(30 * Math.min(scale, 2.5));
        for (let i = 0; i < embers; i++) {
            direction();
            const speed = (10 + Math.random() * 45) * size;
            this.spawn(
                PRESETS.ember,
                x,
                y,
                z,
                drift.x + _tmp.x * speed,
                drift.y + _tmp.y * speed + 5,
                drift.z + _tmp.z * speed,
                size
            );
        }
        const debris = Math.round(9 * Math.min(scale, 3));
        for (let i = 0; i < debris; i++) {
            direction();
            const speed = 15 + Math.random() * 38;
            this.spawn(
                PRESETS.debris,
                x,
                y,
                z,
                drift.x + _tmp.x * speed,
                drift.y + _tmp.y * speed + 10,
                drift.z + _tmp.z * speed,
                (0.4 + Math.random() * 0.9) * Math.sqrt(size)
            );
        }
        const streamers = Math.round(4 + 4 * Math.min(scale, 2));
        for (let i = 0; i < streamers; i++) {
            direction();
            const speed = (32 + Math.random() * 42) * size;
            this.streamer(
                x,
                y,
                z,
                drift.x + _tmp.x * speed,
                drift.y + _tmp.y * speed + 10,
                drift.z + _tmp.z * speed,
                size * (0.7 + Math.random() * 0.6)
            );
        }
    }

    /**
     * An aircraft or a missile blowing up in the air.
     *
     * @param {Vec3} position - The center of the blast.
     * @param {Vec3} velocity - The velocity of what blew up, which the debris keeps some of.
     * @param {number} scale - How big the blast is.
     */
    airExplosion(position, velocity, scale) {
        const { x, y, z } = position;
        const drift = velocity.clone().mulScalar(0.35);

        this.spawn(PRESETS.flash, x, y, z, drift.x, drift.y, drift.z, scale);
        this.spawn(PRESETS.bloom, x, y, z, drift.x, drift.y, drift.z, scale);
        this.spawn(PRESETS.shock, x, y, z, drift.x, drift.y, drift.z, scale);
        this._burst(x, y, z, drift, scale, 0);
        this._fling(x, y, z, drift, scale, 0);
        this.flashLight(position, 260 * scale, 160 * scale, 0.7);

        // the fuel and what is left of the weapons go up a moment later, further along
        if (scale > 0.8) {
            const pops = 2 + Math.floor(Math.random() * 2);
            for (let i = 0; i < pops; i++) {
                const delay = 0.1 + i * 0.13 + Math.random() * 0.1;
                const at = randomDirection(new Vec3())
                    .mulScalar((5 + Math.random() * 6) * scale)
                    .add(position);
                at.x += drift.x * delay;
                at.y += drift.y * delay;
                at.z += drift.z * delay;
                this._fuse(delay, () => {
                    const size = scale * (0.35 + Math.random() * 0.25);
                    this.spawn(PRESETS.flash, at.x, at.y, at.z, drift.x, drift.y, drift.z, size);
                    this._burst(at.x, at.y, at.z, drift, size, 0);
                    this.flashLight(at, 200 * size, 160 * size, 0.4);
                });
            }
        }
    }

    /**
     * Something blowing up on the ground - a fireball rolling up into a column of smoke, a fountain of dirt, a
     * ring of dust driven out along the ground, and burning pieces thrown up and out.
     *
     * @param {Vec3} position - The center of the blast.
     * @param {number} scale - How big the blast is.
     */
    groundExplosion(position, scale) {
        const { x, y, z } = position;
        const amount = Math.sqrt(scale);

        this.spawn(PRESETS.flash, x, y + 3 * scale, z, 0, 0, 0, scale * 1.3);
        this.spawn(PRESETS.bloom, x, y + 3 * scale, z, 0, 0, 0, scale * 1.3);
        this.spawn(PRESETS.shock, x, y + 1, z, 0, 0, 0, scale);
        this._burst(x, y + 2, z, Vec3.ZERO, scale, 1);
        this._fling(x, y + 1, z, Vec3.ZERO, scale, 1);

        // the fountain of dirt, in a few jets
        const jets = 5 + Math.floor(Math.random() * 3);
        for (let j = 0; j < jets; j++) {
            const angle = Math.random() * Math.PI * 2;
            const lean = 0.12 + Math.random() * 0.5;
            const reach = (0.6 + Math.random() * 0.6) * amount;
            const count = Math.round(5 + 3 * amount);
            for (let i = 0; i < count; i++) {
                const speed = (10 + 34 * ((i + Math.random()) / count)) * reach;
                this.spawn(
                    PRESETS.dirt,
                    x + Math.cos(angle) * 2 * scale,
                    y + 0.5,
                    z + Math.sin(angle) * 2 * scale,
                    Math.cos(angle) * speed * lean + (Math.random() - 0.5) * 3,
                    speed,
                    Math.sin(angle) * speed * lean + (Math.random() - 0.5) * 3,
                    scale * (0.6 + Math.random() * 0.6)
                );
            }
        }

        // the ring of dust, all the way around
        const ring = Math.round(26 * amount + 12);
        for (let i = 0; i < ring; i++) {
            const angle = ((i + Math.random()) / ring) * Math.PI * 2;
            const speed = (14 + Math.random() * 40) * scale;
            const px = x + Math.cos(angle) * 3 * scale;
            const pz = z + Math.sin(angle) * 3 * scale;
            this.spawn(
                PRESETS.dust,
                px,
                this.groundHeight(px, pz) + scale,
                pz,
                Math.cos(angle) * speed,
                (1 + Math.random() * 5) * scale,
                Math.sin(angle) * speed,
                scale * (0.45 + Math.random() * 0.55)
            );
        }

        // more smoke, carried up by the heat
        const smokes = Math.round(6 * amount + 2);
        for (let i = 0; i < smokes; i++) {
            this.spawn(
                PRESETS.blastSmoke,
                x + (Math.random() - 0.5) * 8,
                y + 4,
                z + (Math.random() - 0.5) * 8,
                (Math.random() - 0.5) * 8,
                (8 + Math.random() * 20) * scale,
                (Math.random() - 0.5) * 8,
                scale * (0.7 + Math.random() * 0.5),
                1,
                1.3
            );
        }

        _tmp.set(x, y + 6, z);
        this.flashLight(_tmp, 320 * scale, 200 * scale, 0.9);

        // whatever is still in there goes up a moment later
        if (scale > 0.9) {
            this._fuse(0.18 + Math.random() * 0.2, () => {
                const angle = Math.random() * Math.PI * 2;
                const size = scale * 0.55;
                const px = x + Math.cos(angle) * 6 * scale;
                const pz = z + Math.sin(angle) * 6 * scale;
                this.spawn(PRESETS.flash, px, y + 4, pz, 0, 0, 0, size * 1.3);
                this._burst(px, y + 3, pz, Vec3.ZERO, size, 1);
                this._fling(px, y + 3, pz, Vec3.ZERO, size, 1);
            });
        }
    }

    /**
     * Something hitting the water - a column of white water shoots up, with a crown of spray around it, and
     * falls back into a cloud of mist.
     *
     * @param {Vec3} position - Where it hit.
     * @param {number} scale - How big the splash is.
     */
    waterExplosion(position, scale) {
        const { x, z } = position;
        const count = Math.round(90 * Math.sqrt(scale));
        for (let i = 0; i < count; i++) {
            const angle = Math.random() * Math.PI * 2;
            const t = Math.random();
            const speed = (14 + 42 * t) * (0.6 + 0.4 * scale);
            const lean = (0.03 + 0.17 * Math.random()) * (1.1 - t * 0.6);
            this.spawn(
                PRESETS.water,
                x + Math.cos(angle) * 1.4 * scale,
                0.5,
                z + Math.sin(angle) * 1.4 * scale,
                Math.cos(angle) * speed * lean,
                speed,
                Math.sin(angle) * speed * lean,
                scale * (1.15 - 0.55 * t) * (0.7 + Math.random() * 0.5)
            );
        }
        const crown = Math.round(64 * Math.sqrt(scale));
        for (let i = 0; i < crown; i++) {
            const angle = ((i + Math.random()) / crown) * Math.PI * 2;
            const speed = (9 + Math.random() * 13) * (0.6 + 0.4 * scale);
            this.spawn(
                PRESETS.water,
                x + Math.cos(angle) * 3 * scale,
                0.4,
                z + Math.sin(angle) * 3 * scale,
                Math.cos(angle) * speed * 0.8,
                speed,
                Math.sin(angle) * speed * 0.8,
                scale * (0.45 + Math.random() * 0.4),
                0.9,
                0.75
            );
        }
        const mists = Math.round(12 * Math.sqrt(scale));
        for (let i = 0; i < mists; i++) {
            const angle = Math.random() * Math.PI * 2;
            const speed = (4 + Math.random() * 12) * scale;
            this.spawn(
                PRESETS.mist,
                x,
                1.5 + Math.random() * 6 * scale,
                z,
                Math.cos(angle) * speed,
                1 + Math.random() * 5,
                Math.sin(angle) * speed,
                scale * (0.6 + Math.random() * 0.5)
            );
        }
    }

    /**
     * A small puff for a missile that ran out of fuel and self destructed, or hit a flare.
     *
     * @param {Vec3} position - Where it went off.
     */
    smallExplosion(position) {
        const { x, y, z } = position;
        this.spawn(PRESETS.flash, x, y, z, 0, 0, 0, 0.45);
        this.spawn(PRESETS.shock, x, y, z, 0, 0, 0, 0.35);
        this._burst(x, y, z, Vec3.ZERO, 0.32, 0);
        for (let i = 0; i < 18; i++) {
            randomDirection(_tmp);
            const speed = 20 + Math.random() * 55;
            this.spawn(PRESETS.spark, x, y, z, _tmp.x * speed, _tmp.y * speed, _tmp.z * speed);
        }
        for (let i = 0; i < 3; i++) {
            randomDirection(_tmp);
            const speed = 25 + Math.random() * 25;
            this.streamer(x, y, z, _tmp.x * speed, _tmp.y * speed + 6, _tmp.z * speed, 0.45);
        }
        this.flashLight(position, 60, 60, 0.4);
    }

    /**
     * Creates the jet of burning gas out of a nozzle.
     *
     * @param {number} radius - The radius at the nozzle.
     * @param {number} length - The length of the flame at full throttle.
     * @param {boolean} rocket - Whether it is the flame of a rocket rather than of a jet engine.
     * @returns {Entity} The flame, pointing along its +z axis. Drive it with
     * {@link Effects#setFlame}.
     */
    createFlame(radius, length, rocket) {
        // the length, the time, the brightness and how hard it burns
        const params = new Float32Array([1, 0, 1, 0]);
        const meshInstance = new MeshInstance(this.flameMesh, this.flameMaterial);
        meshInstance.setParameter('uFlame', params);
        meshInstance.setParameter('uFlameShape', [radius, rocket ? 1 : 0]);

        // as long as it ever gets, as the shader stretches the mesh
        meshInstance.setCustomAabb(new BoundingBox(new Vec3(0, 0, length), new Vec3(radius * 2, radius * 2, length)));

        const entity = new Entity('Flame');
        entity.addComponent('render', {
            meshInstances: [meshInstance],
            castShadows: false,
            receiveShadows: false
        });

        // with a phase of its own, so that no two flames flicker together
        this.flames.set(entity, { params, length, phase: Math.random() * 10 });
        return entity;
    }

    /**
     * Drives a flame.
     *
     * @param {Entity} flame - The flame created by {@link Effects#createFlame}.
     * @param {number} length - Its length, as a fraction of full throttle.
     * @param {number} intensity - Its brightness.
     * @param {number} burn - How hard it burns, from zero for hot air to one for the full afterburner.
     */
    setFlame(flame, length, intensity, burn) {
        const meshInstance = flame.render.meshInstances[0];
        const state = this.flames.get(flame);
        const flicker =
            1 + 0.05 * Math.sin(this.time * 61 + state.phase) + 0.04 * Math.sin(this.time * 37 + state.phase * 3);
        state.params[0] = length * state.length * flicker;
        state.params[1] = this.time + state.phase;
        state.params[2] = intensity * this.emissiveScale;
        state.params[3] = burn;
        meshInstance.setParameter('uFlame', state.params);
        meshInstance.visible = intensity > 0.01;
    }

    /**
     * Advances everything.
     *
     * @param {number} dt - The time step.
     * @param {CameraComponent} camera - The camera rendering the frame.
     */
    update(dt, camera) {
        this.time += dt;

        for (let i = 0; i < this.lights.length; i++) {
            const light = this.lights[i];
            if (!light.entity.enabled) {
                continue;
            }
            light.age += dt;
            const t = light.age / light.duration;
            if (t >= 1) {
                light.entity.enabled = false;
                continue;
            }
            light.entity.light.intensity = light.intensity * (1 - t) * (1 - t);
        }

        this._updateFuses(dt);
        this._updateStreamers(dt);

        const cameraEntity = camera.entity;
        const pixelSize = (2 * Math.tan(camera.fov * 0.5 * math.DEG_TO_RAD)) / this.app.graphicsDevice.height;
        this.particles.update(dt, cameraEntity.getPosition(), cameraEntity.forward);
        this.trails.update(this.time, cameraEntity.getPosition(), cameraEntity.forward, this.particles.wind, pixelSize);
        this.wakes.update(this.time);
    }
}
