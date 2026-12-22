// @config
//
// This example renders a crowd of animated characters using a {accent:VAT} (Vertex Animation
// Texture). Instead of animating a skeleton per character, the skinned position and normal of every
// vertex is baked into a texture, and the vertex shader interpolates between two frames of it. The
// whole crowd becomes a single instanced draw call of a {accent:VatRenderer}, with only a world
// matrix, a frame and a tint per character, which is what makes ten thousand of them affordable.
//
// With {accent:Blending} on, the characters cross fade between walking and posing. Each one gets a
// random tint from a custom per instance color.
//
// Use the {accent:Convert GLB} button to bake any glb with a single skinned mesh and animations
// into the format used here, with {accent:VatBaker}.
//
// @credit
// title: Low Poly Lumberjack
// author: Daz
// source: https://sketchfab.com/3d-models/low-poly-lumberjack-a93a29105fc44bf594f8100b7726bcec
// license: CC BY 4.0 (http://creativecommons.org/licenses/by/4.0/)

import {
    ADDRESS_REPEAT,
    AppBase,
    AppOptions,
    Asset,
    AssetListLoader,
    Color,
    DEVICETYPE_NULL,
    Entity,
    FILLMODE_FILL_WINDOW,
    ImageSky,
    Keyboard,
    Mouse,
    NullGraphicsDevice,
    PIXELFORMAT_SRGBA8,
    RESOLUTION_AUTO,
    SEMANTIC_COLOR,
    SEMANTIC_NORMAL,
    SEMANTIC_POSITION,
    SEMANTIC_TEXCOORD0,
    SHADOW_PCF3_32F,
    ShaderMaterial,
    StandardMaterial,
    TEXTURETYPE_RGBP,
    TONEMAP_ACES,
    TYPE_UINT8,
    Texture,
    TouchDevice,
    VatBaker,
    VatHandler,
    VatRenderer,
    VatResource,
    Vec2,
    Vec3,
    createGraphicsDevice,
    featureAnim,
    featureBackground,
    featureGltfAssets,
    featureLights,
    featureRender,
    featureScripts,
    featureTextureAssets,
    math
} from 'playcanvas';
import { CameraControls } from 'playcanvas/scripts/esm/camera-controls.mjs';

import { data, deviceType } from 'examples/context';

const canvas = /** @type {HTMLCanvasElement} */ (document.getElementById('application-canvas'));
window.focus();

// the height of a character in world units - the baked data is normalized to be one unit tall
const CHARACTER_HEIGHT = 1.8;

// the largest number of characters the crowd can grow to
const MAX_CHARACTERS = 10000;

// the size of the square area the crowd walks around in
const AREA_SIZE = 150;

// the duration of the cross fade between animations, in seconds
const FADE_DURATION = 0.4;

const gfxOptions = {
    deviceTypes: [deviceType]
};

const device =
    deviceType === DEVICETYPE_NULL ? new NullGraphicsDevice(canvas) : await createGraphicsDevice(canvas, gfxOptions);
device.maxPixelRatio = Math.min(window.devicePixelRatio, 2);

const createOptions = new AppOptions();
createOptions.graphicsDevice = device;
createOptions.mouse = new Mouse(document.body);
createOptions.touch = new TouchDevice(document.body);
createOptions.keyboard = new Keyboard(document.body);

// featureAnim loads the animations of a glb, which the baker needs
createOptions.features = [
    featureTextureAssets,
    featureGltfAssets,
    featureAnim,
    featureLights,
    featureScripts,
    featureRender,
    featureBackground
];

const app = new AppBase(canvas);
app.init(createOptions);

// VAT assets are an extra, so the application registers their handler
app.loader.addHandler('vat', new VatHandler(app));

app.setCanvasFillMode(FILLMODE_FILL_WINDOW);
app.setCanvasResolution(RESOLUTION_AUTO);

const resize = () => app.resizeCanvas();
window.addEventListener('resize', resize);
app.on('destroy', () => {
    window.removeEventListener('resize', resize);
});

