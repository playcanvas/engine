// The trails of the Splash One demo - the smoke behind the missiles, the exhaust and the contrails of the
// jets, and the vapor off their wingtips.
//
// A trail is a tube of smoke along the path of what laid it, and it is traced through as a volume. A strip which
// faces the camera only looks like smoke from the side and far away. Looked at along its length, or passed close
// by, it shows for the flat thing it is, and that is how most of these are seen, from right behind what lays them.
//
// Every stretch between two points of a path is a box, drawn as an instance. Its shader follows the view ray
// through the part of the tube between the two planes where it meets its neighbors, so the stretches fit
// together without a gap or an overlap, along a curve that is smooth through the points. The billows are carved
// out of the tube with noise, which is stretched along with the smoke as that spreads, so they swell with it
// rather than sliding through it, and they are lit by the sun through the smoke. The whole path also wanders off
// its line with time, as the air it was laid in is never still.

import {
    BLEND_PREMULTIPLIED,
    BUFFER_DYNAMIC,
    CULLFACE_FRONT,
    Entity,
    Mesh,
    MeshInstance,
    PRIMITIVE_TRIANGLES,
    SEMANTIC_ATTR10,
    SEMANTIC_ATTR11,
    SEMANTIC_ATTR12,
    SEMANTIC_ATTR13,
    SEMANTIC_ATTR14,
    SEMANTIC_ATTR15,
    SEMANTIC_ATTR9,
    SEMANTIC_POSITION,
    ShaderMaterial,
    TYPE_FLOAT32,
    Vec3,
    VertexBuffer,
    VertexFormat,
    math
} from 'playcanvas';

import { atmosphereChunks, cloudVeilChunks } from './atmosphere.mjs';

/**
 * @import { AppBase, Color, Texture } from 'playcanvas'
 */

// --------------------------------------------------------------------------------------------
// shaders

const trailVertexGLSL = /* glsl */ `
    attribute vec3 vertex_position;

    // the two ends, and how old the smoke is there, as a fraction of its life
    attribute vec4 aStart;
    attribute vec4 aEnd;

    // the direction of the path at the ends, and how much the smoke hides there
    attribute vec4 aStartDir;
    attribute vec4 aEndDir;

    // the radius it is laid with, how much wider it gets, how early in its life, and its end behind the emitter
    attribute vec4 aShape;

    // how far it is eaten away when new and when old, how hot it is, and how bright
    attribute vec4 aLook;

    // how far behind the emitter the two ends are, how close together the billows are along the path, and how
    // far from the camera the smoke has thinned out by
    attribute vec4 aBehind;

    uniform mat4 matrix_viewProjection;
    uniform mat4 matrix_view;
    uniform vec3 view_position;
    uniform float uPixelSize;

    varying vec4 vStart;
    varying vec4 vEnd;
    varying vec4 vStartDir;
    varying vec4 vEndDir;
    varying vec4 vShape;
    varying vec4 vLook;
    varying vec4 vBehind;
    varying vec4 vRay;
    varying float vClear;

    void main(void) {
        // relative to the camera, which keeps them precise
        vec3 start = aStart.xyz - view_position;
        vec3 end = aEnd.xyz - view_position;
        vec3 axis = normalize(end - start);

        // as wide as the wider end, or as the few pixels it is kept wide in the distance
        float oldest = max(aStart.w, aEnd.w);
        float radius = max(aShape.x * (1.0 + aShape.y * pow(max(oldest, 0.00001), aShape.z)), max(length(start), length(end)) * uPixelSize);
        float room = radius * 1.08 + distance(start, end) * 0.03;

        // the corners are on the planes where the neighbors join on
        vec3 u = normalize(cross(axis, abs(axis.y) > 0.9 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 1.0, 0.0)));
        vec3 v = cross(axis, u);
        vec3 offset = (u * vertex_position.x + v * vertex_position.y) * room;
        vec3 plane = vertex_position.z < 0.5 ? aStartDir.xyz : aEndDir.xyz;
        offset -= axis * dot(offset, plane) / max(dot(axis, plane), 0.3);
        vec3 corner = (vertex_position.z < 0.5 ? start : end) + offset;

        vec4 world = vec4(corner + view_position, 1.0);
        gl_Position = matrix_viewProjection * world;
        vStart = vec4(start, aStart.w);
        vEnd = vec4(end, aEnd.w);
        vStartDir = aStartDir;
        vEndDir = aEndDir;
        vShape = aShape;
        vLook = aLook;
        vBehind = vec4(aBehind.xy, room, aBehind.z);
        vClear = aBehind.w;
        vRay = vec4(corner, -(matrix_view * world).z);
    }
`;

