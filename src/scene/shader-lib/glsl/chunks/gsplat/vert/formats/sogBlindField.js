// Template for a SOG v3 blind field accessor, using the gsplatSogBlindVS helpers (see
// gsplat-sog-blind.js)
// Placeholders: {id}, {returnType}, {bits} (expression for the field's code), {decode}
export default /* glsl */`
{returnType} getBlind_{id}() { uint bits = {bits}; return {decode}; }
`;