const assets = {
    helipad: new Asset(
        'helipad-env-atlas',
        'texture',
        { url: './assets/cubemaps/table-mountain-env-atlas.png' },
        { type: TEXTURETYPE_RGBP, mipmaps: false }
    ),
    ground: new Asset(
        'ground',
        'texture',
        { url: './assets/textures/coast_sand_rocks_02_diff_1k.jpg' },
        { srgb: true }
    ),
    lumberjack: new Asset('lumberjack', 'vat', { url: './assets/vat/lumberjack.vat' })
};

await new Promise((resolve) => {
    new AssetListLoader(Object.values(assets), app.assets).load(resolve);
});

app.start();

// environment lighting, used by the StandardMaterial version of the characters and the ground
const sky = new ImageSky({ envLighting: assets.helipad.resource });
app.scene.environment.sky = sky;
app.scene.environment.intensity = 0.7;
app.scene.background.sky = sky;
app.scene.background.intensity = 0.7;
app.scene.background.setBlurLevel(2);
app.scene.exposure = 1.2;
app.scene.ambientLight = new Color(0.15, 0.16, 0.2);

// the ground the characters walk on
const groundMaterial = new StandardMaterial();
groundMaterial.diffuseMap = assets.ground.resource;
groundMaterial.diffuseMapTiling.set(20, 20);
groundMaterial.diffuseMap.addressU = ADDRESS_REPEAT;
groundMaterial.diffuseMap.addressV = ADDRESS_REPEAT;
groundMaterial.roughness = 0.8;
groundMaterial.metalness = 0;
groundMaterial.useMetalness = true;
groundMaterial.update();

const ground = new Entity('Ground');
ground.addComponent('render', {
    type: 'plane',
    material: groundMaterial,
    castShadows: false
});
ground.setLocalScale(AREA_SIZE * 2, 1, AREA_SIZE * 2);
app.root.addChild(ground);

// the sun, which the custom shader material of the characters also takes its lighting from
const light = new Entity('DirectionalLight');
light.addComponent('light', {
    type: 'directional',
    color: new Color(1, 0.95, 0.85),
    intensity: 2,
    castShadows: true,
    shadowType: SHADOW_PCF3_32F,
    shadowDistance: 40,
    numCascades: 2,
    shadowResolution: 2048
});
light.setEulerAngles(-45, 30, 0);
app.root.addChild(light);

const camera = new Entity('Camera');
camera.addComponent('camera', {
    clearColor: new Color(0.4, 0.45, 0.5),
    toneMapping: TONEMAP_ACES,
    farClip: 400
});
camera.addComponent('script');
app.root.addChild(camera);

const cameraControls = /** @type {CameraControls} */ (camera.script.create(CameraControls));
cameraControls.pitchRange = new Vec2(-90, -2);
cameraControls.zoomRange = new Vec2(1, 300);

// --------------------------------------------------------------------------------------------
// A cheap custom material: a single directional light over a hemispherical ambient. It includes the
// engine's transformCoreVS and normalCoreVS chunks, which the VatRenderer replaces with the VAT ones,
// and declares the per instance attributes, which the engine does not supply to a ShaderMaterial.
// The tint of each character arrives in vertex_color.

const vertexGLSL = /* glsl */ `
    #include "transformCoreVS"

    attribute vec2 aUv0;
    varying vec2 vUv0;

    #ifndef SHADOW_PASS
        #include "normalCoreVS"

        attribute vec4 vertex_color;
        varying vec3 vNormalW;
        varying vec3 vTint;
    #endif

    void main(void) {
        mat4 modelMatrix = getModelMatrix();
        vec4 worldPos = modelMatrix * vec4(getLocalPosition(vertex_position.xyz), 1.0);

        #ifndef SHADOW_PASS
            vNormalW = normalize(getNormalMatrix(modelMatrix) * getLocalNormal(vertex_normal));

            // the tint is stored in gamma space
            vTint = pow(vertex_color.rgb, vec3(2.2));
        #endif

        vUv0 = aUv0;
        gl_Position = matrix_viewProjection * worldPos;
    }
`;

