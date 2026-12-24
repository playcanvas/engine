// Makes any StandardMaterial of the engine sit in the desert.
//
// The sun gets to it only as far as the dunes and the dust let it, its reflections show the sand below the
// horizon and the haze above it rather than nothing but sky, the lit ground sends its own light up to it, and
// it can be covered in dust, which gathers low down and on top, and takes the shine off. A material with dust
// on it has the same roughness and the same clear coat all over, without maps for them.

import { SHADERLANGUAGE_GLSL, SHADERLANGUAGE_WGSL } from 'playcanvas';

import { desertLightChunks } from './desert-light.mjs';
import { duneFieldChunks } from './dune-field.mjs';
import { hazeChunks } from './haze-effect.mjs';

/**
 * @import { Color, GraphicsDevice, StandardMaterial } from 'playcanvas'
 */

const declarationGLSL = /* glsl */ `
    ${duneFieldChunks.glsl}
    ${desertLightChunks.glsl}
    ${hazeChunks.glsl}

    // the light coming off the sand around
    uniform vec3 desertGroundColor;
    float desertDust = 0.0;
`;

const declarationWGSL = /* wgsl */ `
    ${duneFieldChunks.wgsl}
    ${desertLightChunks.wgsl}
    ${hazeChunks.wgsl}

    // the light coming off the sand around
    uniform desertGroundColor: vec3f;
    var<private> desertDust: f32 = 0.0;
`;

const lightGLSL = /* glsl */ `
    float getLightDiffuse(vec3 worldNormal, vec3 viewDir, vec3 lightDirNorm) {
        float light = max(dot(worldNormal, -lightDirNorm), 0.0);
        return light > 0.0 && dot(lightDirNorm, desertSunDirection) < -0.999 ? light * desertSun(vPositionW) : light;
    }
`;

const lightWGSL = /* wgsl */ `
    fn getLightDiffuse(worldNormal: vec3f, viewDir: vec3f, lightDirNorm: vec3f) -> f32 {
        let light = max(dot(worldNormal, -lightDirNorm), 0.0);
        if (light > 0.0 && dot(lightDirNorm, uniform.desertSunDirection) < -0.999) {
            return light * desertSun(vPositionW);
        }
        return light;
    }
`;

const ambientGLSL = /* glsl */ `
    vec3 modifyAmbient(vec3 ambient, vec3 worldNormal) {
        float up = 0.5 + 0.5 * worldNormal.y;
        return (ambient + desertSkyColor) * up + desertGroundColor * (1.0 - up);
    }

    float getReflectionOcclusion() {
        return 1.0;
    }
`;

const ambientWGSL = /* wgsl */ `
    fn modifyAmbient(ambient: vec3f, worldNormal: vec3f) -> vec3f {
        let up = 0.5 + 0.5 * worldNormal.y;
        return (ambient + uniform.desertSkyColor) * up + uniform.desertGroundColor * (1.0 - up);
    }

    fn getReflectionOcclusion() -> f32 {
        return 1.0;
    }
`;

const reflectionGLSL = /* glsl */ `
    uniform float material_reflectivity;

    // the reflections of the sky, behind the haze, and of the sand, which is darker right below, in the shadow
    vec3 calcReflection(vec3 reflDir, float roughness) {
        vec3 sky = processEnvironment(skyReflection(cubeMapProject(reflDir), roughness, litArgs_worldPosition));
        float thick = 1.0 - exp(-hazeAmount.x / hazeAmount.z / max(reflDir.y, 0.03));
        sky = mix(sky, hazeLight(reflDir, 1.0) * mix(1.0, 0.55, roughness), thick);
        vec3 ground = desertGroundColor * mix(0.3, 1.15, smoothstep(-1.0, -0.15, reflDir.y));
        float edge = 0.02 + roughness * 0.45;
        return mix(ground, sky, smoothstep(-edge, edge, reflDir.y));
    }

    void addReflection(vec3 reflDir, float roughness) {
        dReflection += vec4(calcReflection(reflDir, roughness), material_reflectivity);
    }
`;