const trailFragmentGLSL = /* glsl */ `
    #include "gammaPS"
    #include "screenDepthPS"

    ${atmosphereChunks.glsl}
    ${cloudVeilChunks.glsl}

    uniform vec3 view_position;
    uniform vec3 uSunDir;
    uniform vec3 uSunColor;
    uniform vec3 uSkyColor;
    uniform vec3 uGroundColor;
    uniform vec3 uDrift;
    uniform float uPixelSize;
    uniform float uEmissiveScale;
    uniform mediump sampler3D uVolumeNoise;

    varying vec4 vStart;
    varying vec4 vEnd;
    varying vec4 vStartDir;
    varying vec4 vEndDir;
    varying vec4 vShape;
    varying vec4 vLook;
    varying vec4 vBehind;
    varying vec4 vRay;
    varying float vClear;

    // the noise repeats, so it is turned for no path to run along the way it does
    const mat3 trailTurn = mat3(0.36, 0.48, -0.8, -0.8, 0.6, 0.0, 0.48, 0.64, 0.6);

    // the billows, of two sizes at once as they grow from one into the next
    float trailNoise(vec3 along, vec3 around, vec2 octaves, float blend, float level) {
        vec3 local = trailTurn * around * 0.3;
        vec2 lumps = vec2(0.0);
        if (blend < 1.0) { lumps += textureLod(uVolumeNoise, along * octaves.x + local, level).gb * (1.0 - blend); }
        if (blend > 0.0) { lumps += textureLod(uVolumeNoise, along * octaves.y + local, level).gb * blend; }
        return clamp((lumps.x * 0.62 + lumps.y * 0.38 - 0.5) * 1.8 + 0.5, 0.0, 1.0);
    }

    void main(void) {
        float reach = length(vRay.xyz);
        vec3 dir = vRay.xyz / reach;
        vec3 start = vStart.xyz;
        vec3 end = vEnd.xyz;

        // the part of the ray between the two planes, and in front of what is solid
        float from = 0.0;
        float to = reach * getLinearScreenDepth() / vRay.w;
        float slope = dot(dir, vStartDir.xyz);
        float at = dot(start, vStartDir.xyz) / (abs(slope) < 0.00001 ? 0.00001 : slope);
        if (slope > 0.0) { from = max(from, at); } else { to = min(to, at); }
        slope = dot(dir, vEndDir.xyz);
        at = dot(end, vEndDir.xyz) / (abs(slope) < 0.00001 ? 0.00001 : slope);
        if (slope > 0.0) { to = min(to, at); } else { from = max(from, at); }

        // and inside of the tube, measured from where the ray passes the closest to its middle
        float stretch = distance(start, end);
        vec3 axis = (end - start) / stretch;
        vec3 across = dir - axis * dot(dir, axis);
        vec3 origin = axis * dot(start, axis) - start;
        float a = max(dot(across, across), 0.000001);
        float closest = -dot(origin, across) / a;
        vec3 miss = origin + across * closest;
        float inside = vBehind.z * vBehind.z - dot(miss, miss);
        if (inside <= 0.0) {
            discard;
        }
        float halfway = sqrt(inside / a);
        from = max(from, closest - halfway);
        to = min(to, closest + halfway);

        // It is clear around the camera, starting before its near plane cuts the boxes off. Looked at along its
        // length there is a lot of smoke to see through, which the eye takes less of.
        float facing = vRay.w / reach;
        from = max(from, 3.2 / facing);
        float thinner = mix(0.35, 1.0, smoothstep(0.0, 0.75, sqrt(a)));
        if (to <= from) {
            discard;
        }

        // fewer steps where it is small on the screen, and where there is little of it to go through
        float pixels = vBehind.z / (from * uPixelSize);
        float widths = (to - from) / vBehind.z;
        int steps = int(clamp(min(4.0 + pixels * 0.6, 20.0) * (0.2 + widths * 0.4), 3.0, 26.0));
        float stepSize = (to - from) / float(steps);
        float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));

        float ahead = max(dot(dir, uSunDir), 0.0);
        ahead *= ahead * ahead * ahead;

        vec3 light = vec3(0.0);
        float through = 1.0;
        float depth = 0.0;
        float t = from + jitter * stepSize;
        float stride = stepSize;
        bool found = false;
        for (int i = 0; i < steps + 10 && t < to; i++, t += stride) {
            vec3 p = dir * t;

            // where along the path this is, and the middle of the smoke there
            float before = max(dot(p - start, vStartDir.xyz), 0.0);
            float after = max(dot(end - p, vEndDir.xyz), 0.0);
            float s = before / max(before + after, 0.0001);
            float s2 = s * s;
            float s3 = s2 * s;
            vec3 middle = mix(start, end, s2 * 3.0 - s3 * 2.0) + (vStartDir.xyz * (s3 - s2 * 2.0 + s) + vEndDir.xyz * (s3 - s2)) * stretch;

            float age = mix(vStart.w, vEnd.w, s);
            float radius = vShape.x * (1.0 + vShape.y * pow(max(age, 0.00001), vShape.z));
            float wide = max(radius, t * uPixelSize);
            vec3 around = (p - middle) / wide;
            float r2 = dot(around, around);
            if (r2 < 1.0) {
                float behind = mix(vBehind.x, vBehind.y, s);

                // the billows are as large as the smoke is wide, and there is no telling them apart in the distance
                float size = log2(max(radius, 0.1));
                float whole = floor(size);
                vec2 octaves = vec2(0.3, 0.15) * exp2(-whole);
                float blend = smoothstep(0.35, 0.65, size - whole);
                float level = log2(max(t * uPixelSize * 48.0 / wide, 1.0));
                vec3 along = trailTurn * (middle + view_position - uDrift) * vBehind.w;

                // it soon bulges and kinks as it swirls about
                float unrest = min(0.25 + age * 8.0, 1.0);
                vec3 swirl = vec3(-0.5);
                if (blend < 1.0) { swirl += textureLod(uVolumeNoise, along * octaves.x * 0.21, 0.0).rgb * (1.0 - blend); }
                if (blend > 0.0) { swirl += textureLod(uVolumeNoise, along * octaves.y * 0.21, 0.0).rgb * blend; }
                swirl *= unrest;
                around = around * 1.3 + swirl * 1.3;
                r2 = dot(around, around);
                float noise = trailNoise(along, around, octaves, blend, level);

                // eaten away from the outside, more so as it ages, and at the ends of the trail
                float tail = 1.0 - smoothstep(0.0, max(vShape.w, 0.01), behind);
                float eaten = (1.0 - noise) * mix(vLook.x, vLook.y, age) + tail * 0.8 - swirl.x * 0.7;
                float body = smoothstep(eaten, eaten + mix(0.24, 0.6, age), 1.0 - r2);
                if (body > 0.0 && !found) {
                    // the first smoke is where most of the light comes from, so it is found more closely
                    found = true;
                    if (i > 0) {
                        t -= stepSize;
                        stride = stepSize * 0.25;
                        continue;
                    }
                }
                if (body > 0.0) {
                    float hides = clamp(mix(vStartDir.w, vEndDir.w, s) * (1.0 - tail), 0.0, 0.995);
                    float dense = -log(1.0 - hides) * thinner * smoothstep(3.2, vClear, t * facing);
                    float cover = through * (1.0 - exp(-dense * body * stride / wide * (radius / wide)));
                    stride = min(stride * 1.3, stepSize);

                    // how much smoke there is between here and the sun
                    vec3 sunAcross = uSunDir - axis * dot(uSunDir, axis);
                    float sunSlant = max(length(sunAcross), 0.25);
                    float sunward = dot(around, sunAcross) / sunSlant;
                    float shade = dense * 0.7 * (sqrt(max(sunward * sunward + 1.0 - r2, 0.0)) - sunward) / sunSlant;
                    float relief = cover > 0.006 ? noise - trailNoise(along, around + uSunDir * 0.42, octaves, blend, level) : 0.0;
                    float sun = (exp(-shade) * 0.7 + exp(-shade * 0.22) * 0.3) * clamp(1.0 + relief * 3.4 * min(dense, 1.0), 0.2, 1.8);
                    sun *= 1.0 + ahead * 2.4 * exp(-shade * 0.5);

                    float up = around.y * 0.5 + 0.5;
                    float open = mix(1.0, 0.45 + 0.75 * noise, min(dense, 1.0));
                    vec3 lit = (uSunColor * sun * 0.85 + (uSkyColor * (0.45 + 0.45 * up) + uGroundColor * (0.5 - 0.4 * up)) * open) * vLook.w;

                    // the motor lights it up from the inside
                    float glow = vLook.z * exp(-behind / (vShape.x * 14.0)) * (1.3 - noise);
                    lit += vec3(1.0, 0.42, 0.11) * glow * uEmissiveScale;

                    light += cover * lit;
                    depth += cover * t;
                    through -= cover;
                    if (through < 0.01) {
                        break;
                    }
                }
            }
        }

        float alpha = 1.0 - through;
        if (alpha < 0.002) {
            discard;
        }
        float seen = depth / alpha;
        light = atmosphereApply(light, view_position, view_position + dir * seen, alpha);
        float veil = cloudVeil(vec4(gl_FragCoord.xy * screen_size.zw * 2.0 - 1.0, 0.0, 1.0), seen);
        gl_FragColor = vec4(gammaCorrectOutput(light), alpha) * veil;
    }
`;

