// @config
//
// Prototype: a jittered (rotated Vogel disk) PCF shadow filter, compared to the built-in PCF and
// PCSS filters, with and without TAA. The jittered filter replaces the PCF5 shader chunk, so it is
// selected by setting the light to SHADOW_PCF5_32F and switching the filter with a global uniform.

import {
    AppBase,
    AppOptions,
    Asset,
    AssetListLoader,
    CULLFACE_NONE,
    CameraComponentSystem,
    CameraFrame,
    Color,
    Entity,
    FILLMODE_FILL_WINDOW,
    LightComponentSystem,
    Mesh,
    MeshInstance,
    MiniStats,
    Mouse,
    RESOLUTION_AUTO,
    RenderComponentSystem,
    SHADERLANGUAGE_GLSL,
    SHADERLANGUAGE_WGSL,
    SHADOW_PCF1_32F,
    SHADOW_PCF3_32F,
    SHADOW_PCF5_32F,
    SHADOW_PCSS_32F,
    ScriptComponentSystem,
    ScriptHandler,
    ShaderChunks,
    StandardMaterial,
    TEXTURETYPE_RGBP,
    TONEMAP_ACES,
    TextureHandler,
    TouchDevice,
    Vec2,
    Vec3,
    createGraphicsDevice
} from 'playcanvas';
import { CameraControls } from 'playcanvas/scripts/esm/camera-controls.mjs';

import { data, deviceType } from 'examples/context';

const canvas = /** @type {HTMLCanvasElement} */ (document.getElementById('application-canvas'));
window.focus();

const assets = {
    helipad: new Asset(
        'helipad-env-atlas',
        'texture',
        { url: './assets/cubemaps/helipad-env-atlas.png' },
        { type: TEXTURETYPE_RGBP, mipmaps: false }
    )
};

const device = await createGraphicsDevice(canvas, { deviceTypes: [deviceType] });
device.maxPixelRatio = Math.min(window.devicePixelRatio, 2);

// ------ Jittered PCF shader chunk overrides ------

// jpcfParams: x = filter (0 = built-in PCF5, 1 = jittered disk), y = tap count, z = radius in
// shadow map texels, w = noise (0 = none, 1 = interleaved gradient noise, 2 = blue noise texture,
// 3 = temporal only, the same rotation for every pixel)
// jpcfParams2: x = weights (0 = uniform, 1 = gaussian)
// The rotation is offset by blueNoiseJitter.z, which the renderer changes every frame while the
// camera jitters (TAA) and keeps at zero otherwise, so without TAA the noise is static.

const glslOverride = /* glsl */ `
uniform vec4 jpcfParams;
uniform vec4 jpcfParams2;
uniform vec4 blueNoiseJitter;
uniform sampler2D blueNoiseTex32;

float jpcfNoise() {
    float n = 0.0;
    if (jpcfParams.w > 2.5) {
        n = 0.0;
    } else if (jpcfParams.w > 1.5) {
        n = texelFetch(blueNoiseTex32, ivec2(mod(gl_FragCoord.xy, 32.0)), 0).x;
    } else if (jpcfParams.w > 0.5) {
        n = fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(0.06711056, 0.00583715))));
    } else {
        return 0.0;
    }
    return fract(n + blueNoiseJitter.z);
}

float jpcfDisk(SHADOWMAP_ACCEPT(shadowMap), vec3 shadowCoord, vec4 shadowParams) {
    int taps = int(jpcfParams.y);
    float fTaps = float(taps);
    float radius = jpcfParams.z / shadowParams.x;
    float angle = jpcfNoise() * 6.28318530718;
    float s = sin(angle);
    float c = cos(angle);
    mat2 rot = mat2(c, s, -s, c);
    bool gaussian = jpcfParams2.x > 0.5;

    float sum = 0.0;
    float weightSum = 0.0;
    for (int i = 0; i < taps; i++) {
        // Vogel disk: golden angle spiral with uniform area density
        float r = sqrt((float(i) + 0.5) / fTaps);
        float theta = float(i) * 2.39996323;
        vec2 offset = rot * (vec2(cos(theta), sin(theta)) * r);
        float w = gaussian ? exp(-2.0 * r * r) : 1.0;
        sum += w * textureShadow(shadowMap, vec3(shadowCoord.xy + offset * radius, shadowCoord.z));
        weightSum += w;
    }
    return sum / weightSum;
}

float getShadowPCF5x5(SHADOWMAP_ACCEPT(shadowMap), vec3 shadowCoord, vec4 shadowParams) {
    if (jpcfParams.x > 0.5) {
        return jpcfDisk(SHADOWMAP_PASS(shadowMap), shadowCoord, shadowParams);
    }
    return _getShadowPCF5x5(SHADOWMAP_PASS(shadowMap), shadowCoord, shadowParams.xyz);
}

float getShadowSpotPCF5x5(SHADOWMAP_ACCEPT(shadowMap), vec3 shadowCoord, vec4 shadowParams) {
    return getShadowPCF5x5(SHADOWMAP_PASS(shadowMap), shadowCoord, shadowParams);
}
`;