const reflectionWGSL = /* wgsl */ `
    uniform material_reflectivity: f32;

    // the reflections of the sky, behind the haze, and of the sand, which is darker right below, in the shadow
    fn calcReflection(reflDir: vec3f, roughness: f32) -> vec3f {
        var sky = processEnvironment(skyReflection(cubeMapProject(reflDir), roughness, litArgs_worldPosition));
        let thick = 1.0 - exp(-uniform.hazeAmount.x / uniform.hazeAmount.z / max(reflDir.y, 0.03));
        sky = mix(sky, hazeLight(reflDir, 1.0) * mix(1.0, 0.55, roughness), thick);
        let ground = uniform.desertGroundColor * mix(0.3, 1.15, smoothstep(-1.0, -0.15, reflDir.y));
        let edge = 0.02 + roughness * 0.45;
        return mix(ground, sky, smoothstep(-edge, edge, reflDir.y));
    }

    fn addReflection(reflDir: vec3f, roughness: f32) {
        dReflection = dReflection + vec4f(calcReflection(reflDir, roughness), uniform.material_reflectivity);
    }
`;

// the dust on it, added once the color, the normal and the metalness of the material are known
const dustGLSL = /* glsl */ `
    // how much of it there is, its color, and the place of the object in the world, the other way round
    uniform float dustAmount;
    uniform vec3 dustColor;
    uniform mat4 dustObject;

    float dustHash(vec3 p) {
        p = fract(p * vec3(0.1031, 0.1030, 0.0973));
        p += dot(p, p.yxz + 33.33);
        return fract((p.x + p.y) * p.z);
    }

    float dustNoise(vec3 p) {
        vec3 i = floor(p);
        vec3 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        vec4 a = vec4(dustHash(i), dustHash(i + vec3(1.0, 0.0, 0.0)), dustHash(i + vec3(0.0, 1.0, 0.0)), dustHash(i + vec3(1.0, 1.0, 0.0)));
        vec4 b = vec4(dustHash(i + vec3(0.0, 0.0, 1.0)), dustHash(i + vec3(1.0, 0.0, 1.0)), dustHash(i + vec3(0.0, 1.0, 1.0)), dustHash(i + vec3(1.0)));
        vec4 c = mix(a, b, f.z);
        return mix(mix(c.x, c.y, f.x), mix(c.z, c.w, f.x), f.y);
    }

    #ifdef STD_ROUGHNESS_CONSTANT
        uniform float material_roughness;
    #endif

    void getRoughness() {
        dRoughness = 1.0;
        #ifdef STD_ROUGHNESS_CONSTANT
            dRoughness = min(material_roughness, 1.0);
        #endif
        vec3 p = (dustObject * vec4(vPositionW, 1.0)).xyz;
        desertPaint(p, normalize(mat3(dustObject) * litArgs_worldNormal));
        float streaks = dustNoise(p * vec3(14.0, 14.0, 3.0)) * 0.45 + dustNoise(p * vec3(57.0, 57.0, 17.0)) * 0.55;
        float low = 1.0 - smoothstep(0.25, 1.15, p.y);
        float top = max(litArgs_worldNormal.y, 0.0);
        float rear = smoothstep(0.2, 2.3, p.z);
        float cover = low * 0.75 + top * top * 0.32 + rear * 0.3;
        desertDust = clamp(dustAmount * cover * smoothstep(0.0, 1.0, streaks * 0.7 + cover * 0.45), 0.0, 0.92);
        litArgs_albedo = mix(litArgs_albedo, dustColor, desertDust);
        #ifdef LIT_METALNESS
            litArgs_metalness *= 1.0 - desertDust;
        #endif
        dRoughness = mix(dRoughness, 0.95, sqrt(desertDust));
    }
`;

