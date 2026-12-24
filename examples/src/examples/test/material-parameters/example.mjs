// @config
//
// Parameters set on a material with and without a type. From the left, the columns are a
// ShaderMaterial, a StandardMaterial with a replaced shader chunk, and a LitMaterial, all using the
// same color, array of weights, texture and cubemap.
//
// The parameters of the top row have no type, and are applied for each draw. Those of the middle row
// have one, and are stored in the uniform buffer and the bind group of the material. The two rows
// have to look the same. The bottom row uses the materials of the middle one, with the color and the
// texture overridden on the mesh instances.
//
// @flag HIDDEN

import {
    AppBase,
    AppOptions,
    Asset,
    AssetListLoader,
    Color,
    DEVICETYPE_NULL,
    Entity,
    FILLMODE_FILL_WINDOW,
    LitMaterial,
    NullGraphicsDevice,
    RESOLUTION_AUTO,
    SEMANTIC_NORMAL,
    SEMANTIC_POSITION,
    ShaderMaterial,
    StandardMaterial,
    UNIFORMTYPE_FLOAT,
    UNIFORMTYPE_TEXTURE2D,
    UNIFORMTYPE_TEXTURECUBE,
    UNIFORMTYPE_VEC3,
    createGraphicsDevice,
    featureCubemapAssets,
    featureLights,
    featureRender,
    featureTextureAssets
} from 'playcanvas';

import { deviceType } from 'examples/context';

/**
 * @import { Material } from 'playcanvas'
 */

const canvas = /** @type {HTMLCanvasElement} */ (document.getElementById('application-canvas'));
window.focus();

const device =
    deviceType === DEVICETYPE_NULL
        ? new NullGraphicsDevice(canvas)
        : await createGraphicsDevice(canvas, { deviceTypes: [deviceType] });
device.maxPixelRatio = Math.min(window.devicePixelRatio, 2);

const createOptions = new AppOptions();
createOptions.graphicsDevice = device;
createOptions.features = [featureTextureAssets, featureCubemapAssets, featureLights, featureRender];

const app = new AppBase(canvas);
app.init(createOptions);
app.setCanvasFillMode(FILLMODE_FILL_WINDOW);
app.setCanvasResolution(RESOLUTION_AUTO);

const resize = () => app.resizeCanvas();
window.addEventListener('resize', resize);
app.on('destroy', () => {
    window.removeEventListener('resize', resize);
});

const faces = ['posx', 'negx', 'posy', 'negy', 'posz', 'negz'].map(
    (face) => new Asset(face, 'texture', { url: `./assets/cubemaps/xmas_faces/xmas_${face}.png` })
);
const assets = {
    checkerboard: new Asset('checkerboard', 'texture', { url: './assets/textures/checkerboard-black-white.png' }),
    colors: new Asset('colors', 'texture', { url: './assets/textures/colors.webp' })
};

/**
 * @param {Asset[]} list - The assets to load.
 * @returns {Promise<void>} Resolves when they are loaded.
 */
const load = (list) =>
    new Promise((resolve) => {
        new AssetListLoader(list, app.assets).load(() => resolve());
    });
await load([...faces, ...Object.values(assets)]);

const cubemap = new Asset('cubemap', 'cubemap', null, { textures: faces.map((face) => face.id) });
cubemap.loadFaces = true;
await load([cubemap]);

app.start();

const camera = new Entity('camera');
camera.addComponent('camera', { clearColor: new Color(0.1, 0.1, 0.12) });
camera.setLocalPosition(0, 0, 8.5);
app.root.addChild(camera);

// The lit materials are black, and only have a normal to use when they are lit
const light = new Entity('light');
light.addComponent('light', { type: 'directional' });
app.root.addChild(light);

// The color of a surface with the given world space normal, which all materials output unlit
const surfaceGLSL = /* glsl */ `
    uniform vec3 uColor;
    uniform float uWeights[3];
    uniform sampler2D uPattern;
    uniform samplerCube uSky;

    vec3 getSurface(vec3 normal) {
        vec3 pattern = texture2D(uPattern, normal.xy * 0.5 + 0.5).rgb;
        float amount = pattern.r * uWeights[0] + pattern.g * uWeights[1] + pattern.b * uWeights[2];
        return uColor * amount + textureCube(uSky, normal).rgb * 0.5;
    }
`;

const surfaceWGSL = /* wgsl */ `
    uniform uColor: vec3f;
    uniform uWeights: array<f32, 3>;
    var uPattern: texture_2d<f32>;
    var uPatternSampler: sampler;
    var uSky: texture_cube<f32>;
    var uSkySampler: sampler;

    fn getSurface(normal: vec3f) -> vec3f {
        let pattern = textureSample(uPattern, uPatternSampler, normal.xy * 0.5 + 0.5).rgb;
        let amount = pattern.r * uniform.uWeights[0].element + pattern.g * uniform.uWeights[1].element + pattern.b * uniform.uWeights[2].element;
        return uniform.uColor * amount + textureSample(uSky, uSkySampler, normal).rgb * 0.5;
    }
`;

