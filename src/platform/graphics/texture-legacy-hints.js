// How to replace each part of the deprecated texture API of engine V2, for the messages of the
// debug builds: those of featureLegacyTexture, and those of the texture without it. Only messages
// use it, so release builds drop it.

/**
 * How to replace each method and property of the deprecated texture API, as one or more
 * sentences.
 *
 * @type {Record<string, string>}
 * @ignore
 */
const textureReplacements = {
    lock: 'Use Texture#write to write a typed array to a mip level of the texture, and Texture#getSource to get the data last written to it.',
    unlock: 'Use Texture#write to write a typed array to a mip level of the texture.',
    setSource: 'Use Texture#write to write an image, canvas or other browser source, calling Texture#resize first when the size of the texture changes, or VideoTexture to show a video.',
    upload: 'Use Texture#write to write the texture again, or VideoTexture to show a video.',
    getSource: 'Use Texture#getSource(options), passing the mip level, and the face of a cubemap or the layer of an array texture, as options.',
    read: 'Use Texture#read(options), passing the region as the x, y, width and height options.',
    pot: 'Use math.isPowerOfTwo on the width and the height of the texture.'
};

export { textureReplacements };