const dustWGSL = /* wgsl */ `
    // how much of it there is, its color, and the place of the object in the world, the other way round
    uniform dustAmount: f32;
    uniform dustColor: vec3f;
    uniform dustObject: mat4x4f;

    fn dustHash(pIn: vec3f) -> f32 {
        var p = fract(pIn * vec3f(0.1031, 0.1030, 0.0973));
        p += dot(p, p.yxz + 33.33);
        return fract((p.x + p.y) * p.z);
    }

    fn dustNoise(p: vec3f) -> f32 {
        let i = floor(p);
        var f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        let a = vec4f(dustHash(i), dustHash(i + vec3f(1.0, 0.0, 0.0)), dustHash(i + vec3f(0.0, 1.0, 0.0)), dustHash(i + vec3f(1.0, 1.0, 0.0)));
        let b = vec4f(dustHash(i + vec3f(0.0, 0.0, 1.0)), dustHash(i + vec3f(1.0, 0.0, 1.0)), dustHash(i + vec3f(0.0, 1.0, 1.0)), dustHash(i + vec3f(1.0)));
        let c = mix(a, b, f.z);
        return mix(mix(c.x, c.y, f.x), mix(c.z, c.w, f.x), f.y);
    }

    #ifdef STD_ROUGHNESS_CONSTANT
        uniform material_roughness: f32;
    #endif

    fn getRoughness() {
        dRoughness = 1.0;
        #ifdef STD_ROUGHNESS_CONSTANT
            dRoughness = min(uniform.material_roughness, 1.0);
        #endif
        let p = (uniform.dustObject * vec4f(vPositionW, 1.0)).xyz;
        desertPaint(p, normalize((uniform.dustObject * vec4f(litArgs_worldNormal, 0.0)).xyz));
        let streaks = dustNoise(p * vec3f(14.0, 14.0, 3.0)) * 0.45 + dustNoise(p * vec3f(57.0, 57.0, 17.0)) * 0.55;
        let low = 1.0 - smoothstep(0.25, 1.15, p.y);
        let top = max(litArgs_worldNormal.y, 0.0);
        let rear = smoothstep(0.2, 2.3, p.z);
        let cover = low * 0.75 + top * top * 0.32 + rear * 0.3;
        desertDust = clamp(uniform.dustAmount * cover * smoothstep(0.0, 1.0, streaks * 0.7 + cover * 0.45), 0.0, 0.92);
        litArgs_albedo = mix(litArgs_albedo, uniform.dustColor, desertDust);
        #ifdef LIT_METALNESS
            litArgs_metalness *= 1.0 - desertDust;
        #endif
        dRoughness = mix(dRoughness, 0.95, sqrt(desertDust));
    }
`;

// what is painted on it below the dust, nothing unless it is given
const noPaint = {
    glsl: 'void desertPaint(vec3 p, vec3 normal) {}\n',
    wgsl: 'fn desertPaint(p: vec3f, normal: vec3f) {}\n'
};

const coatGLSL = /* glsl */ `
    uniform float material_clearCoat;

    void getClearCoat() {
        ccSpecularity = material_clearCoat * (1.0 - min(desertDust * 1.6, 1.0));
    }
`;

const coatWGSL = /* wgsl */ `
    uniform material_clearCoat: f32;

    fn getClearCoat() {
        ccSpecularity = uniform.material_clearCoat * (1.0 - min(desertDust * 1.6, 1.0));
    }
`;

/**
 * Lights a material by the desert. The ground it is lit by is set with {@link setDesertGround}.
 *
 * @param {StandardMaterial} material - The material.
 * @param {object} [dust] - The dust on it, none by default.
 * @param {number} dust.amount - How much of it, from 0 to 1.
 * @param {Color} dust.color - Its color, linear.
 * @param {{ glsl: string, wgsl: string }} [dust.paint] - The code of what is painted on it, below the dust. It is
 * a function `desertPaint` of a place and a normal in the space of the object, which changes `litArgs_albedo`.
 */
export const applyDesertLight = (material, dust) => {
    [
        {
            language: SHADERLANGUAGE_GLSL,
            chunks: {
                litUserDeclarationPS: declarationGLSL,
                lightDiffuseLambertPS: lightGLSL,
                ambientModifierPS: ambientGLSL,
                reflectionSkyPS: reflectionGLSL
            },
            onTop: (dust?.paint ?? noPaint).glsl + dustGLSL,
            onCoat: coatGLSL
        },
        {
            language: SHADERLANGUAGE_WGSL,
            chunks: {
                litUserDeclarationPS: declarationWGSL,
                lightDiffuseLambertPS: lightWGSL,
                ambientModifierPS: ambientWGSL,
                reflectionSkyPS: reflectionWGSL
            },
            onTop: (dust?.paint ?? noPaint).wgsl + dustWGSL,
            onCoat: coatWGSL
        }
    ].forEach(({ language, chunks, onTop, onCoat }) => {
        const own = material.getShaderChunks(language);
        Object.entries(chunks).forEach(([name, code]) => own.set(name, code));
        if (dust) {
            own.set('roughnessPS', onTop);
            own.set('clearCoatPS', onCoat);
        }
    });
    material.shaderChunksVersion = '3.0';
    if (dust) {
        const { amount, color } = dust;
        material.setParameter('dustAmount', amount);
        material.setParameter('dustColor', [color.r, color.g, color.b]);
    }
    material.update();
};

/**
 * Sets the light coming off the sand around whatever is lit by the desert.
 *
 * @param {GraphicsDevice} device - The graphics device.
 * @param {Color} color - The color, linear.
 */
export const setDesertGround = (device, color) => {
    device.scope.resolve('desertGroundColor').setValue([color.r, color.g, color.b]);
};
