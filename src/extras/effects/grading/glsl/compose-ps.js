export default /* glsl */`
    uniform vec3 brightnessContrastSaturation;
    uniform vec3 gradingMixerRed;
    uniform vec3 gradingMixerGreen;
    uniform vec3 gradingMixerBlue;

    // for all parameters, 1.0 is the no-change value
    vec3 colorGradingHDR(vec3 color, float brt, float sat, float con) {
        // channel mixer, with the tint folded into its rows
        color = vec3(dot(gradingMixerRed, color), dot(gradingMixerGreen, color), dot(gradingMixerBlue, color));

        // brightness
        color = color * brt;

        // saturation, around the luminance, which it keeps. Over-saturation is limited to where the
        // lowest channel reaches zero, as clamping a negative channel would change the hue.
        float lum = dot(color, vec3(0.2126, 0.7152, 0.0722));
        float headroom = lum - min(color.r, min(color.g, color.b));
        sat = min(sat, lum > 0.0 && sat * headroom > lum ? max(lum / headroom, 1.0) : sat);

        // contrast, in log space around the exposed middle gray, so it gives the same result at any
        // exposure. It scales the color by the change of its luminance, keeping the saturation.
        float contrast = pow(max(lum * getExposure(), 1e-6) / 0.18, con - 1.0);

        // branch free, as a branch here costs more than the code it would skip
        return mix(vec3(lum), color, sat) * contrast;
    }

    vec3 applyGrading(vec3 color, vec2 uv) {
        return colorGradingHDR(color, 
            brightnessContrastSaturation.x, 
            brightnessContrastSaturation.z, 
            brightnessContrastSaturation.y);
    }
`;