const wgslOverride = /* wgsl */ `
uniform jpcfParams: vec4f;
uniform jpcfParams2: vec4f;
uniform blueNoiseJitter: vec4f;
var blueNoiseTex32: texture_2d<f32>;
var blueNoiseTex32Sampler: sampler;

fn jpcfNoise() -> f32 {
    var n: f32 = 0.0;
    let mode = uniform.jpcfParams.w;
    if (mode > 2.5) {
        n = 0.0;
    } else if (mode > 1.5) {
        n = textureLoad(blueNoiseTex32, vec2i(pcPosition.xy) % vec2i(32), 0).x;
    } else if (mode > 0.5) {
        n = fract(52.9829189 * fract(dot(floor(pcPosition.xy), vec2f(0.06711056, 0.00583715))));
    } else {
        return 0.0;
    }
    return fract(n + uniform.blueNoiseJitter.z);
}

fn jpcfDisk(shadowMap: texture_depth_2d, shadowMapSampler: sampler_comparison, shadowCoord: vec3f, shadowParams: vec4f) -> f32 {
    let taps: i32 = i32(uniform.jpcfParams.y);
    let fTaps: f32 = f32(taps);
    let radius: f32 = uniform.jpcfParams.z / shadowParams.x;
    let angle: f32 = jpcfNoise() * 6.28318530718;
    let s: f32 = sin(angle);
    let c: f32 = cos(angle);
    let rot = mat2x2f(c, s, -s, c);
    let gaussian: bool = uniform.jpcfParams2.x > 0.5;

    var sum: f32 = 0.0;
    var weightSum: f32 = 0.0;
    for (var i: i32 = 0; i < taps; i++) {
        let r: f32 = sqrt((f32(i) + 0.5) / fTaps);
        let theta: f32 = f32(i) * 2.39996323;
        let offset: vec2f = rot * (vec2f(cos(theta), sin(theta)) * r);
        let w: f32 = select(1.0, exp(-2.0 * r * r), gaussian);
        sum += w * textureSampleCompareLevel(shadowMap, shadowMapSampler, shadowCoord.xy + offset * radius, shadowCoord.z);
        weightSum += w;
    }
    return sum / weightSum;
}

fn getShadowPCF5x5(shadowMap: texture_depth_2d, shadowMapSampler: sampler_comparison, shadowCoord: vec3f, shadowParams: vec4f) -> f32 {
    if (uniform.jpcfParams.x > 0.5) {
        return jpcfDisk(shadowMap, shadowMapSampler, shadowCoord, shadowParams);
    }
    return _getShadowPCF5x5(shadowMap, shadowMapSampler, shadowCoord, shadowParams.xyz);
}

fn getShadowSpotPCF5x5(shadowMap: texture_depth_2d, shadowMapSampler: sampler_comparison, shadowCoord: vec3f, shadowParams: vec4f) -> f32 {
    return getShadowPCF5x5(shadowMap, shadowMapSampler, shadowCoord, shadowParams);
}
`;

const jpcfParamsId = device.scope.resolve('jpcfParams');
const jpcfParams2Id = device.scope.resolve('jpcfParams2');
const jpcfParams = new Float32Array(4);
const jpcfParams2 = new Float32Array(4);

// ------ App ------

const createOptions = new AppOptions();
createOptions.graphicsDevice = device;
createOptions.mouse = new Mouse(document.body);
createOptions.touch = new TouchDevice(document.body);
createOptions.componentSystems = [
    RenderComponentSystem,
    CameraComponentSystem,
    LightComponentSystem,
    ScriptComponentSystem
];
createOptions.resourceHandlers = [TextureHandler, ScriptHandler];

const app = new AppBase(canvas);
app.init(createOptions);