const vertexWGSL = /* wgsl */ `
    #include "transformCoreVS"

    attribute aUv0: vec2f;
    varying vUv0: vec2f;

    #ifndef SHADOW_PASS
        #include "normalCoreVS"

        attribute vertex_color: vec4f;
        varying vNormalW: vec3f;
        varying vTint: vec3f;
    #endif

    @vertex
    fn vertexMain(input: VertexInput) -> VertexOutput {
        var output: VertexOutput;

        let modelMatrix: mat4x4f = getModelMatrix();
        let worldPos: vec4f = modelMatrix * vec4f(getLocalPosition(vertex_position.xyz), 1.0);

        #ifndef SHADOW_PASS
            output.vNormalW = normalize(getNormalMatrix(modelMatrix) * getLocalNormal(vertex_normal));

            // the tint is stored in gamma space
            output.vTint = pow(vertex_color.rgb, vec3f(2.2));
        #endif

        output.vUv0 = aUv0;
        output.position = uniform.matrix_viewProjection * worldPos;
        return output;
    }
`;

const fragmentGLSL = /* glsl */ `
    #include "gammaPS"
    #include "tonemappingPS"
    #include "fogPS"

    #ifdef SHADOW_PASS
        #include "shadowCasterPS"
    #endif

    varying vec2 vUv0;

    #ifndef SHADOW_PASS
        varying vec3 vNormalW;
        varying vec3 vTint;

        uniform sampler2D uAlbedoMap;
        uniform vec3 uLightDirection;   // direction the light travels in
        uniform vec3 uLightColor;
        uniform vec3 uAmbientSky;       // ambient arriving from above
        uniform vec3 uAmbientGround;    // ambient bounced back from below
    #endif

    void main(void) {
        #ifdef SHADOW_PASS
            gl_FragColor = getShadowOutput();
        #else
            vec3 albedo = texture2D(uAlbedoMap, vUv0).rgb * vTint;
            vec3 normal = normalize(vNormalW);

            float lambert = max(dot(normal, -uLightDirection), 0.0);
            vec3 ambient = mix(uAmbientGround, uAmbientSky, normal.y * 0.5 + 0.5);
            vec3 color = albedo * (ambient + uLightColor * lambert);

            color = toneMap(addFog(color));
            gl_FragColor = vec4(gammaCorrectOutput(color), 1.0);
        #endif
    }
`;

const fragmentWGSL = /* wgsl */ `
    #include "gammaPS"
    #include "tonemappingPS"
    #include "fogPS"

    #ifdef SHADOW_PASS
        #include "shadowCasterPS"
    #endif

    varying vUv0: vec2f;

    #ifndef SHADOW_PASS
        varying vNormalW: vec3f;
        varying vTint: vec3f;

        var uAlbedoMap: texture_2d<f32>;
        var uAlbedoMapSampler: sampler;
        uniform uLightDirection: vec3f;   // direction the light travels in
        uniform uLightColor: vec3f;
        uniform uAmbientSky: vec3f;       // ambient arriving from above
        uniform uAmbientGround: vec3f;    // ambient bounced back from below
    #endif

    @fragment
    fn fragmentMain(input: FragmentInput) -> FragmentOutput {
        var output: FragmentOutput;

        #ifdef SHADOW_PASS
            output.color = getShadowOutput();
        #else
            let albedo: vec3f = textureSample(uAlbedoMap, uAlbedoMapSampler, input.vUv0).rgb * input.vTint;
            let normal: vec3f = normalize(input.vNormalW);

            let lambert: f32 = max(dot(normal, -uniform.uLightDirection), 0.0);
            let ambient: vec3f = mix(uniform.uAmbientGround, uniform.uAmbientSky, vec3f(normal.y * 0.5 + 0.5));
            var color: vec3f = albedo * (ambient + uniform.uLightColor * lambert);

            color = toneMap(addFog(color));
            output.color = vec4f(gammaCorrectOutput(color), 1.0);
        #endif

        return output;
    }
`;

