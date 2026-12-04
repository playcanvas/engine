import { Debug } from '../../core/debug.js';

/**
 * @import { AppBase } from '../app-base.js'
 * @import { TextureParser } from '../parsers/texture/texture.js'
 */

/**
 * Adds the parsers of texture file formats to the texture handler of an application, for the
 * features of texture file formats.
 *
 * @param {AppBase} app - The application.
 * @param {TextureParser[]} parsers - The parsers of the formats.
 * @param {string} featureName - The name of the feature the parsers belong to, such as
 * `featureTextureDds`.
 * @param {string} formatName - The name of the formats, such as `DDS`.
 * @ignore
 */
export const addTextureParsers = (app, parsers, featureName, formatName) => {
    const handler = app.loader.getHandler('texture');
    Debug.assert(handler, `${featureName} loads ${formatName} files with the texture handler. List TextureHandler in AppOptions#resourceHandlers.`);
    if (handler) {
        for (const parser of parsers) {
            handler.addParser(parser);
        }
    }
};