// the shadow chunks are installed by app.init, for the language of the device only. Keep the
// built-in _getShadowPCF5x5 from the original chunk, rename its public wrappers out of
// the way and append the overrides
const overrideChunk = (language, glsl, code) => {
    const chunks = ShaderChunks.get(device, language);
    const builtIn = chunks.get('shadowPCF5PS');
    if (!builtIn) return;
    const prefix = glsl ? 'float ' : 'fn ';
    const original = builtIn
        .replace(`${prefix}getShadowPCF5x5(`, `${prefix}jpcfUnused0(`)
        .replace(`${prefix}getShadowSpotPCF5x5(`, `${prefix}jpcfUnused1(`);
    chunks.set('shadowPCF5PS', original + code);
};
overrideChunk(SHADERLANGUAGE_GLSL, true, glslOverride);
overrideChunk(SHADERLANGUAGE_WGSL, false, wgslOverride);

app.setCanvasFillMode(FILLMODE_FILL_WINDOW);
app.setCanvasResolution(RESOLUTION_AUTO);

const resize = () => app.resizeCanvas();
window.addEventListener('resize', resize);
app.on('destroy', () => {
    window.removeEventListener('resize', resize);
});

await new Promise((resolve) => {
    new AssetListLoader(Object.values(assets), app.assets).load(resolve);
});

app.start();

app.scene.envAtlas = assets.helipad.resource;
app.scene.skyboxMip = 1;
app.scene.exposure = 0.6;

// keep the ambient low, so the shadows have contrast
app.scene.skyboxIntensity = 0.35;

// ------ Procedural palm trees ------

// deterministic random numbers, so the scene is the same on each run
let seed = 1234;
const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
};
const range = (min, max) => min + (max - min) * rand();

/**
 * Accumulates triangles into flat arrays and builds a mesh from them.
 */
class MeshBuilder {
    positions = [];

    normals = [];

    indices = [];

    addVertex(p, n) {
        this.positions.push(p.x, p.y, p.z);
        this.normals.push(n.x, n.y, n.z);
        return this.positions.length / 3 - 1;
    }

    build() {
        const mesh = new Mesh(device);
        mesh.setPositions(this.positions);
        mesh.setNormals(this.normals);
        mesh.setIndices(this.indices);
        mesh.update();
        return mesh;
    }
}

const UP = new Vec3(0, 1, 0);

/**
 * Adds one frond to the builder: a drooping rachis with two rows of narrow leaflets.
 *
 * @param {MeshBuilder} mb - The builder.
 * @param {number} yaw - The direction of the frond around the crown, in radians.
 * @param {number} pitch - The initial upward angle of the frond, in radians.
 * @param {number} length - The rachis length.
 */
const addFrond = (mb, yaw, pitch, length) => {
    const rachisSteps = 48;
    const droop = range(1.2, 1.8);
    const dirH = new Vec3(Math.cos(yaw), 0, Math.sin(yaw));

    // rachis points and tangents
    const points = [];
    const tangents = [];
    const p = new Vec3();
    const step = length / rachisSteps;
    for (let i = 0; i <= rachisSteps; i++) {
        const s = i / rachisSteps;
        const a = pitch - droop * s * s;
        const t = new Vec3()
            .copy(dirH)
            .mulScalar(Math.cos(a))
            .add(new Vec3(0, Math.sin(a), 0));
        points.push(p.clone());
        tangents.push(t);
        p.add(t.clone().mulScalar(step));
    }

    // leaflets on both sides of the rachis
    const leafSegments = 4;
    for (let i = 2; i < rachisSteps; i++) {
        const s = i / rachisSteps;
        const T = tangents[i];
        const base = points[i];
        const maxLen = 0.95 * Math.pow(Math.sin(Math.PI * Math.min(1, s * 1.1)), 0.6) * (length / 4);
        const width = 0.05 + 0.03 * (1 - s);

        for (const side of [-1, 1]) {
            const S = new Vec3().cross(T, UP).normalize().mulScalar(side);
            const N = new Vec3().cross(S, T).normalize().mulScalar(side);

            // leaflet direction: sideways and forward along the rachis, raised into a V
            const forward = 0.6 + range(-0.1, 0.1);
            const raise = 0.35 + range(-0.1, 0.1);
            const D = new Vec3().copy(S).add(T.clone().mulScalar(forward)).add(N.clone().mulScalar(raise)).normalize();
            const len = maxLen * range(0.85, 1.1);
            const leafDroop = range(0.6, 1.0);

            const c = base.clone();
            for (let k = 0; k <= leafSegments; k++) {
                const u = k / leafSegments;

                // width profile, narrow at the base and pointed at the tip
                const halfWidth = width * Math.sin(Math.PI * Math.min(0.95, 0.15 + u * 0.85));
                const dir = D.clone()
                    .add(new Vec3(0, -leafDroop * u, 0))
                    .normalize();
                const W = new Vec3()
                    .copy(T)
                    .sub(dir.clone().mulScalar(dir.dot(T)))
                    .normalize();
                const n = new Vec3().cross(W, dir).normalize();
                const v0 = mb.addVertex(c.clone().add(W.clone().mulScalar(halfWidth)), n);
                mb.addVertex(c.clone().sub(W.clone().mulScalar(halfWidth)), n);
                if (k > 0) {
                    const a = v0 - 2;
                    mb.indices.push(a, a + 1, v0, a + 1, v0 + 1, v0);
                }
                c.add(dir.clone().mulScalar(len / leafSegments));
            }
        }
    }

    // a thin rachis ribbon, so the stem casts a shadow as well
    for (let i = 0; i <= rachisSteps; i++) {
        const S = new Vec3()
            .cross(tangents[i], UP)
            .normalize()
            .mulScalar(0.03 * (1 - (0.7 * i) / rachisSteps));
        const n = new Vec3().cross(S, tangents[i]).normalize();
        const v0 = mb.addVertex(points[i].clone().add(S), n);
        mb.addVertex(points[i].clone().sub(S), n);
        if (i > 0) {
            const a = v0 - 2;
            mb.indices.push(a, a + 1, v0, a + 1, v0 + 1, v0);
        }
    }
};