// stands in for the albedo of data baked without one
const whiteTexture = new Texture(device, {
    name: 'white',
    width: 1,
    height: 1,
    format: PIXELFORMAT_SRGBA8,
    mipmaps: false,
    levels: [new Uint8Array([255, 255, 255, 255])]
});

/**
 * Creates the material the characters are rendered with. A new material is created for each
 * renderer, as the renderer configures it for its resource and blending option.
 *
 * @param {VatResource} resource - The resource rendered with the material.
 * @returns {StandardMaterial|ShaderMaterial} The material.
 */
const createMaterial = (resource) => {
    const albedo = resource.albedoTexture ?? whiteTexture;

    if (data.get('data.material') === 'standard') {
        const material = new StandardMaterial();
        material.diffuseMap = albedo;
        material.roughness = 0.6;
        material.metalness = 0;
        material.useMetalness = true;

        // the per instance tint in SEMANTIC_COLOR multiplies the diffuse color
        material.diffuseVertexColor = true;
        material.vertexColorGamma = true;
        return material;
    }

    const material = new ShaderMaterial({
        uniqueName: 'VatCharacterShader',
        vertexGLSL,
        fragmentGLSL,
        vertexWGSL,
        fragmentWGSL,
        attributes: {
            vertex_position: SEMANTIC_POSITION,
            vertex_normal: SEMANTIC_NORMAL,
            vertex_color: SEMANTIC_COLOR,
            aUv0: SEMANTIC_TEXCOORD0,
            ...VatRenderer.instanceAttributes
        }
    });
    material.setParameter('uAlbedoMap', albedo);

    // hemispherical ambient in linear space - cool from the sky above, warm bounce from the sandy
    // ground below
    material.setParameter('uAmbientSky', [0.45 ** 2.2, 0.5 ** 2.2, 0.62 ** 2.2]);
    material.setParameter('uAmbientGround', [0.34 ** 2.2, 0.29 ** 2.2, 0.22 ** 2.2]);
    return material;
};

const _lightColor = new Color();

/**
 * Supplies the custom shader material with the direction and color of the sun.
 *
 * @param {ShaderMaterial} material - The material.
 */
const updateLighting = (material) => {
    const sun = light.light;
    const direction = sun.direction;
    material.setParameter('uLightDirection', [direction.x, direction.y, direction.z]);
    _lightColor.copy(sun.color).linear();
    material.setParameter('uLightColor', [
        _lightColor.r * sun.intensity,
        _lightColor.g * sun.intensity,
        _lightColor.b * sun.intensity
    ]);
};

// --------------------------------------------------------------------------------------------
// the characters

// a vat asset has no resource type of its own, as the VAT classes live in extras
let resource = /** @type {VatResource} */ (assets.lumberjack.resource);

/** @type {VatResource|null} the resource baked from a picked glb, owned by the example */
let bakedResource = null;

/** @type {VatRenderer|null} */
let renderer = null;

/** @type {StandardMaterial|ShaderMaterial|null} */
let material = null;

/** @type {ArrayBuffer|null} the baked container, for saving */
let bakedData = null;

// the file name the baked data is saved as
let savedName = 'lumberjack.vat';

// per character state driving the crowd, allocated up front to avoid allocations while it walks
const headings = new Float32Array(MAX_CHARACTERS);
const turnRates = new Float32Array(MAX_CHARACTERS);
const walkSpeeds = new Float32Array(MAX_CHARACTERS);
const nextChange = new Float32Array(MAX_CHARACTERS);
const posing = new Uint8Array(MAX_CHARACTERS);
let crowdInitialized = 0;

const _position = new Vec3();

/**
 * Returns the index of an animation by name, or the first animation when the data has none of that
 * name, as baked data can hold any animations.
 *
 * @param {string} name - The name of the animation.
 * @returns {number} The index of the animation.
 */
