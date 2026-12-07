import { Http } from '../../platform/net/http.js';
import { AnimEvents } from '../anim/evaluator/anim-events.js';
import { glbAnimations } from './glb/animations.js';
import { GlbParser } from './glb-parser.js';
import { getGlbResourceExtensions } from './glb-resource-extension.js';

/**
 * Parser for glb {@link AnimTrack} resources.
 *
 * @ignore
 */
class GlbAnimationParser {
    canParse(context) {
        return context.ext === 'glb';
    }

    load(url, callback, asset) {
        const original = typeof url === 'string' ? url : url.original;
        this.handler.fetch(url, Http.ResponseType.ARRAY_BUFFER, (err, response) => {
            if (err) {
                callback(`Error loading animation resource: ${original} [${err}]`);
            } else {
                // the animations only need the nodes, so the meshes are not created, nor decoded.
                // The registered extensions that decode buffer views, such as the one decoding meshopt
                // compressed animation data, take part
                const options = { ...asset?.options, skipMeshes: true };
                const extensions = [glbAnimations, ...getGlbResourceExtensions(this.handler._loader).filter(extension => extension.decodeBufferView || extension.skipBuffer)];
                GlbParser.parse('filename.glb', '', response, this.handler.device, this.handler.assets, options, extensions, (err, parseResult) => {
                    if (err) {
                        callback(err);
                    } else {
                        const animations = parseResult.animations;
                        if (asset?.data?.events) {
                            for (let i = 0; i < animations.length; i++) {
                                animations[i].events = new AnimEvents(Object.values(asset.data.events));
                            }
                        }
                        parseResult.destroy();
                        callback(null, animations);
                    }
                });
            }
        }, asset);
    }
}

export { GlbAnimationParser };
