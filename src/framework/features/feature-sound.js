import { DebugHelper } from '../../core/debug.js';
import { SoundManager } from '../../platform/sound/manager.js';
import { Feature } from '../../scene/features/feature.js';
import { AudioListenerComponentSystem } from '../components/audio-listener/system.js';
import { SoundComponentSystem } from '../components/sound/system.js';
import { AudioHandler } from '../handlers/audio.js';
import { FEATURE_SOUND } from './constants.js';

/**
 * @import { AppBase } from '../app-base.js'
 */

/**
 * Sound: the {@link SoundManager} of the application, the loading of `audio` assets, and the
 * {@link SoundComponent} and {@link AudioListenerComponent}, with their component systems. Add it
 * to {@link AppOptions#features} to play sounds. The sound manager creates its audio context when
 * a sound first plays.
 *
 * @type {Feature}
 * @category Sound
 * @example
 * const options = new AppOptions();
 * options.features = [featureSound];
 */
export const featureSound = /* #__PURE__ */ new Feature({
    componentSystems: [SoundComponentSystem, AudioListenerComponentSystem],
    // creates the sound manager of the application, then the handler of audio assets, which uses it
    install: (host) => {
        const app = /** @type {AppBase} */ (host);
        app._soundManager = new SoundManager();
        app.loader.addHandler('audio', new AudioHandler(app));
    }
});
DebugHelper.setName(featureSound, FEATURE_SOUND);
