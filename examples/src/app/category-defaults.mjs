/**
 * How the examples of a category open: on which device, until the user picks one, and whether with the
 * code pane collapsed, even if the user has it open in other examples.
 *
 * @type {Record<string, { preferredDevice?: 'webgpu' | 'webgl2', codeCollapsed?: boolean }>}
 */
export const categoryDefaults = {
    demos: { preferredDevice: 'webgpu', codeCollapsed: true }
};