const animationIndex = (name) => Math.max(0, resource.getAnimationIndex(name));

/**
 * Switches the animation of a character, with a cross fade when the renderer blends.
 *
 * @param {number} i - The index of the character.
 * @param {number} animation - The index of the animation.
 * @param {number} speed - The playback speed.
 * @param {number} time - The time to start the animation at.
 */
const playAnimation = (i, animation, speed, time) => {
    if (renderer.blending) {
        renderer.crossFade(i, animation, FADE_DURATION, speed, true, time);
    } else {
        renderer.setAnimation(i, animation, speed, true, time);
    }
};

/**
 * Fills the tint of characters - a random color each, or white when tinting is off.
 *
 * @param {number} start - The first character to tint.
 * @param {number} end - The character after the last one to tint.
 */
const tintCharacters = (start, end) => {
    const tint = renderer.getInstanceArray('tint');
    const random = data.get('data.tint');
    for (let i = start; i < end; i++) {
        const hue = Math.random() * Math.PI * 2;
        tint[i * 4] = random ? 255 * (0.85 + 0.15 * Math.cos(hue)) : 255;
        tint[i * 4 + 1] = random ? 255 * (0.85 + 0.15 * Math.cos(hue + 2.1)) : 255;
        tint[i * 4 + 2] = random ? 255 * (0.85 + 0.15 * Math.cos(hue + 4.2)) : 255;
        tint[i * 4 + 3] = 255;
    }
    renderer.markInstanceDataDirty();
};

/**
 * Grows or shrinks the crowd, giving any newly added characters a random position, walking speed,
 * size, tint and animation phase.
 *
 * @param {number} count - The number of characters.
 */
const setCrowdCount = (count) => {
    renderer.count = count;

    const walk = animationIndex('Walk');

    for (let i = crowdInitialized; i < count; i++) {
        headings[i] = Math.random() * Math.PI * 2;
        turnRates[i] = (Math.random() - 0.5) * 0.6;
        walkSpeeds[i] = 1.4 + Math.random() * 0.8;
        nextChange[i] = 3 + Math.random() * 12;
        posing[i] = 0;

        // the playback speed is tied to the walking speed to limit foot sliding, and starting the
        // animation at a random time stops the crowd from moving in lock step
        renderer.setAnimation(i, walk, walkSpeeds[i] * 0.75, true, Math.random() * 10);
        renderer.setScale(i, CHARACTER_HEIGHT * (0.9 + Math.random() * 0.2));
        renderer.setPosition(i, _position.set((Math.random() - 0.5) * AREA_SIZE, 0, (Math.random() - 0.5) * AREA_SIZE));
        renderer.setEulerAngles(i, 0, headings[i] * math.RAD_TO_DEG, 0);
    }

    if (count > crowdInitialized) {
        tintCharacters(crowdInitialized, count);
    }
    crowdInitialized = Math.max(crowdInitialized, count);
};

/**
 * Sets up either a single character or the walking crowd, and frames it with the camera.
 */
const applyMode = () => {
    if (!renderer) {
        return;
    }

    crowdInitialized = 0;

    if (data.get('data.mode') === 'single') {
        renderer.count = 1;
        renderer.setPosition(0, Vec3.ZERO);
        renderer.setEulerAngles(0, 0, 0, 0);
        renderer.setScale(0, CHARACTER_HEIGHT);
        renderer.setAnimation(0, data.get('data.animation'), data.get('data.speed'));
        tintCharacters(0, 1);

        camera.setPosition(2.3, 1.8, 3.7);
        cameraControls.focusPoint = new Vec3(0, CHARACTER_HEIGHT * 0.45, 0);
    } else {
        setCrowdCount(data.get('data.count'));

        camera.setPosition(0, 14, 34);
        cameraControls.focusPoint = new Vec3(0, 1, 0);
    }
};

/**
 * Copies the characters of one renderer to another of the same resource: their transforms, tints
 * and animations. A cross fade in progress continues as its target animation.
 *
 * @param {VatRenderer} from - The renderer to copy from.
 * @param {VatRenderer} to - The renderer to copy to.
 */
