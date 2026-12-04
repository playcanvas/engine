import { Debug } from '../../core/debug.js';

/**
 * @import { AppBase } from '../app-base.js'
 * @import { TextureParser } from '../parsers/texture/texture.js'
 */

/**
 * Adds the parser of a texture file format to the texture handler of an application, for the
 * features of texture file formats.
 *
 * @param {AppBase} app - The application.
 * @param {TextureParser} parser - The parser of the format.
 * @param {string} featureName - The name of the feature the parser belongs to, such as
 * `featureTextureDds`.
 * @param {string} formatName - The name of the format, such as `DDS`.
 * @ignore
 */
export const addTextureParser = (app, parser, featureName, formatName) => {
    const handler = app.loader.getHandler('texture');
    Debug.assert(handler, `${featureName} loads ${formatName} files with the texture handler. List TextureHandler in AppOptions#resourceHandlers.`);
    handler?.addParser(parser);
};
