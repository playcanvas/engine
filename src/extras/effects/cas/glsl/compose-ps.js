// Contrast Adaptive Sharpening (CAS) is used to apply the sharpening. It's based on AMD's
// FidelityFX CAS, WebGL implementation: https://www.shadertoy.com/view/wtlSWB. It sharpens the
// rendered image itself, so it runs on the scene sample at COMPOSESLOT_SCENE, after the fringing
// and ahead of the other effects, which avoids a separate render pass. CAS expects LDR input, so
// an HDR scene is mapped to LDR around it (CAS_HDR).
export default /* glsl */`
    uniform float sharpness;

    // reversible LDR <-> HDR tone mapping, as CAS needs LDR input. It is the reversible tone mapping
    // (Karis) of the exposed color, which the sharpening adapts to, so it sharpens the same at any
    // exposure. For exposure e, c * e / (1 + max(c * e)) is computed as c / (1 / e + max(c)), which
    // saves scaling each sample.
    #ifdef CAS_HDR
        vec3 toSDR(vec3 c, float invExposure) { return c / (invExposure + max(c.r, max(c.g, c.b))); }
        vec3 toHDR(vec3 c, float invExposure) { return c * (invExposure / max(1.0 - max(c.r, max(c.g, c.b)), 1e-4)); }
    #else
        vec3 toSDR(vec3 c, float invExposure) { return c; }
        vec3 toHDR(vec3 c, float invExposure) { return c; }
    #endif

    vec4 applyCas(vec4 scene, vec2 uv) {
        float x = sceneTextureSize.z;
        float y = sceneTextureSize.w;

        // the guard only avoids a division by a zero exposure, as physical camera settings reach
        // exposures well below 1e-6
        float invExposure = 1.0 / max(getExposure(), 1e-20);

        // sample 4 neighbors around the already sampled pixel, and convert it to SDR
        vec3 a = toSDR(texture2DLod(sceneTexture, uv + vec2(0.0, -y), 0.0).rgb, invExposure);
        vec3 b = toSDR(texture2DLod(sceneTexture, uv + vec2(-x, 0.0), 0.0).rgb, invExposure);
        vec3 c = toSDR(scene.rgb, invExposure);
        vec3 d = toSDR(texture2DLod(sceneTexture, uv + vec2(x, 0.0), 0.0).rgb, invExposure);
        vec3 e = toSDR(texture2DLod(sceneTexture, uv + vec2(0.0, y), 0.0).rgb, invExposure);

        // apply the sharpening
        float min_g = min(a.g, min(b.g, min(c.g, min(d.g, e.g))));
        float max_g = max(a.g, max(b.g, max(c.g, max(d.g, e.g))));
        float sharpening_amount = sqrt(min(1.0 - max_g, min_g) / max(max_g, 1e-4));
        float w = sharpening_amount * sharpness;
        vec3 res = (w * (a + b + d + e) + c) / (4.0 * w + 1.0);

        #ifdef CAS_HDR
            // Limit the brightening to half way from the pixel's value to 1, per channel. Near 1 the
            // inverse tone mapping expands an overshoot by orders of magnitude, into fireflies. The
            // limit caps the exposed HDR result at 1 + 2x the pixel's value, and leaves the
            // overshoot of darker colors unchanged.
            res = min(res, 0.5 + 0.5 * c);
        #endif

        // remove negative colors
        res = max(res, 0.0);

        // convert back to HDR, keeping the scene alpha
        return vec4(toHDR(res, invExposure), scene.a);
    }
`;