const trailVertexWGSL = /* wgsl */ `
    attribute vertex_position: vec3f;

    // the two ends, and how old the smoke is there, as a fraction of its life
    attribute aStart: vec4f;
    attribute aEnd: vec4f;

    // the direction of the path at the ends, and how much the smoke hides there
    attribute aStartDir: vec4f;
    attribute aEndDir: vec4f;

    // the radius it is laid with, how much wider it gets, how early in its life, and its end behind the emitter
    attribute aShape: vec4f;

    // how far it is eaten away when new and when old, how hot it is, and how bright
    attribute aLook: vec4f;

    // how far behind the emitter the two ends are, how close together the billows are along the path, and how
    // far from the camera the smoke has thinned out by
    attribute aBehind: vec4f;

    uniform matrix_viewProjection: mat4x4f;
    uniform matrix_view: mat4x4f;
    uniform view_position: vec3f;
    uniform uPixelSize: f32;

    varying vStart: vec4f;
    varying vEnd: vec4f;
    varying vStartDir: vec4f;
    varying vEndDir: vec4f;
    varying vShape: vec4f;
    varying vLook: vec4f;
    varying vBehind: vec4f;
    varying vRay: vec4f;
    varying vClear: f32;

    @vertex
    fn vertexMain(input: VertexInput) -> VertexOutput {
        var output: VertexOutput;
        let shape = input.aShape;

        // relative to the camera, which keeps them precise
        let start = input.aStart.xyz - uniform.view_position;
        let end = input.aEnd.xyz - uniform.view_position;
        let axis = normalize(end - start);

        // as wide as the wider end, or as the few pixels it is kept wide in the distance
        let oldest = max(input.aStart.w, input.aEnd.w);
        let radius = max(shape.x * (1.0 + shape.y * pow(max(oldest, 0.00001), shape.z)), max(length(start), length(end)) * uniform.uPixelSize);
        let room = radius * 1.08 + distance(start, end) * 0.03;

        // the corners are on the planes where the neighbors join on
        let first = input.vertex_position.z < 0.5;
        let u = normalize(cross(axis, select(vec3f(0.0, 1.0, 0.0), vec3f(1.0, 0.0, 0.0), abs(axis.y) > 0.9)));
        let v = cross(axis, u);
        var offset = (u * input.vertex_position.x + v * input.vertex_position.y) * room;
        let plane = select(input.aEndDir.xyz, input.aStartDir.xyz, first);
        offset -= axis * dot(offset, plane) / max(dot(axis, plane), 0.3);
        let corner = select(end, start, first) + offset;

        let world = vec4f(corner + uniform.view_position, 1.0);
        output.position = uniform.matrix_viewProjection * world;
        output.vStart = vec4f(start, input.aStart.w);
        output.vEnd = vec4f(end, input.aEnd.w);
        output.vStartDir = input.aStartDir;
        output.vEndDir = input.aEndDir;
        output.vShape = shape;
        output.vLook = input.aLook;
        output.vBehind = vec4f(input.aBehind.xy, room, input.aBehind.z);
        output.vClear = input.aBehind.w;
        output.vRay = vec4f(corner, -(uniform.matrix_view * world).z);
        return output;
    }
`;

