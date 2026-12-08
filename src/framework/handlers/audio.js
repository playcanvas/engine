import { Debug } from '../../core/debug.js';
import { hasFeature } from '../../scene/features/constants.js';
import { FEATURE_SOUND } from '../features/constants.js';
import { AudioParser } from '../parsers/audio.js';
import { ResourceHandler } from './handler.js';

/**
 * @import { AppBase } from '../app-base.js'
 */

/**
 * Resource handler for the `audio` asset type. Decodes any audio format the browser supports, such
 * as MP3, OGG and WAV, into a {@link Sound} through the application's {@link SoundManager}.
 *
 * @category Asset
 */
class AudioHandler extends ResourceHandler {
    /**
     * Create a new AudioHandler instance.
     *
     * @param {AppBase} app - The running {@link AppBase}.
     * @ignore
     */
    constructor(app) {
        super(app, 'audio');

        Debug.assert(hasFeature(app.graphicsDevice, FEATURE_SOUND), 'The audio handler is installed by featureSound. Add it to AppOptions#features instead of listing the handler in AppOptions#resourceHandlers.');

        // read by AudioParser via this.handler
        this.manager = app.soundManager;
        Debug.assert(this.manager, 'AudioHandler cannot be created without sound manager');

        this.addParser(new AudioParser());
    }
}

export { AudioHandler };