/**
 * Builds a slightly curved, tapered trunk mesh, and returns it with the position of its top.
 *
 * @param {number} height - The trunk height.
 * @param {Vec2} lean - The horizontal offset of the top.
 * @returns {{ mesh: Mesh, top: Vec3 }} The mesh and the top of the trunk.
 */
const buildTrunk = (height, lean) => {
    const mb = new MeshBuilder();
    const rings = 24;
    const sides = 10;
    const center = (t) => new Vec3(lean.x * t * t, height * t, lean.y * t * t);
    for (let r = 0; r <= rings; r++) {
        const t = r / rings;
        const c = center(t);
        const radius = 0.22 * (1 - 0.35 * t) * (1 + 0.06 * Math.sin(r * 2.7));
        for (let s = 0; s <= sides; s++) {
            const a = (s / sides) * Math.PI * 2;
            const n = new Vec3(Math.cos(a), 0, Math.sin(a));
            mb.addVertex(c.clone().add(n.clone().mulScalar(radius)), n);
            if (r > 0 && s > 0) {
                const i0 = r * (sides + 1) + s;
                const i1 = i0 - 1;
                const i2 = i0 - (sides + 1);
                const i3 = i2 - 1;
                mb.indices.push(i3, i1, i2, i1, i0, i2);
            }
        }
    }
    return { mesh: mb.build(), top: center(1) };
};

const leafMaterial = new StandardMaterial();
leafMaterial.diffuse = new Color(0.18, 0.42, 0.12);
leafMaterial.gloss = 0.4;
leafMaterial.metalness = 0;
leafMaterial.useMetalness = true;
leafMaterial.cull = CULLFACE_NONE;
leafMaterial.twoSidedLighting = true;
leafMaterial.update();

const trunkMaterial = new StandardMaterial();
trunkMaterial.diffuse = new Color(0.45, 0.35, 0.25);
trunkMaterial.gloss = 0.2;
trunkMaterial.useMetalness = true;
trunkMaterial.update();

const groundMaterial = new StandardMaterial();
groundMaterial.diffuse = new Color(0.85, 0.78, 0.62);
groundMaterial.gloss = 0.1;
groundMaterial.useMetalness = true;
groundMaterial.update();

const wallMaterial = new StandardMaterial();
wallMaterial.diffuse = new Color(0.9, 0.9, 0.88);
wallMaterial.gloss = 0.1;
wallMaterial.useMetalness = true;
wallMaterial.update();

/** @type {{ crown: Entity, phase: number, speed: number }[]} */
const crowns = [];

const createPalm = (x, z) => {
    const palm = new Entity('palm');
    palm.setLocalPosition(x, 0, z);
    palm.setLocalEulerAngles(0, range(0, 360), 0);
    app.root.addChild(palm);

    const { mesh: trunkMesh, top } = buildTrunk(range(4.5, 6.5), new Vec2(range(0.5, 1.5), range(-0.4, 0.4)));
    palm.addComponent('render', {
        meshInstances: [new MeshInstance(trunkMesh, trunkMaterial)]
    });

    const mb = new MeshBuilder();
    const frondCount = 13 + Math.floor(range(0, 5));
    for (let i = 0; i < frondCount; i++) {
        const yaw = (i / frondCount) * Math.PI * 2 + range(-0.2, 0.2);
        const pitch = i % 3 === 0 ? range(0.7, 1.0) : range(0.1, 0.5);
        addFrond(mb, yaw, pitch, range(3.2, 4.2));
    }

    // the crown is a child entity at the top of the trunk, which sways
    const crown = new Entity('crown');
    crown.setLocalPosition(top);
    crown.addComponent('render', {
        meshInstances: [new MeshInstance(mb.build(), leafMaterial)]
    });
    palm.addChild(crown);
    crowns.push({ crown, phase: range(0, Math.PI * 2), speed: range(0.7, 1.1) });
};

