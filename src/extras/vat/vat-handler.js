import { ResourceHandler } from '../../framework/handlers/handler.js';
import { Http } from '../../platform/net/http.js';
import { readVatContainer } from './vat-container.js';
import { VatResource, decodeVatAlbedo } from './vat-resource.js';

/**
 * @import { AppBase } from '../../framework/app-base.js'
 * @import { Asset } from '../../framework/asset/asset.js'
 * @import { ResourceHandlerCallback } from '../../framework/handlers/handler.js'
 * @import { VatData } from './vat-container.js'
 */

/**
 * Resource handler for the `vat` asset type, which loads a VAT (Vertex Animation Texture) container
 * written by the {@link VatBaker} into a {@link VatResource}. It is not registered by default -
 * add it to the {@link ResourceLoader} of the application before loading `vat` assets.
 *
 * @category Graphics
 * @example
 * app.loader.addHandler('vat', new VatHandler(app));
 *
 * const asset = new Asset('character', 'vat', { url: 'character.vat' });
 * app.assets.add(asset);
 * app.assets.load(asset);
 */
class VatHandler extends ResourceHandler {
    /**
     * Create a new VatHandler instance.
     *
     * @param {AppBase} app - The running {@link AppBase}.
     */
    constructor(app) {
        super(app, 'vat');
    }

    /**
     * Fetches and parses the container, and decodes its embedded albedo image, which can only be
     * done asynchronously, so that {@link open} can create the resource synchronously.
     *
     * @param {string | {load: string, original: string}} url - The URL of the resource to load.
     * @param {ResourceHandlerCallback} callback - The callback used when the resource is loaded or
     * an error occurs.
     * @param {Asset} [asset] - Optional asset that is passed by ResourceLoader.
     * @ignore
     */
    load(url, callback, asset) {
        const original = typeof url === 'string' ? url : url.original;
        this.fetch(url, Http.ResponseType.ARRAY_BUFFER, (err, response) => {
            if (err) {
                callback(`Error loading vat resource: ${original} [${err}]`);
                return;
            }

            // contents supplied by a bundle can be a view of a part of a larger buffer
            const buffer = ArrayBuffer.isView(response) ?
                response.buffer.slice(response.byteOffset, response.byteOffset + response.byteLength) :
                response;

            /** @type {VatData} */
            let data;
            try {
                data = readVatContainer(buffer);
            } catch (e) {
                callback(`Error parsing vat resource: ${original} [${e.message}]`);
                return;
            }

            decodeVatAlbedo(data).then((albedoImage) => {
                callback(null, { data, albedoImage });
            }, (e) => {
                callback(`Error decoding the albedo of vat resource: ${original} [${e}]`);
            });
        }, asset);
    }

    /**
     * Creates the {@link VatResource} from the loaded data.
     *
     * @param {string} url - The URL of the resource.
     * @param {{ data: VatData, albedoImage: ImageBitmap|null }} data - The data from {@link load}.
     * @returns {VatResource} The created resource.
     * @ignore
     */
    open(url, data) {
        return new VatResource(this.app.graphicsDevice, data.data, data.albedoImage);
    }
}

export { VatHandler };