const trailFragmentWGSL = /* wgsl */ `
    #include "gammaPS"
    #include "screenDepthPS"

    ${atmosphereChunks.wgsl}
    ${cloudVeilChunks.wgsl}

    uniform view_position: vec3f;
    uniform uSunDir: vec3f;
    uniform uSunColor: vec3f;
    uniform uSkyColor: vec3f;
    uniform uGroundColor: vec3f;
    uniform uDrift: vec3f;
    uniform uPixelSize: f32;
    uniform uEmissiveScale: f32;
    var uVolumeNoise: texture_3d<f32>;
    var uVolumeNoiseSampler: sampler;

    varying vStart: vec4f;
    varying vEnd: vec4f;
    varying vStartDir: vec4f;
    varying vEndDir: vec4f;
    varying vShape: vec4f;
    varying vLook: vec4f;
    varying vBehind: vec4f;
    varying vRay: vec4f;
    varying vClear: f32;

    // the noise repeats, so it is turned for no path to run along the way it does
    const trailTurn = mat3x3f(0.36, 0.48, -0.8, -0.8, 0.6, 0.0, 0.48, 0.64, 0.6);

    // the billows, of two sizes at once as they grow from one into the next
    fn trailNoise(along: vec3f, around: vec3f, octaves: vec2f, blend: f32, level: f32) -> f32 {
        let local = trailTurn * around * 0.3;
        var lumps = vec2f(0.0);
        if (blend < 1.0) { lumps += textureSampleLevel(uVolumeNoise, uVolumeNoiseSampler, along * octaves.x + local, level).gb * (1.0 - blend); }
        if (blend > 0.0) { lumps += textureSampleLevel(uVolumeNoise, uVolumeNoiseSampler, along * octaves.y + local, level).gb * blend; }
        return clamp((lumps.x * 0.62 + lumps.y * 0.38 - 0.5) * 1.8 + 0.5, 0.0, 1.0);
    }

    @fragment
    fn fragmentMain(input: FragmentInput) -> FragmentOutput {
        var output: FragmentOutput;
        let shape = input.vShape;
        let look = input.vLook;
        let startDir = input.vStartDir.xyz;
        let endDir = input.vEndDir.xyz;
        let sunDir = uniform.uSunDir;
        let pixelSize = uniform.uPixelSize;
        let reach = length(input.vRay.xyz);
        let dir = input.vRay.xyz / reach;
        let start = input.vStart.xyz;
        let end = input.vEnd.xyz;

        // the part of the ray between the two planes, and in front of what is solid
        var near = 0.0;
        var far = reach * getLinearScreenDepthFrag() / input.vRay.w;
        var slope = dot(dir, startDir);
        var at = dot(start, startDir) / select(slope, 0.00001, abs(slope) < 0.00001);
        if (slope > 0.0) { near = max(near, at); } else { far = min(far, at); }
        slope = dot(dir, endDir);
        at = dot(end, endDir) / select(slope, 0.00001, abs(slope) < 0.00001);
        if (slope > 0.0) { far = min(far, at); } else { near = max(near, at); }

        // and inside of the tube, measured from where the ray passes the closest to its middle
        let stretch = distance(start, end);
        let axis = (end - start) / stretch;
        let across = dir - axis * dot(dir, axis);
        let origin = axis * dot(start, axis) - start;
        let a = max(dot(across, across), 0.000001);
        let closest = -dot(origin, across) / a;
        let miss = origin + across * closest;
        let inside = input.vBehind.z * input.vBehind.z - dot(miss, miss);
        let halfway = sqrt(max(inside, 0.0) / a);
        near = max(near, closest - halfway);
        far = min(far, closest + halfway);

        // It is clear around the camera, starting before its near plane cuts the boxes off. Looked at along its
        // length there is a lot of smoke to see through, which the eye takes less of.
        let facing = input.vRay.w / reach;
        near = max(near, 3.2 / facing);
        let thinner = mix(0.35, 1.0, smoothstep(0.0, 0.75, sqrt(a)));
        if (inside <= 0.0 || far <= near) {
            discard;
            return output;
        }

        // fewer steps where it is small on the screen, and where there is little of it to go through
        let pixels = input.vBehind.z / (near * pixelSize);
        let widths = (far - near) / input.vBehind.z;
        let steps = i32(clamp(min(4.0 + pixels * 0.6, 20.0) * (0.2 + widths * 0.4), 3.0, 26.0));
        let stepSize = (far - near) / f32(steps);
        let jitter = fract(52.9829189 * fract(dot(pcPosition.xy, vec2f(0.06711056, 0.00583715))));

        var ahead = max(dot(dir, sunDir), 0.0);
        ahead = ahead * ahead * ahead * ahead;

        // how the light of the sun crosses the tube
        let sunAcross = sunDir - axis * dot(sunDir, axis);
        let sunSlant = max(length(sunAcross), 0.25);

        var light = vec3f(0.0);
        var through = 1.0;
        var depth = 0.0;
        var t = near + jitter * stepSize;
        var stride = stepSize;
        var found = false;
        for (var i = 0; i < steps + 10 && t < far; i++) {
            let p = dir * t;
            let here = t;
            t += stride;

            // where along the path this is, and the middle of the smoke there
            let before = max(dot(p - start, startDir), 0.0);
            let after = max(dot(end - p, endDir), 0.0);
            let s = before / max(before + after, 0.0001);
            let s2 = s * s;
            let s3 = s2 * s;
            let middle = mix(start, end, s2 * 3.0 - s3 * 2.0) + (startDir * (s3 - s2 * 2.0 + s) + endDir * (s3 - s2)) * stretch;

            let age = mix(input.vStart.w, input.vEnd.w, s);
            let radius = shape.x * (1.0 + shape.y * pow(max(age, 0.00001), shape.z));
            let wide = max(radius, here * pixelSize);
            var around = (p - middle) / wide;
            var r2 = dot(around, around);
            if (r2 >= 1.0) {
                continue;
            }
            let behind = mix(input.vBehind.x, input.vBehind.y, s);

            // the billows are as large as the smoke is wide, and there is no telling them apart in the distance
            let size = log2(max(radius, 0.1));
            let whole = floor(size);
            let octaves = vec2f(0.3, 0.15) * exp2(-whole);
            let blend = smoothstep(0.35, 0.65, size - whole);
            let level = log2(max(here * pixelSize * 48.0 / wide, 1.0));
            let along = trailTurn * (middle + uniform.view_position - uniform.uDrift) * input.vBehind.w;

            // it soon bulges and kinks as it swirls about
            let unrest = min(0.25 + age * 8.0, 1.0);
            var swirl = vec3f(-0.5);
            if (blend < 1.0) { swirl += textureSampleLevel(uVolumeNoise, uVolumeNoiseSampler, along * octaves.x * 0.21, 0.0).rgb * (1.0 - blend); }
            if (blend > 0.0) { swirl += textureSampleLevel(uVolumeNoise, uVolumeNoiseSampler, along * octaves.y * 0.21, 0.0).rgb * blend; }
            swirl *= unrest;
            around = around * 1.3 + swirl * 1.3;
            r2 = dot(around, around);
            let noise = trailNoise(along, around, octaves, blend, level);

            // eaten away from the outside, more so as it ages, and at the ends of the trail
            let tail = 1.0 - smoothstep(0.0, max(shape.w, 0.01), behind);
            let eaten = (1.0 - noise) * mix(look.x, look.y, age) + tail * 0.8 - swirl.x * 0.7;
            let body = smoothstep(eaten, eaten + mix(0.24, 0.6, age), 1.0 - r2);
            if (body <= 0.0) {
                continue;
            }

            // the first smoke is where most of the light comes from, so it is found more closely
            if (!found) {
                found = true;
                if (i > 0) {
                    stride = stepSize * 0.25;
                    t = here - stepSize + stride;
                    continue;
                }
            }

            let hides = clamp(mix(input.vStartDir.w, input.vEndDir.w, s) * (1.0 - tail), 0.0, 0.995);
            let dense = -log(1.0 - hides) * thinner * smoothstep(3.2, input.vClear, here * facing);
            let cover = through * (1.0 - exp(-dense * body * stride / wide * (radius / wide)));
            stride = min(stride * 1.3, stepSize);

            // how much smoke there is between here and the sun
            let sunward = dot(around, sunAcross) / sunSlant;
            let shade = dense * 0.7 * (sqrt(max(sunward * sunward + 1.0 - r2, 0.0)) - sunward) / sunSlant;
            var relief = 0.0;
            if (cover > 0.006) { relief = noise - trailNoise(along, around + sunDir * 0.42, octaves, blend, level); }
            var sun = (exp(-shade) * 0.7 + exp(-shade * 0.22) * 0.3) * clamp(1.0 + relief * 3.4 * min(dense, 1.0), 0.2, 1.8);
            sun *= 1.0 + ahead * 2.4 * exp(-shade * 0.5);

            let up = around.y * 0.5 + 0.5;
            let open = mix(1.0, 0.45 + 0.75 * noise, min(dense, 1.0));
            var lit = (uniform.uSunColor * sun * 0.85 + (uniform.uSkyColor * (0.45 + 0.45 * up) + uniform.uGroundColor * (0.5 - 0.4 * up)) * open) * look.w;

            // the motor lights it up from the inside
            let glow = look.z * exp(-behind / (shape.x * 14.0)) * (1.3 - noise);
            lit += vec3f(1.0, 0.42, 0.11) * glow * uniform.uEmissiveScale;

            light += cover * lit;
            depth += cover * here;
            through -= cover;
            if (through < 0.01) {
                break;
            }
        }

        let alpha = 1.0 - through;
        if (alpha < 0.002) {
            discard;
            return output;
        }
        let seen = depth / alpha;
        light = atmosphereApply(light, uniform.view_position, uniform.view_position + dir * seen, alpha);
        let uv = pcPosition.xy * uniform.screen_size.zw;
        let veil = cloudVeil(vec4f(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0, 0.0, 1.0), seen);
        output.color = vec4f(gammaCorrectOutput(light), alpha) * veil;
        return output;
    }
`;

