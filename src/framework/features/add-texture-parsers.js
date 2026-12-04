/**
 * @import { AppBase } from '../app-base.js'
 * @import { TextureParser } from '../parsers/texture/texture.js'
 */

/**
 * Adds the parsers of texture file formats to the texture handler of an application, for the
 * features of texture file formats. These features require featureTextureAssets, which registers
 * the texture handler before them.
 *
 * @param {AppBase} app - The application.
 * @param {TextureParser[]} parsers - The parsers of the formats.
 * @ignore
 */
export const addTextureParsers = (app, parsers) => {
    const handler = app.loader.getHandler('texture');
    for (const parser of parsers) {
        handler.addParser(parser);
    }
};