createPalm(0, 0);
createPalm(5, -3);
createPalm(-4, -4);
createPalm(-2, 5);
createPalm(6, 4);

const ground = new Entity('ground');
ground.addComponent('render', { type: 'plane', material: groundMaterial });
ground.setLocalScale(60, 1, 60);
app.root.addChild(ground);

const wall = new Entity('wall');
wall.addComponent('render', { type: 'box', material: wallMaterial });
wall.setLocalScale(24, 6, 0.5);
wall.setLocalPosition(0, 3, -9);
app.root.addChild(wall);

// ------ Camera ------

const cameraEntity = new Entity('camera');
cameraEntity.addComponent('camera', {
    clearColor: new Color(0.5, 0.6, 0.9),
    farClip: 300,
    fov: 50
});
cameraEntity.setLocalPosition(9, 6, 14);
cameraEntity.addComponent('script');
cameraEntity.script.create(CameraControls, {
    properties: {
        enableFly: false,
        focusPoint: new Vec3(0, 2, -2),
        pitchRange: new Vec2(-90, 90),
        zoomRange: new Vec2(0.5, 100)
    }
});
app.root.addChild(cameraEntity);

const cameraFrame = new CameraFrame(app, cameraEntity.camera);
cameraFrame.rendering.toneMapping = TONEMAP_ACES;

// ------ Light ------

const light = new Entity('light');
light.addComponent('light', {
    type: 'directional',
    color: new Color(1, 0.95, 0.85),
    intensity: 3,
    castShadows: true,
    shadowDistance: 40,
    numCascades: 1,
    penumbraSize: 0.04,
    shadowSamples: 16,
    shadowBlockerSamples: 16
});
app.root.addChild(light);

const miniStats = new MiniStats(app);
app.on('destroy', () => miniStats.destroy());

// ------ Settings ------

const filterTypes = {
    pcf1: SHADOW_PCF1_32F,
    pcf3: SHADOW_PCF3_32F,
    pcf5: SHADOW_PCF5_32F,
    pcss: SHADOW_PCSS_32F,
    jittered: SHADOW_PCF5_32F
};

const noiseTypes = { none: 0, ign: 1, blue: 2, temporal: 3 };

const applySettings = () => {
    const filter = data.get('data.shadow.filter');
    light.light.shadowType = filterTypes[filter];
    light.light.shadowResolution = data.get('data.shadow.resolution');
    light.light.shadowBias = data.get('data.shadow.bias');
    light.light.normalOffsetBias = data.get('data.shadow.normalBias');

    jpcfParams[0] = filter === 'jittered' ? 1 : 0;
    jpcfParams[1] = data.get('data.jittered.taps');
    jpcfParams[2] = data.get('data.jittered.radius');
    jpcfParams[3] = noiseTypes[data.get('data.jittered.noise')];
    jpcfParams2[0] = data.get('data.jittered.gaussian') ? 1 : 0;

    cameraFrame.taa.enabled = data.get('data.taa.enabled');
    cameraFrame.rendering.sharpness = data.get('data.taa.enabled') ? 0.5 : 0;
    cameraFrame.update();
};

data.set('data', {
    shadow: {
        filter: 'jittered',
        resolution: 4096,
        bias: 0.2,
        normalBias: 0.05
    },
    jittered: {
        taps: 8,
        radius: 4,
        noise: 'ign',
        gaussian: false
    },
    taa: {
        enabled: true
    },
    scene: {
        animate: true,
        sunAngle: 53
    }
});

data.on('*:set', applySettings);
applySettings();

// ------ Update ------

let time = 0;
app.on('update', (/** @type {number} */ dt) => {
    if (data.get('data.scene.animate')) {
        time += dt;
    }

    // gentle sway of the crowns
    for (const { crown, phase, speed } of crowns) {
        const t = time * speed + phase;
        crown.setLocalEulerAngles(2.5 * Math.sin(t * 1.3), 4 * Math.sin(t * 0.37), 3 * Math.sin(t));
    }

    light.setLocalEulerAngles(data.get('data.scene.sunAngle'), 35, 0);

    // the uniforms are global, set them each frame
    jpcfParamsId.setValue(jpcfParams);
    jpcfParams2Id.setValue(jpcfParams2);
});