// --------------------------------------------------------------------------------------------
// the kinds of trails

/**
 * How a kind of trail looks and spreads.
 *
 * @typedef {object} TrailKind
 * @property {number} points - The most points it keeps, which limits how long it gets.
 * @property {number} life - How long its smoke lasts, in seconds.
 * @property {number} spacing - How far apart its points are laid, in meters.
 * @property {number} width - The radius it is laid with, in meters.
 * @property {number} growth - How many times wider that gets by the end of its life.
 * @property {number} spread - How early it spreads - at an even rate for one, and mostly at first below that.
 * @property {number} fade - The exponent it fades out with over its life.
 * @property {number} gap - How far behind the emitter it has fully formed, in meters.
 * @property {number} erode0 - How much of it is eaten away by its billows when new.
 * @property {number} erode1 - How much of it is eaten away by the end of its life.
 * @property {number} streak - How drawn out its billows are along the path, with one for round ones.
 * @property {number} clear - How far from the camera it starts to thin out, so as not to blind it, in meters.
 * @property {number} wander - How far off its line it has wandered by the end of its life, in meters.
 * @property {number} drift - How much the wind carries it.
 * @property {number} heat - How brightly it is lit up from the inside right behind the emitter.
 * @property {number} albedo - How much of the light it gets it gives back.
 */

/** @type {Record<string, TrailKind>} */
export const TRAILS = {
    // the thick white smoke of a rocket motor, boiling up right behind it
    missile: {
        points: 200,
        life: 12,
        spacing: 24,
        width: 0.42,
        growth: 18,
        spread: 0.5,
        fade: 2,
        gap: 2.5,
        erode0: 0.75,
        erode1: 1.5,
        streak: 1,
        clear: 42,
        wander: 20,
        drift: 1,
        heat: 9,
        albedo: 0.74
    },

    // the thin exhaust of a jet engine
    exhaust: {
        points: 110,
        life: 2.6,
        spacing: 6,
        width: 0.55,
        growth: 1.8,
        spread: 0.6,
        fade: 1.6,
        gap: 9,
        erode0: 0.6,
        erode1: 1.1,
        streak: 3,
        clear: 10,
        wander: 1.5,
        drift: 0,
        heat: 0,
        albedo: 0.45
    },

    // the vapor the engines condense into up high, which hangs in the sky for a long time
    contrail: {
        points: 200,
        life: 20,
        spacing: 35,
        width: 0.6,
        growth: 12,
        spread: 0.75,
        fade: 2,
        gap: 45,
        erode0: 0.6,
        erode1: 1.2,
        streak: 1.6,
        clear: 32,
        wander: 14,
        drift: 1,
        heat: 0,
        albedo: 0.95
    },

    // the vapor which is wrung out of the air at the wingtips in a hard turn
    wingtip: {
        points: 48,
        life: 1.2,
        spacing: 9,
        width: 0.18,
        growth: 3.5,
        spread: 0.8,
        fade: 1.8,
        gap: 0.5,
        erode0: 0.5,
        erode1: 1.2,
        streak: 5,
        clear: 9,
        wander: 0.6,
        drift: 0,
        heat: 0,
        albedo: 0.95
    }
};

// --------------------------------------------------------------------------------------------
// the trails

// a point is a position, the time it was laid, how much the smoke hides there, and where it wanders off to
const POINT_FLOATS = 8;

// seven vec4 per stretch, as laid out in the vertex shader
const STRETCH_FLOATS = 28;

// the most stretches drawn at once
const MAX_STRETCHES = 16384;

