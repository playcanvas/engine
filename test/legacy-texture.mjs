import { featureLegacyTexture } from '../src/framework/features/feature-legacy-texture.js';
import { Texture } from '../src/platform/graphics/texture.js';

/**
 * Installs featureLegacyTexture for the tests of the current suite, and restores the texture after
 * them, as the feature installs globally.
 */
export const useLegacyTexture = () => {
    let descriptors;

    before(function () {
        descriptors = Object.getOwnPropertyDescriptors(Texture.prototype);
        featureLegacyTexture.install();
    });

    after(function () {
        const prototype = Texture.prototype;
        for (const name of Object.getOwnPropertyNames(prototype)) {
            const descriptor = descriptors[name];
            if (!descriptor) {
                delete prototype[name];
            } else if (Object.getOwnPropertyDescriptor(prototype, name).configurable) {
                Object.defineProperty(prototype, name, descriptor);
            }
        }
    });
};
