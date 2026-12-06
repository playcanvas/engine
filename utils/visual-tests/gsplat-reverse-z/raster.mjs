const pc = await import(new URL('./playcanvas.mjs', import.meta.url));
const size = 192;
const regimes = [
    { label: 'base', near: 0.1, far: 1000, scale: 1 },
    { label: 'wide', near: 0.01, far: 1000000, scale: 1 },
    { label: 'distant', near: 0.01, far: 1000000, scale: 1000 }
];
const wait = () => new Promise((resolve) => {
    setTimeout(resolve, 12);
});
const check = (ok, message) => {
    if (!ok) throw new Error(message);
};

// The generator issues the next GPU operation only when the preceding result has been consumed.
async function *inSequence(items, render) {
    for (const item of items) yield render(item);
}

function splatData(ortho, scale) {
    const rows = [];
    const add = (x, y, depth, radius, rgb) => {
        const extent = (ortho ? 3 : depth * Math.tan(Math.PI / 6)) * scale;
        const logSize = Math.log(radius * extent);
        rows.push([x * extent, y * extent, -depth * scale, 1, 0, 0, 0, logSize, logSize, logSize,
            ...rgb.map(value => (value - 0.5) / 0.2820947918), 5]);
    };
    add(-0.37, 0, 4, 0.15, [0.04, 1, 0.02]);
    add(0.37, 0, 8, 0.15, [1, 0.04, 0.02]);
    // Equal-depth, overlapping splats exercise blend-order noise away from the analytic probes.
    for (let i = 0; i < 36; i++) {
        const a = i * 2.399963;
        const r = 0.12 * Math.sqrt((i + 1) / 36);
        add(r * Math.cos(a), 0.47 + r * Math.sin(a), 6.5, 0.018,
            i % 2 ? [0.08, 0.38, 0.95] : [1, 0.64, 0.12]);
    }
    const names = 'x y z rot_0 rot_1 rot_2 rot_3 scale_0 scale_1 scale_2 f_dc_0 f_dc_1 f_dc_2 opacity'.split(' ');
    const properties = names.map((name, j) => ({ name, type: 'float', byteSize: 4, storage: Float32Array.from(rows, row => row[j]) }));
    return new pc.GSplatData([{ name: 'vertex', count: rows.length, properties }]);
}

function quad(app, name, vertex, color) {
    const material = new pc.ShaderMaterial({
        uniqueName: name,
        attributes: { aPosition: pc.SEMANTIC_POSITION },
        vertexWGSL: `attribute aPosition: vec3f;
uniform matrix_model: mat4x4f;
uniform matrix_viewProjection: mat4x4f;
@vertex fn vertexMain(input: VertexInput) -> VertexOutput {
    var output: VertexOutput;
    ${vertex}
    return output;
}`,
        fragmentWGSL: `@fragment fn fragmentMain(input: FragmentInput) -> FragmentOutput {
    var output: FragmentOutput;
    output.color = vec4f(${color}, 1.0);
    return output;
}`
    });
    material.cull = pc.CULLFACE_NONE;
    const entity = new pc.Entity(name, app);
    entity.addComponent('render', { type: 'plane', material, castShadows: false });
    app.root.addChild(entity);
    return entity;
}