// How far to the side a trail gives way to the camera, and the distance from the camera it starts to at, in
// meters. This takes it out of view before it gets there.
const ASIDE = 8.5;
const ASIDE_DISTANCE = 26;

// the most points any trail has
const MAX_POINTS = Math.max(...Object.values(TRAILS).map((kind) => kind.points));

/**
 * The path of something that leaves a trail of smoke.
 */
export class Trail {
    /**
     * @param {TrailKind} kind - What kind of trail it is.
     */
    constructor(kind) {
        this.kind = kind;

        // a ring of points
        this.points = new Float32Array(kind.points * POINT_FLOATS);
        this.head = 0;
        this.count = 0;

        // how much larger it is than others of its kind
        this.scale = 1;

        // held by an emitter, rather than left to fade out before it is reused
        this.owned = true;

        // the direction it gives way to the camera in when it would run into it, if it does at all
        this.aside = new Vec3();
    }

    /**
     * Whether all of the trail has faded out.
     *
     * @param {number} time - The current time.
     * @returns {boolean} True when nothing of it is left.
     */
    expired(time) {
        return this.count === 0 || time - this.newest >= this.kind.life;
    }

    /**
     * The time the newest point was laid at.
     *
     * @type {number}
     */
    get newest() {
        return this.count > 0 ? this.points[this.offsetOf(1) + 3] : -Infinity;
    }

    /**
     * Finds a point, counted from the newest one.
     *
     * @param {number} back - How many points to go back from the one laid next.
     * @returns {number} Where the point is in the ring.
     */
    offsetOf(back) {
        const { points } = this.kind;
        return ((this.head - back + points) % points) * POINT_FLOATS;
    }

    /**
     * Moves the end of the trail to the emitter, laying a new point once it has moved far enough from the last
     * one.
     *
     * @param {number} x - The x coordinate.
     * @param {number} y - The y coordinate.
     * @param {number} z - The z coordinate.
     * @param {number} time - The current time.
     * @param {number} opacity - How much the smoke hides here.
     */
    push(x, y, z, time, opacity) {
        const { points, kind } = this;

        // the newest point follows the emitter, and is left behind once it is far enough from the one before it
        let o = this.offsetOf(1);
        const prev = this.offsetOf(2);
        const spacing = kind.spacing * Math.max(this.scale, 1);
        if (
            this.count < 2 ||
            (x - points[prev]) ** 2 + (y - points[prev + 1]) ** 2 + (z - points[prev + 2]) ** 2 >= spacing * spacing
        ) {
            o = this.head * POINT_FLOATS;
            this.head = (this.head + 1) % kind.points;
            this.count = Math.min(this.count + 1, kind.points);
        }
        points[o] = x;
        points[o + 1] = y;
        points[o + 2] = z;
        points[o + 3] = time;
        points[o + 4] = opacity;

        // the way the air moves here, in large and in small eddies
        const a = x * 0.021 + z * 0.013;
        const b = y * 0.024 - x * 0.011;
        const c = z * 0.023 + y * 0.017;
        points[o + 5] = Math.sin(b + 1.3) * 0.62 + Math.sin(c * 2.7 + a) * 0.38;
        points[o + 6] = Math.sin(c + 4.1) * 0.62 + Math.sin(a * 2.9 + b) * 0.38;
        points[o + 7] = Math.sin(a + 2.2) * 0.62 + Math.sin(b * 2.6 + c) * 0.38;
    }

    /**
     * Breaks the trail, so the next point starts a new one rather than joining across a jump.
     */
    reset() {
        this.count = 0;
    }
}

/**
 * Creates the box a stretch of a trail is drawn in, across from minus one to one and along from zero to one.
 *
 * @param {AppBase} app - The application.
 * @returns {Mesh} The mesh.
 */
const createStretchMesh = (app) => {
    const mesh = new Mesh(app.graphicsDevice);
    mesh.setPositions([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0, -1, -1, 1, 1, -1, 1, 1, 1, 1, -1, 1, 1]);
    mesh.setIndices([
        0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6, 3, 0, 4, 3, 4, 7
    ]);
    mesh.update(PRIMITIVE_TRIANGLES);
    return mesh;
};

/**
 * Draws every trail with a single instanced draw call, sorted back to front.
 */
export class TrailRenderer {
    /**
     * @param {AppBase} app - The application.
     * @param {Texture} noise - The volume of noise.
     */
    constructor(app, noise) {
        const device = app.graphicsDevice;

        /** @type {Trail[]} */
        this.trails = [];
        this.time = 0;

        // the stretches of all the trails, and the same back to front
        this.stretches = new Float32Array(MAX_STRETCHES * STRETCH_FLOATS);
        this.instanceData = new Float32Array(MAX_STRETCHES * STRETCH_FLOATS);
        this.keys = new Uint32Array(MAX_STRETCHES);

        // the points of the trail being laid out - a position, an age, a direction, an opacity, and how far
        // behind the emitter it is
        this._path = new Float32Array(MAX_POINTS * 9);

        const vec4 = { components: 4, type: TYPE_FLOAT32 };
        const format = new VertexFormat(device, [
            { semantic: SEMANTIC_ATTR9, ...vec4 },
            { semantic: SEMANTIC_ATTR10, ...vec4 },
            { semantic: SEMANTIC_ATTR11, ...vec4 },
            { semantic: SEMANTIC_ATTR12, ...vec4 },
            { semantic: SEMANTIC_ATTR13, ...vec4 },
            { semantic: SEMANTIC_ATTR14, ...vec4 },
            { semantic: SEMANTIC_ATTR15, ...vec4 }
        ]);
        this.instanceBuffer = new VertexBuffer(device, format, MAX_STRETCHES, {
            usage: BUFFER_DYNAMIC,
            data: this.instanceData
        });

        const material = new ShaderMaterial({
            uniqueName: 'SplashOneTrails',
            vertexGLSL: trailVertexGLSL,
            fragmentGLSL: trailFragmentGLSL,
            vertexWGSL: trailVertexWGSL,
            fragmentWGSL: trailFragmentWGSL,
            attributes: {
                vertex_position: SEMANTIC_POSITION,
                aStart: SEMANTIC_ATTR9,
                aEnd: SEMANTIC_ATTR10,
                aStartDir: SEMANTIC_ATTR11,
                aEndDir: SEMANTIC_ATTR12,
                aShape: SEMANTIC_ATTR13,
                aLook: SEMANTIC_ATTR14,
                aBehind: SEMANTIC_ATTR15
            }
        });
        material.blendType = BLEND_PREMULTIPLIED;
        material.depthWrite = false;

        // The far side of the boxes is what is drawn, as the camera can be inside of them. That can be behind
        // something solid the smoke is in front of, which the shader looks out for instead of the depth test.
        material.cull = CULLFACE_FRONT;
        material.depthTest = false;
        material.setParameter('uVolumeNoise', noise);
        material.setParameter('uEmissiveScale', 1);
        material.update();
        this.material = material;

        this.meshInstance = new MeshInstance(createStretchMesh(app), material);
        this.meshInstance.setInstancing(this.instanceBuffer);
        this.meshInstance.instancingCount = 0;
        this.meshInstance.cull = false;

        this.entity = new Entity('Trails');
        this.entity.addComponent('render', {
            meshInstances: [this.meshInstance],
            castShadows: false,
            receiveShadows: false
        });
        app.root.addChild(this.entity);
    }

