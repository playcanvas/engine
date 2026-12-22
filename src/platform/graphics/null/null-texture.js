/**
 * A Null implementation of the Texture.
 *
 * @ignore
 */
class NullTexture {
    destroy(device) {
    }

    propertyChanged(flag) {
    }

    loseContext() {
    }

    copy(source, options) {
        return true;
    }

    writeData(device, data, region) {
    }

    writeImage(device, source, region, sourceX, sourceY, flipY, premultiplyAlpha, generateMipmaps) {
    }

    writeElement(device, element, region, premultiplyAlpha) {
    }

    generateMipmaps(device, layer, baseMipLevel, mipLevelCount, filter) {
    }
}

export { NullTexture };
