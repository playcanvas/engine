export default /* wgsl */`
    uniform brightnessContrastSaturation: vec3f;
    uniform gradingMixerRed: vec3f;
    uniform gradingMixerGreen: vec3f;
    uniform gradingMixerBlue: vec3f;

    // for all parameters, 1.0 is the no-change value
    fn colorGradingHDR(color: vec3f, brt: f32, sat: f32, con: f32) -> vec3f {
        // channel mixer, with the tint folded into its rows
        var colorOut = vec3f(
            dot(uniform.gradingMixerRed, color),
            dot(uniform.gradingMixerGreen, color),
            dot(uniform.gradingMixerBlue, color)
        );

        // brightness
        colorOut = colorOut * brt;

        // saturation, around the luminance, which it keeps. Over-saturation is limited to where the
        // lowest channel reaches zero, as clamping a negative channel would change the hue.
        let lum = dot(colorOut, vec3f(0.2126, 0.7152, 0.0722));
        let headroom = lum - min(colorOut.r, min(colorOut.g, colorOut.b));
        let saturation = min(sat, select(sat, max(lum / headroom, 1.0), lum > 0.0 && sat * headroom > lum));

        // contrast, in log space around the exposed middle gray, so it gives the same result at any
        // exposure. It scales the color by the change of its luminance, keeping the saturation.
        let contrast = pow(max(lum * getExposure(), 1e-6) / 0.18, con - 1.0);

        // branch free, as a branch here costs more than the code it would skip
        return mix(vec3f(lum), colorOut, saturation) * contrast;
    }

    fn applyGrading(color: vec3f, uv: vec2f) -> vec3f {
        return colorGradingHDR(color, 
            uniform.brightnessContrastSaturation.x, 
            uniform.brightnessContrastSaturation.z, 
            uniform.brightnessContrastSaturation.y);
    }
`;