    /**
     * Sets the lighting the smoke picks up.
     *
     * @param {Vec3} sunDir - The direction towards the sun.
     * @param {Color} sunColor - The color of the sunlight, scaled by its intensity.
     * @param {Color} skyColor - The light coming from the sky.
     * @param {Color} groundColor - The light bouncing off the ground.
     */
    setLighting(sunDir, sunColor, skyColor, groundColor) {
        this.material.setParameter('uSunDir', [sunDir.x, sunDir.y, sunDir.z]);
        this.material.setParameter('uSunColor', [sunColor.r, sunColor.g, sunColor.b]);
        this.material.setParameter('uSkyColor', [skyColor.r, skyColor.g, skyColor.b]);
        this.material.setParameter('uGroundColor', [groundColor.r, groundColor.g, groundColor.b]);
    }

    /**
     * Takes a trail for an emitter to lay - one that has faded out, or a new one. Once released, it is left to
     * fade out before it is taken again, so a trail outlives what laid it.
     *
     * @param {TrailKind} kind - What kind of trail.
     * @param {number} [scale] - How much larger it is than others of its kind.
     * @returns {Trail} The trail.
     */
    acquire(kind, scale = 1) {
        let trail = this.trails.find((t) => !t.owned && t.kind === kind && t.expired(this.time));
        if (!trail) {
            trail = new Trail(kind);
            this.trails.push(trail);
        }
        trail.reset();
        trail.owned = true;
        trail.scale = scale;
        trail.aside.set(0, 0, 0);
        return trail;
    }

    /**
     * Lets go of a trail taken with {@link TrailRenderer#acquire}, leaving it to fade out.
     *
     * @param {Trail} trail - The trail.
     */
    release(trail) {
        trail.owned = false;
    }

    /**
     * Wipes every trail.
     */
    clear() {
        for (let i = 0; i < this.trails.length; i++) {
            this.trails[i].reset();
        }
    }

    /**
     * Lays out the trails for the current camera.
     *
     * @param {number} time - The current time.
     * @param {Vec3} cameraPosition - The position of the camera.
     * @param {Vec3} cameraForward - The direction the camera looks in.
     * @param {Vec3} wind - The wind, which carries the trails that drift with it.
     * @param {number} pixelSize - The size of a pixel one meter from the camera, in meters.
     */
    update(time, cameraPosition, cameraForward, wind, pixelSize) {
        this.time = time;

        // the noise the trails are made of is carried along by the wind with them
        this.material.setParameter('uDrift', [wind.x * time, wind.y * time, wind.z * time]);

        // a trail only a pixel or so wide would break up into dashes as it crosses the rows of pixels, so it is
        // kept two and a half pixels wide, and made fainter to match
        this.material.setParameter('uPixelSize', pixelSize * 1.25);

        let count = 0;
        for (let i = 0; i < this.trails.length; i++) {
            count = this._layOut(this.trails[i], count, cameraPosition, cameraForward, wind);
        }

        // back to front, the same way the particles are sorted
        const { keys, stretches, instanceData } = this;
        const sorted = keys.subarray(0, count);
        sorted.sort();
        for (let i = 0; i < count; i++) {
            const from = (sorted[i] & 0xffff) * STRETCH_FLOATS;
            const to = i * STRETCH_FLOATS;
            for (let k = 0; k < STRETCH_FLOATS; k++) {
                instanceData[to + k] = stretches[from + k];
            }
        }
        if (count > 0) {
            this.instanceBuffer.unlock(0, count * STRETCH_FLOATS * 4);
        }
        this.meshInstance.instancingCount = count;
        this.meshInstance.visible = count > 0;
    }

    /**
     * Bends the trail being laid out around the camera. The one right behind a jet can lead straight into the
     * camera following it, where it would have to end in the middle of the view.
     *
     * @param {Vec3} aside - The direction to bend it in.
     * @param {number} live - How many points it has.
     * @param {Vec3} cameraPosition - The position of the camera.
     * @private
     */
    _giveWay(aside, live, cameraPosition) {
        const path = this._path;

        // how close it gets to the camera
        let closest = Infinity;
        for (let k = 0; k < live - 1; k++) {
            const p = k * 9;
            const x = path[p] - cameraPosition.x;
            const y = path[p + 1] - cameraPosition.y;
            const z = path[p + 2] - cameraPosition.z;
            const dx = path[p + 9] - path[p];
            const dy = path[p + 10] - path[p + 1];
            const dz = path[p + 11] - path[p + 2];
            const t = math.clamp(-(x * dx + y * dy + z * dz) / (dx * dx + dy * dy + dz * dz), 0, 1);
            closest = Math.min(closest, Math.hypot(x + dx * t, y + dy * t, z + dz * t));
        }
        const amount = ASIDE * (1 - math.smoothstep(1.5, 5, closest));
        if (amount <= 0) {
            return;
        }

        // more so the nearer to the camera, but not where it comes out of the emitter
        for (let k = 1; k < live; k++) {
            const p = k * 9;
            const distance = Math.hypot(
                path[p] - cameraPosition.x,
                path[p + 1] - cameraPosition.y,
                path[p + 2] - cameraPosition.z
            );
            const by =
                amount * (1 - math.smoothstep(4, ASIDE_DISTANCE, distance)) * math.smoothstep(0, 12, path[p + 8]);
            path[p] += aside.x * by;
            path[p + 1] += aside.y * by;
            path[p + 2] += aside.z * by;
        }
    }