const copyCharacters = (from, to) => {
    const count = from.count;
    to.count = count;

    to.positions.set(from.positions.subarray(0, count * 3));
    to.rotations.set(from.rotations.subarray(0, count * 4));
    to.scales.set(from.scales.subarray(0, count));
    to.markTransformsDirty();

    to.getInstanceArray('tint').set(from.getInstanceArray('tint').subarray(0, count * 4));
    to.markInstanceDataDirty();

    for (let i = 0; i < count; i++) {
        to.setAnimation(i, from.getAnimation(i), from.getSpeed(i), from.getLoop(i), from.getTime(i));
    }
};

/**
 * Creates the renderer of the characters, with a new material. It is recreated when the resource,
 * the material type or the blending option changes.
 *
 * @param {boolean} [keepCharacters] - Whether to carry the characters and the camera over from the
 * current renderer, rather than setting the mode up afresh.
 */
const createRenderer = (keepCharacters = false) => {
    const oldRenderer = renderer;
    const oldMaterial = material;

    material = createMaterial(resource);
    renderer = new VatRenderer(app, resource, {
        material,
        capacity: data.get('data.mode') === 'single' ? 1 : data.get('data.count'),
        blending: data.get('data.blending'),

        // a color per character, which both materials multiply their albedo by
        instanceFields: [{ name: 'tint', semantic: SEMANTIC_COLOR, components: 4, type: TYPE_UINT8, normalize: true }]
    });
    renderer.entity.render.castShadows = data.get('data.shadows');
    app.root.addChild(renderer.entity);

    if (keepCharacters && oldRenderer) {
        copyCharacters(oldRenderer, renderer);
    }
    oldRenderer?.destroy();
    oldMaterial?.destroy();

    // let the animation drop down know what is available
    data.set(
        'data.animationNames',
        resource.animations.map((animation) => animation.name)
    );
    if (data.get('data.animation') >= resource.animations.length) {
        data.set('data.animation', 0);
    }

    if (!keepCharacters || !oldRenderer) {
        applyMode();
    }
};

// walk the crowd around the area, wrapping it at the edges, and let characters stop to pose now and
// then
app.on('update', (dt) => {
    if (!renderer) {
        return;
    }

    if (material instanceof ShaderMaterial) {
        updateLighting(material);
    }

    if (data.get('data.mode') === 'crowd') {
        // the speed slider scales the time of the whole crowd - its walking, posing and animations
        dt *= data.get('data.speed');

        const half = AREA_SIZE * 0.5;
        const count = renderer.count;
        const positions = renderer.positions;
        const rotations = renderer.rotations;
        const walk = animationIndex('Walk');
        const pose = animationIndex('Poses');

        for (let i = 0; i < count; i++) {
            // slow down while fading to the pose, and speed up while fading back to walking
            const weight = renderer.getFadeWeight(i);
            const moving = posing[i] ? (weight > 0 ? 1 - weight : 0) : weight > 0 ? weight : 1;

            headings[i] += turnRates[i] * dt * moving;
            const distance = walkSpeeds[i] * dt * moving;

            // write the transforms directly, which is cheaper than a call per character
            let x = positions[i * 3] + Math.sin(headings[i]) * distance;
            let z = positions[i * 3 + 2] + Math.cos(headings[i]) * distance;
            if (x > half) x -= AREA_SIZE;
            if (x < -half) x += AREA_SIZE;
            if (z > half) z -= AREA_SIZE;
            if (z < -half) z += AREA_SIZE;
            positions[i * 3] = x;
            positions[i * 3 + 2] = z;

            // a rotation around the y-axis
            rotations[i * 4 + 1] = Math.sin(headings[i] * 0.5);
            rotations[i * 4 + 3] = Math.cos(headings[i] * 0.5);

            // occasionally stop to pose, and later walk on
            nextChange[i] -= dt;
            if (nextChange[i] <= 0 && walk !== pose) {
                posing[i] = 1 - posing[i];
                if (posing[i]) {
                    playAnimation(i, pose, 1, Math.random() * 5);
                    nextChange[i] = 3 + Math.random() * 3;
                } else {
                    playAnimation(i, walk, walkSpeeds[i] * 0.75, Math.random());
                    nextChange[i] = 6 + Math.random() * 10;
                }
            }
        }

        renderer.markTransformsDirty();
    }

    renderer.update(dt);
});

