export default /* glsl */`
    #include "decodePS"

    uniform sampler2D sourceTexture;

    void main()
    {
        // the target has the size of the source, so each pixel reads its own texel
        vec4 color = texelFetch(sourceTexture, ivec2(gl_FragCoord.xy), 0);
        gl_FragColor = vec4(decodeGamma(color.rgb), color.a);
    }
`;