    /**
     * Adds the stretches of a trail which the camera can see.
     *
     * @param {Trail} trail - The trail.
     * @param {number} count - How many stretches there are so far.
     * @param {Vec3} cameraPosition - The position of the camera.
     * @param {Vec3} cameraForward - The direction the camera looks in.
     * @param {Vec3} wind - The wind.
     * @returns {number} How many stretches there are now.
     * @private
     */
    _layOut(trail, count, cameraPosition, cameraForward, wind) {
        const { points, kind, scale } = trail;
        const path = this._path;
        const time = this.time;
        const width = kind.width * scale;

        // where the points are by now, newest first
        let live = 0;
        let behind = 0;
        for (let k = 0; k < trail.count; k++) {
            const o = trail.offsetOf(k + 1);
            const seconds = time - points[o + 3];
            if (seconds >= kind.life) {
                break;
            }
            const age = seconds / kind.life;
            const wander = kind.wander * scale * age * Math.sqrt(age);
            const carried = kind.drift * seconds;
            const p = live * 9;
            path[p] = points[o] + wind.x * carried + points[o + 5] * wander;
            path[p + 1] = points[o + 1] + wind.y * carried + points[o + 6] * wander;
            path[p + 2] = points[o + 2] + wind.z * carried + points[o + 7] * wander;
            path[p + 3] = age;

            // two points on top of each other have no direction between them
            if (k > 0) {
                const step = Math.hypot(path[p] - path[p - 9], path[p + 1] - path[p - 8], path[p + 2] - path[p - 7]);
                if (step < 0.05) {
                    continue;
                }
                behind += step;
            }
            path[p + 7] = points[o + 4] * Math.pow(1 - age, kind.fade);
            path[p + 8] = behind;
            live++;
        }
        if (live < 2) {
            return count;
        }
        if (trail.aside.lengthSq() > 0) {
            this._giveWay(trail.aside, live, cameraPosition);
        }

        // the smoke forms a little behind the emitter, and once nothing lays it any more it ends in a ragged tip
        const laid = math.clamp(1 - (path[3] * kind.life - 0.05) * 4, 0, 1);
        const tip = width * (1 + kind.growth * Math.pow(path[3], kind.spread));
        const gap = math.lerp(Math.max(kind.gap * scale, tip * 1.5), kind.gap * scale, laid);

        // The direction of the path through each point, out of the ones to and from it. The closer neighbor counts
        // for more, so the end of the trail does not swing around as the newest point moves away.
        for (let k = 0; k < live; k++) {
            const p = k * 9;
            const a = Math.min(k + 1, live - 1) * 9;
            const b = Math.max(k - 1, 0) * 9;
            const la = k < live - 1 ? path[a + 8] - path[p + 8] : 0;
            const lb = k > 0 ? path[p + 8] - path[b + 8] : 0;
            const wa = la > 0 ? (lb || 1) / la : 0;
            const wb = lb > 0 ? (la || 1) / lb : 0;
            const x = (path[p] - path[a]) * wa + (path[b] - path[p]) * wb;
            const y = (path[p + 1] - path[a + 1]) * wa + (path[b + 1] - path[p + 1]) * wb;
            const z = (path[p + 2] - path[a + 2]) * wa + (path[b + 2] - path[p + 2]) * wb;
            const length = Math.hypot(x, y, z) || 1;
            path[p + 4] = x / length;
            path[p + 5] = y / length;
            path[p + 6] = z / length;
        }

        // the oldest end has just started, or is where the ring of points was cut off
        path[(live - 1) * 9 + 7] = 0;

        const { stretches, keys } = this;
        for (let k = 0; k < live - 1 && count < MAX_STRETCHES; k++) {
            const end = k * 9;
            const start = end + 9;
            if (path[start + 7] < 0.002 && path[end + 7] < 0.002) {
                continue;
            }

            // nothing of it is in front of the camera, further away than where the smoke is cleared
            const sx = path[start] - cameraPosition.x;
            const sy = path[start + 1] - cameraPosition.y;
            const sz = path[start + 2] - cameraPosition.z;
            const ex = path[end] - cameraPosition.x;
            const ey = path[end + 1] - cameraPosition.y;
            const ez = path[end + 2] - cameraPosition.z;
            const closest = 3.2 - width * (1 + kind.growth * Math.pow(path[start + 3], kind.spread));
            if (
                sx * cameraForward.x + sy * cameraForward.y + sz * cameraForward.z < closest &&
                ex * cameraForward.x + ey * cameraForward.y + ez * cameraForward.z < closest
            ) {
                continue;
            }

            const o = count * STRETCH_FLOATS;
            for (let c = 0; c < 4; c++) {
                stretches[o + c] = path[start + c];
                stretches[o + 4 + c] = path[end + c];
                stretches[o + 8 + c] = path[start + 4 + c];
                stretches[o + 12 + c] = path[end + 4 + c];
            }
            stretches[o + 16] = width;
            stretches[o + 17] = kind.growth;
            stretches[o + 18] = kind.spread;
            stretches[o + 19] = gap;
            stretches[o + 20] = kind.erode0;
            stretches[o + 21] = kind.erode1;
            stretches[o + 22] = kind.heat * laid;
            stretches[o + 23] = kind.albedo;
            stretches[o + 24] = path[start + 8];
            stretches[o + 25] = path[end + 8];
            stretches[o + 26] = 1 / kind.streak;
            stretches[o + 27] = kind.clear;

            const distance = Math.hypot(sx + ex, sy + ey, sz + ez) * 0.5;
            keys[count] = (((65535 - math.clamp(Math.floor(distance * 4), 0, 65535)) << 16) | count) >>> 0;
            count++;
        }
        return count;
    }
}
