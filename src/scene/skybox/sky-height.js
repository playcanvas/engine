import { SKYTYPE_DOME } from '../constants.js';

/**
 * Returns the height of the mesh of a dome or a box, whose width and depth are 1.
 *
 * @param {string} type - The type of the sky. One of the SKYTYPE_* constants.
 * @returns {number} The height.
 * @ignore
 */
const skyHeight = type => (type === SKYTYPE_DOME ? 0.55 : 1);

export { skyHeight };