// --------------------------------------------------------------------------------------------
// the baker, turning a glb the user picks into the VAT format used above

/**
 * Saves a VAT container as a file download.
 *
 * @param {ArrayBuffer} container - The container.
 * @param {string} filename - The name of the file.
 */
const saveVat = (container, filename) => {
    const url = URL.createObjectURL(new Blob([container], { type: 'application/octet-stream' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.click();
    URL.revokeObjectURL(url);
};

data.on('glb:selected', async (file) => {
    data.set('data.status', 'Baking…');
    savedName = `${file.name.replace(/\.(glb|gltf)$/i, '')}.vat`;

    const url = URL.createObjectURL(file);
    const asset = new Asset(file.name, 'gltf', { url: url, filename: file.name });

    try {
        app.assets.add(asset);
        await new Promise((resolve, reject) => {
            asset.once('load', resolve);
            asset.once('error', reject);
            app.assets.load(asset);
        });

        const container = await new VatBaker(app).bake(asset.resource, {
            fps: data.get('data.fps'),
            embedAlbedo: data.get('data.embedTexture')
        });

        // display the result right away, which also exercises the round trip through the container
        const baked = await VatResource.fromArrayBuffer(device, container);
        resource = baked;
        createRenderer();

        // the previously baked resource is no longer rendered
        bakedResource?.destroy();
        bakedResource = baked;
        bakedData = container;

        const size = (container.byteLength / (1024 * 1024)).toFixed(2);
        data.set('data.status', `${resource.animations.length} animations, ${size} MB`);
        data.set('data.converted', true);
    } catch (error) {
        console.error(error);
        data.set('data.status', error.message);
    } finally {
        asset.unload();
        app.assets.remove(asset);
        URL.revokeObjectURL(url);
    }
});

data.on('vat:save', () => {
    if (bakedData) {
        saveVat(bakedData, savedName);
    }
});

// --------------------------------------------------------------------------------------------
// control panel handling

data.on('data.mode:set', applyMode);

data.on('data.count:set', (count) => {
    if (renderer && data.get('data.mode') === 'crowd') {
        setCrowdCount(count);
    }
});

data.on('data.animation:set', (animation) => {
    if (renderer && data.get('data.mode') === 'single') {
        playAnimation(0, animation, data.get('data.speed'), 0);
    }
});

data.on('data.speed:set', (speed) => {
    if (renderer && data.get('data.mode') === 'single') {
        renderer.setSpeed(0, speed);
    }
});

data.on('data.shadows:set', (shadows) => {
    if (renderer) {
        renderer.entity.render.castShadows = shadows;
    }
});

data.on('data.tint:set', () => {
    if (renderer) {
        tintCharacters(0, renderer.count);
    }
});

// the material and the blending option are fixed for the life of a renderer, so recreate it, and
// keep the characters and the camera as they are
const recreateRenderer = () => {
    if (renderer) {
        createRenderer(true);
    }
};
data.on('data.material:set', recreateRenderer);
data.on('data.blending:set', recreateRenderer);

data.set('data', {
    mode: 'crowd',
    material: 'shader',
    animation: 0,
    animationNames: [],
    speed: 1,
    count: 2000,
    shadows: true,
    blending: true,
    tint: true,
    fps: 10,
    embedTexture: true,
    converted: false,
    status: 'Pick a glb with a single skinned mesh'
});

if (resource) {
    createRenderer();
} else {
    data.set('data.status', 'Failed to load the character, bake a glb instead');
}