const createShaderMaterial = () =>
    new ShaderMaterial({
        uniqueName: 'MaterialParameters',
        attributes: {
            aPosition: SEMANTIC_POSITION,
            aNormal: SEMANTIC_NORMAL
        },
        vertexGLSL: /* glsl */ `
            attribute vec3 aPosition;
            attribute vec3 aNormal;
            uniform mat4 matrix_viewProjection;
            uniform mat4 matrix_model;
            varying vec3 vNormal;

            void main(void) {
                vNormal = (matrix_model * vec4(aNormal, 0.0)).xyz;
                gl_Position = matrix_viewProjection * matrix_model * vec4(aPosition, 1.0);
            }
        `,
        fragmentGLSL: /* glsl */ `
            #include "gammaPS"
            varying vec3 vNormal;
            ${surfaceGLSL}

            void main(void) {
                gl_FragColor = vec4(gammaCorrectOutput(getSurface(normalize(vNormal))), 1.0);
            }
        `,
        vertexWGSL: /* wgsl */ `
            attribute aPosition: vec3f;
            attribute aNormal: vec3f;
            uniform matrix_viewProjection: mat4x4f;
            uniform matrix_model: mat4x4f;
            varying vNormal: vec3f;

            @vertex fn vertexMain(input: VertexInput) -> VertexOutput {
                var output: VertexOutput;
                output.vNormal = (uniform.matrix_model * vec4f(input.aNormal, 0.0)).xyz;
                output.position = uniform.matrix_viewProjection * uniform.matrix_model * vec4f(input.aPosition, 1.0);
                return output;
            }
        `,
        fragmentWGSL: /* wgsl */ `
            #include "gammaPS"
            varying vNormal: vec3f;
            ${surfaceWGSL}

            @fragment fn fragmentMain(input: FragmentInput) -> FragmentOutput {
                var output: FragmentOutput;
                output.color = vec4f(gammaCorrectOutput(getSurface(normalize(input.vNormal))), 1.0);
                return output;
            }
        `
    });

const createStandardMaterial = () => {
    const material = new StandardMaterial();
    material.diffuse = new Color(0, 0, 0);
    material.specular = new Color(0, 0, 0);
    material.shaderChunksVersion = '2.26';
    material.getShaderChunks('glsl').set(
        'emissivePS',
        /* glsl */ `
        ${surfaceGLSL}
        void getEmission() {
            dEmission = getSurface(normalize(vNormalW));
        }
    `
    );
    material.getShaderChunks('wgsl').set(
        'emissivePS',
        /* wgsl */ `
        ${surfaceWGSL}
        fn getEmission() {
            dEmission = getSurface(normalize(vNormalW));
        }
    `
    );
    material.update();
    return material;
};

const createLitMaterial = () => {
    const material = new LitMaterial();
    material.shaderChunkGLSL = /* glsl */ `
        #include "litShaderCorePS"
        ${surfaceGLSL}
        void evaluateFrontend() {
            litArgs_emission = getSurface(normalize(vNormalW));
            litArgs_albedo = vec3(0.0);
            litArgs_specularity = vec3(0.0);
            litArgs_worldNormal = normalize(vNormalW);
            litArgs_ao = 1.0;
            litArgs_opacity = 1.0;
        }
    `;
    material.shaderChunkWGSL = /* wgsl */ `
        #include "litShaderCorePS"
        ${surfaceWGSL}
        fn evaluateFrontend() {
            litArgs_emission = getSurface(normalize(vNormalW));
            litArgs_albedo = vec3f(0.0);
            litArgs_specularity = vec3f(0.0);
            litArgs_worldNormal = normalize(vNormalW);
            litArgs_ao = 1.0;
            litArgs_opacity = 1.0;
        }
    `;
    material.update();
    return material;
};

const weights = [0.2, 0.3, 0.5];

/**
 * @param {Material} material - The material to use.
 * @param {number} column - The column of the sphere.
 * @param {number} row - The row of the sphere.
 * @returns {Entity} The sphere.
 */
const createSphere = (material, column, row) => {
    const sphere = new Entity();
    sphere.addComponent('render', { type: 'sphere', material });
    sphere.setLocalPosition((column - 1) * 2.4, (1 - row) * 1.9, 0);
    sphere.setLocalScale(1.7, 1.7, 1.7);
    app.root.addChild(sphere);
    return sphere;
};

/** @type {Material[]} */
const materials = [];
[createShaderMaterial, createStandardMaterial, createLitMaterial].forEach((createMaterial, column) => {
    // Without a type
    const untyped = createMaterial();
    untyped.setParameter('uWeights[0]', weights);
    untyped.setParameter('uPattern', assets.colors.resource);
    untyped.setParameter('uSky', cubemap.resource);
    createSphere(untyped, column, 0);

    // With a type
    const typed = createMaterial();
    typed.setParameter('uColor', [1, 1, 1], UNIFORMTYPE_VEC3);
    typed.setParameter('uWeights[0]', weights, UNIFORMTYPE_FLOAT);
    typed.setParameter('uPattern', assets.colors.resource, UNIFORMTYPE_TEXTURE2D);
    typed.setParameter('uSky', cubemap.resource, UNIFORMTYPE_TEXTURECUBE);
    createSphere(typed, column, 1);

    // The same material, with parameters overridden on the mesh instance, by name only
    const [meshInstance] = createSphere(typed, column, 2).render.meshInstances;
    meshInstance.setParameter('uColor', [0.1, 0.8, 0.3]);
    meshInstance.setParameter('uPattern', assets.checkerboard.resource);

    materials.push(untyped, typed);
});

let time = 0;
app.on('update', (/** @type {number} */ dt) => {
    time += dt;

    // The color is animated the same way with and without a type, and needs no update of the material
    const color = [0.6 + 0.4 * Math.sin(time), 0.5, 0.6 - 0.4 * Math.sin(time)];
    materials.forEach((material) => material.setParameter('uColor', color));
});