function makeScene(app, projection, sort, regime) {
    const { near, far, scale } = regime;
    const ortho = projection === 'orthographic';
    const fish = projection === 'fisheye';
    const mode = sort === 'gpu' ? pc.GSPLAT_RENDERER_RASTER_GPU_SORT : pc.GSPLAT_RENDERER_RASTER_CPU_SORT;
    const splats = new pc.Entity('Shared splats', app);
    const resource = new pc.GSplatResource(app.graphicsDevice, splatData(ortho, scale));
    app.root.addChild(splats);
    splats.addComponent('gsplat', { castShadows: false });
    splats.gsplat.resource = resource;
    app.scene.gsplat.renderer = mode;
    app.scene.gsplat.fisheye = fish ? 0.65 : 0;

    const halfHeight = (ortho ? 3 : 6 * Math.tan(Math.PI / 6)) * scale;
    // Fisheye belongs to splats. Supply an independent opaque strip at the same eye-space depth.
    // Its fixed screen coverage deliberately leaves both tails of the rear splat visible.
    const wall = quad(app, 'Wall', `
    let world = uniform.matrix_model * vec4f(input.aPosition.x, input.aPosition.z, 0.0, 1.0);
    var clip = uniform.matrix_viewProjection * world;
    ${fish ? `let z = (-world.z - ${near}) / (${far}.0 - ${near});
    #ifdef REVERSE_Z
        clip.z = (1.0 - z) * clip.w;
    #else
        clip.z = z * clip.w;
    #endif` : ''}
    output.position = clip;`, '0.20, 0.22, 0.25');
    wall.setPosition(0, 0, -6 * scale);
    wall.setLocalScale(1.7 * halfHeight, 0.22 * halfHeight, 1);

    const markers = [[0.25, '1.0, 0.0, 1.0'], [0.75, '0.0, 1.0, 1.0']].map(([z, color], i) => {
        const marker = quad(app, `Witness${i}`, `output.position = vec4f(0.875 + 0.125 * input.aPosition.x,
            0.125 * input.aPosition.z, ${z}, 1.0);`, color);
        marker.render.meshInstances[0].cull = false;
        return marker;
    });
    const cameras = ['A', 'B'].map((name, i) => {
        const entity = new pc.Entity(name, app);
        const texture = new pc.Texture(app.graphicsDevice, { name, width: size, height: size, format: pc.PIXELFORMAT_RGBA8, mipmaps: false });
        const target = new pc.RenderTarget({ name, colorBuffer: texture, depth: true, stencil: false, samples: 1 });
        app.root.addChild(entity);
        entity.addComponent('camera', {
            renderTarget: target,
            layers: [pc.LAYERID_WORLD],
            nearClip: near,
            farClip: far,
            projection: ortho ? pc.PROJECTION_ORTHOGRAPHIC : pc.PROJECTION_PERSPECTIVE,
            orthoHeight: 3 * scale,
            fov: 60,
            priority: i,
            clearColor: pc.Color.BLACK
        });
        entity.camera.gammaCorrection = pc.GAMMA_NONE;
        entity.camera.toneMapping = pc.TONEMAP_NONE;
        return entity.camera;
    });
    return {
        cameras,
        mode,
        wall,
        destroy() {
            for (const cam of cameras) {
                const rt = cam.renderTarget;
                cam.entity.destroy();
                rt.destroyTextureBuffers();
                rt.destroy();
            }
            for (const entity of [wall, ...markers]) {
                const material = entity.render.material;
                entity.destroy();
                material.destroy();
            }
            splats.destroy();
            resource.destroy();
        }
    };
}

// The two fixed-clip quads exchange colors when the actual depth comparison changes.
// Exclude only their known footprint from the scene comparison.
const witness = (x, y) => x >= 174 && x < 186 && y >= 90 && y < 102;
const pixels = size * size - 12 * 12;
const delta = (a, b, i) => Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2]));
function compare(a, b, heat) {
    let changed = 0;
    for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
            const i = (y * size + x) * 4;
            const d = witness(x, y) ? 0 : delta(a, b, i);
            if (d > 3) changed++;
            if (heat) {
                heat[i] = Math.min(255, d * 12);
                heat[i + 1] = d > 3 ? 90 : 0;
                heat[i + 2] = 0;
                heat[i + 3] = 255;
            }
        }
    }
    return changed;
}
function png(bytes) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    canvas.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(bytes), size, size), 0, 0);
    return canvas.toDataURL().split(',')[1];
}
const rgb = (frame, x, y) => [...frame.slice((y * size + x) * 4, (y * size + x) * 4 + 3)];

// Locate an isolated, bright 5x5 core in each half from the no-wall control.
function probe(frame, channel, from, to) {
    let xPeak = from;
    for (let x = from + 1; x < to; x++) {
        if (rgb(frame, x, 96)[channel] > rgb(frame, xPeak, 96)[channel]) xPeak = x;
    }
    return { x: xPeak, y: 96, channel };
}
function mean(frame, p) {
    let total = 0;
    for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) total += rgb(frame, p.x + dx, p.y + dy)[p.channel];
    }
    return total / 25;
}

async function runCase(app, projection, sort, regime) {
    const scene = makeScene(app, projection, sort, regime);
    const { cameras, mode, wall } = scene;
    const layer = app.scene.layers.getLayerById(pc.LAYERID_WORLD);
    const ready = new Set();
    const order = [];
    const readyEvent = app.systems.gsplat.on('frame:ready', (cam, l, sorted, loading) => {
        if (l === layer && sorted && !loading) ready.add(cam);
    });
    const orderEvent = app.scene.on(pc.Scene.EVENT_PRERENDER, cam => order.push(cam.entity.name));
    const fails = [];
    const assertCase = (truth, reason) => {
        if (!truth && !fails.includes(reason)) fails.push(reason);
    };
    function draw() {
        ready.clear();
        order.length = 0;
        app.update(1 / 60);
        app.fire('framerender');
        app.render();
    }
    async function capture(reverse, swapped = false) {
        cameras[0].priority = swapped ? 1 : 0;
        cameras[1].priority = swapped ? 0 : 1;
        app.once('prerender', () => cameras.forEach((cam, i) => {
            cam.reverseZ = reverse[i];
        }));
        draw();
        check(order.join('') === (swapped ? 'BA' : 'AB'), `Actual draw order: ${order}`);
        const frames = await Promise.all(cameras.map(camera => camera.renderTarget.colorBuffer.read(0, 0, size, size, { immediate: true })));
        for (const [i, camera] of cameras.entries()) {
            check(ready.has(camera), 'Sort unfinished during a captured frame');
            const manager = app.renderer.gsplatDirector.camerasMap.get(camera.camera).layersMap.get(layer).gsplatManager;
            check(manager.activeRenderer === mode && manager.renderer.usesGpuSort === (sort === 'gpu'), 'Sort path fallback');
            check(camera.camera.reverseZActive === reverse[i], 'Wrong effective camera mode');
            const pixel = rgb(frames[i], 180, 96);
            assertCase(pixel.join() === (reverse[i] ? '0,255,255' : '255,0,255'), `Depth witness ${camera.entity.name} reverse=${reverse[i]}: ${pixel}`);
        }
        return frames;
    }
    const fog = app.scene.fog;
    try {
        const warmup = Array.from({ length: 180 }, (_, i) => i);
        for await (const i of inSequence(warmup, async (index) => {
            draw();
            await wait();
            return index;
        })) {
            if (i >= 3 && cameras.every(cam => ready.has(cam))) break;
        }
        check(cameras.every(cam => ready.has(cam)), 'Camera warm-up timed out');
        const mixed = [false, true];
        wall.enabled = false;
        const noWall = await capture(mixed);
        const probes = [probe(noWall[0], 1, 32, 83), probe(noWall[0], 0, 110, 157)];
        // Infer the depth reaching the production vertex fog path from two color renders.
        // With black linear fog, black clear and linear output, alpha cancels in fog / noFog.
        fog.type = pc.FOG_LINEAR;
        fog.start = 0;
        fog.end = 12 * regime.scale;
        const fogged = await capture(mixed);
        fog.type = pc.FOG_NONE;
        const depthProbes = [];
        for (const [c, frame] of noWall.entries()) {
            probes.forEach((p, j) => {
                const unattenuated = mean(frame, p);
                const expected = (j ? 8 : 4) * regime.scale;
                const measured = fog.end * (1 - mean(fogged[c], p) / unattenuated);
                const zReverse = 1 - (expected - regime.near) / (regime.far - regime.near);
                depthProbes.push({
                    camera: cameras[c].entity.name,
                    ...p,
                    expected,
                    measured,
                    ...(projection === 'fisheye' ? { referenceZReverse: zReverse, referenceEyeDepth: regime.far - (regime.far - regime.near) * zReverse } : {})
                });
                assertCase(unattenuated > 160, 'No bright splat in no-wall control');
                assertCase(Math.abs(measured - expected) <= 0.14 * regime.scale, `Fog depth ${c}/${j}: ${measured} vs ${expected}`);
            });
        }
        if (projection === 'fisheye') {
            // Record fragment position.z through a color attachment. The shipping projector,
            // vertex shader and depth conversion still run. No scene-depth texture is requested.
            const material = app.scene.gsplat.material;
            const chunks = material.getShaderChunks('wgsl');
            chunks.set('gsplatModifyPS', `
fn modifySplatColor(uv: vec2f, color: ptr<function, vec4f>) {
    let code = u32(round(pcPosition.z * 16777215.0));
    let bytes = vec3u(code & 255u, (code >> 8u) & 255u, (code >> 16u) & 255u);
    *color = vec4f(vec3f(bytes) / 255.0, 1.0);
}`);
            material.update();
            try {
                const raw = await capture(mixed);
                for (const [i, d] of depthProbes.entries()) {
                    const cam = Math.floor(i / probes.length);
                    const [r, g, b] = rgb(raw[cam], d.x, d.y);
                    d.rasterZ = (r + g * 256 + b * 65536) / 16777215;
                    const range = regime.far - regime.near;
                    d.eyeFromRaster = cam === 1 ? regime.far - range * d.rasterZ : regime.near + range * d.rasterZ;
                    assertCase(Math.abs(d.eyeFromRaster - d.expected) <= 2 * range / 16777215 + 1e-5 * regime.scale,
                        `Fisheye raster depth at ${d.camera}/${d.x}: ${d.eyeFromRaster} vs ${d.expected}`);
                }
            } finally {
                chunks.delete('gsplatModifyPS');
                material.update();
            }
        }
        wall.enabled = true;
        const refs = [];
        let noise = 0;
        const repeats = [];
        const baselines = async (reversed) => {
            const frames = [];
            for await (const pair of inSequence([false, true, false, true], swapped => capture([reversed, reversed], swapped))) {
                frames.push(...pair);
            }
            return { frames, reversed };
        };
        for await (const { frames, reversed } of inSequence([false, true], baselines)) {
            const distances = frames.flatMap((frame, i) => frames.slice(i + 1).map(other => compare(frame, other)));
            repeats.push({ reversed, pairs: distances.length, max: Math.max(...distances) });
            noise = Math.max(noise, ...distances);
            refs.push(frames[0]);
        }
        // An unstable reference is explicitly a failure. Never learn an unbounded allowance.
        // Pixel floors are fractions of the scored region, separate from the fixed 3-code delta.
        const floor = sort === 'cpu' ? 0 : Math.ceil(pixels * 0.0003);
        const cap = Math.ceil(pixels * 0.001);
        const budget = Math.min(cap, Math.max(floor, 2 * noise));
        assertCase(noise <= cap, 'Baseline exceeds the stability cap');
        const steps = [
            ['AB-NR', false, false, true], ['BA-NR', true, false, true],
            ['BA-RR', true, true, true], ['BA-RN', true, true, false],
            ['AB-RN', false, true, false], ['AB-NN', false, false, false],
            ['AB-NR-return', false, false, true]
        ];
        const comparisons = [];
        let worstChanged = -1;
        let maxMixed = -1;
        let example;
        let worstPair;
        const transition = async ([step, swapped, a, b]) => ({ step, a, b, frames: await capture([a, b], swapped) });
        for await (const { step, a, b, frames } of inSequence(steps, transition)) {
            const counts = [compare(frames[0], frames[1]), compare(frames[0], refs[+a]), compare(frames[1], refs[+b])];
            const before = frames.map(frame => mean(frame, probes[0]));
            const behind = frames.map(frame => mean(frame, probes[1]));
            const wallRed = 51;
            assertCase(before.every(v => v > 160), `${step} front splat hidden`);
            assertCase(behind.every(v => Math.abs(v - wallRed) <= 2), `${step} rear splat leaks through wall`);
            comparisons.push({ step, pair: counts[0], vsRefA: counts[1], vsRefB: counts[2], frontGreen: before, behindRed: behind });
            if (a !== b && counts[0] > maxMixed) {
                maxMixed = counts[0];
                example = a ? frames.toReversed() : frames;
            }
            const worst = Math.max(...counts);
            if (worst > worstChanged) {
                worstChanged = worst;
                const index = counts.indexOf(worst);
                worstPair = {
                    step,
                    comparison: ['pair', 'vsRefA', 'vsRefB'][index],
                    frames: index === 0 ? frames : [frames[index - 1], refs[+(index === 1 ? a : b)]]
                };
            }
        }
        assertCase(worstChanged <= budget, 'Image mismatch exceeds calibrated budget');
        const heat = new Uint8ClampedArray(size * size * 4);
        compare(...example, heat);
        const images = { normal: png(example[0]), reverse: png(example[1]), difference: png(heat), 'no-wall': png(noWall[0]) };
        compare(...worstPair.frames, heat);
        images.worst = png(heat);
        return {
            id: `${projection}-${sort}-${regime.label}`,
            projection,
            sort,
            ...regime,
            pass: fails.length === 0,
            fails,
            pixels,
            noise,
            repeats,
            budget,
            worstChanged,
            maxMixed,
            worstStep: worstPair.step,
            worstComparison: worstPair.comparison,
            depthProbes,
            comparisons,
            images
        };
    } finally {
        fog.type = pc.FOG_NONE;
        readyEvent.off();
        orderEvent.off();
        scene.destroy();
    }
}

export async function run(post, progress, expectedHead, requireHardware) {
    // the build embeds `git rev-parse --short HEAD`, whose length varies, so compare both hashes
    // over the length of the shorter one
    const revision = pc.revision ?? '';
    const length = Math.min(revision.length, expectedHead.length);
    check(/^[a-f0-9]{7,40}$/.test(revision) && revision.slice(0, length) === expectedHead.slice(0, length),
        `Unexpected engine revision: ${pc.revision}`);
    const canvas = document.querySelector('#view');
    const device = new pc.WebgpuGraphicsDevice(canvas, { antialias: false, stencil: false, powerPreference: 'high-performance' });
    await device.initWebGpu();
    check(device.isWebGPU && device.supportsReverseZ, 'Requires WebGPU with Reverse-Z');
    const info = device.gpuAdapter.info;
    const errors = [];
    device.wgpu.addEventListener('uncapturederror', e => errors.push(e.error.message));
    device.wgpu.lost.then((loss) => {
        if (loss.reason !== 'destroyed') errors.push(`Device lost: ${loss.message}`);
    });
    await post('info', {
        engineRevision: pc.revision,
        userAgent: navigator.userAgent,
        adapter: Object.fromEntries(['vendor', 'architecture', 'device', 'description', 'isFallbackAdapter'].map(k => [k, info[k]])),
        backend: 'WebGPU',
        width: size,
        height: size,
        color: 'rgba8unorm',
        depth: 'depth32float',
        samples: 1
    });
    if (requireHardware) {
        const name = [info.vendor, info.architecture, info.device, info.description].join(' ');
        check(info.isFallbackAdapter !== true && name.trim() && !/swiftshader|llvmpipe|lavapipe|warp|software/i.test(name),
            `Hardware adapter required. Browser reported: ${name}`);
    }
    const app = new pc.Application(canvas, { graphicsDevice: device });
    try {
        const matrix = regimes.flatMap(regime => ['perspective', 'orthographic', 'fisheye'].flatMap(projection => ['cpu', 'gpu'].map(sort => ({ regime, projection, sort }))));
        const render = async ({ regime, projection, sort }) => {
            progress(`${projection} / ${sort} / ${regime.label}`);
            const result = await runCase(app, projection, sort, regime);
            await device.wgpu.queue.onSubmittedWorkDone();
            await wait();
            check(!errors.length, errors.join('\n'));
            return result;
        };
        for await (const result of inSequence(matrix, render)) {
            await post('case', result);
        }
    } finally {
        app.destroy();
    }

    // reported with the finish, so that a device loss after the last case check still fails the run
    return { errors };
}
