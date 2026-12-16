// A triangle that covers the view: its corners are given in clip space, so the camera's matrices
// don't move it
attribute vec2 vertex_position;

varying vec2 ndc;

void main(void) {
    gl_Position = vec4(vertex_position, 0.0, 1.0);
    ndc = vertex_position;
}
