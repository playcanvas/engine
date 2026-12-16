// A triangle that covers the view: its corners are given in clip space, so the camera's matrices
// don't move it
attribute vertex_position: vec2f;

varying ndc: vec2f;

@vertex
fn vertexMain(input: VertexInput) -> VertexOutput {
    var output: VertexOutput;
    output.position = vec4f(input.vertex_position, 0.0, 1.0);
    output.ndc = input.vertex_position;
    return output;
}
