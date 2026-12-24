export default /* wgsl */`
    #include "decodePS"

    var sourceTexture: texture_2d<f32>;

    @fragment
    fn fragmentMain(input: FragmentInput) -> FragmentOutput {
        var output: FragmentOutput;

        // the target has the size of the source, so each pixel reads its own texel
        let color = textureLoad(sourceTexture, vec2i(pcPosition.xy), 0);
        output.color = vec4f(decodeGamma3(color.rgb), color.a);
        return output;
    }
`;
