import { Debug } from '../../core/debug.js';
import { EventHandler } from '../../core/event-handler.js';
import { math } from '../../core/math/math.js';
import { Listener } from './listener.js';

const CONTEXT_STATE_RUNNING = 'running';

/**
 * Window events that can carry the user activation needed to start the AudioContext. Which of
 * them do depends on the browser and the gesture: on iOS, a tap's touchstart never does but its
 * pointerup and touchend do, and a drag carries none at all. So the manager listens to all of
 * them until the context runs.
 */
const USER_INPUT_EVENTS = [
    'click', 'keydown', 'mousedown', 'pointerup', 'touchend', 'touchstart'
];

/**
 * The SoundManager is used to load and play audio. It also applies system-wide settings like
 * global volume, suspend and resume.
 *
 * There is one per application at `app.soundManager`. It owns the Web Audio `context` that
 * every {@link SoundInstance} plays through and the listener from which positional sounds are
 * heard, applies the master {@link volume} on top of each instance's own, and `suspend` and
 * `resume` silence and restart all audio at once, for example when the page loses focus.
 *
 * @category Sound
 */
class SoundManager extends EventHandler {
    /**
     * @type {AudioContext|null}
     * @private
     */
    _context = null;

    /**
     * @type {() => void}
     * @private
     */
    _unlockHandlerFunc;

    /** @private */
    _userSuspended = false;

    /**
     * Whether a resume of the context is waiting to complete.
     *
     * @type {boolean}
     * @private
     */
    _resuming = false;

    /**
     * The listener associated with this manager.
     *
     * @type {Listener}
     */
    listener;

    /** @private */
    _volume = 1;

    /**
     * Create a new SoundManager instance.
     */
    constructor() {
        super();

        this._unlockHandlerFunc = this._unlockHandler.bind(this);
        this.listener = new Listener(this);
    }

    /**
     * Sets the global volume for the manager. All {@link SoundInstance}s will scale their volume
     * with this volume. Valid between [0, 1].
     *
     * @type {number}
     */
    set volume(volume) {
        volume = math.clamp(volume, 0, 1);
        this._volume = volume;
        this.fire('volumechange', volume);
    }

    /**
     * Gets the global volume for the manager.
     *
     * @type {number}
     */
    get volume() {
        return this._volume;
    }

    get suspended() {
        return this._userSuspended;
    }

    /**
     * Get the Web Audio API context. Returns null if the environment does not support the Web
     * Audio API.
     *
     * @type {AudioContext|null}
     * @ignore
     */
    get context() {
        // lazy create the AudioContext
        if (!this._context) {
            const AudioContextCtor =
                (typeof AudioContext !== 'undefined' && AudioContext) ||
                (typeof webkitAudioContext !== 'undefined' && webkitAudioContext);

            if (!AudioContextCtor) {
                Debug.warnOnce('No support for Web Audio API found');
                return null;
            }

            this._context = new AudioContextCtor();

            if (this._context.state !== CONTEXT_STATE_RUNNING) {
                this._registerUnlockListeners();
            }
        }

        return this._context;
    }

    suspend() {
        if (!this._userSuspended) {
            this._userSuspended = true;
            if (this._context && this._context.state === CONTEXT_STATE_RUNNING) {
                this._suspend();
            }
        }
    }

    resume() {
        if (this._userSuspended) {
            this._userSuspended = false;
            if (this._context && this._context.state !== CONTEXT_STATE_RUNNING) {
                this._resume();
            }
        }
    }

    destroy() {
        this.fire('destroy');

        const context = this._context;
        if (context) {
            this._removeUnlockListeners();
            context.close();
            this._context = null;
            this._resuming = false;
        }
    }

    // resume the sound context
    _resume() {
        const context = this._context;
        if (!context) return;

        // Every attempt has to call resume, as only a call made during a user gesture can start
        // the context. A call made without one is not rejected: Safari holds its promise until the
        // context runs, then settles every held promise at once. So only the first waiting call
        // follows up, or each would fire its own resume event.
        const resume = context.resume();
        if (this._resuming) {
            // the waiting call reports any failure, but this promise still needs a handler
            resume.catch(() => {});
            return;
        }
        this._resuming = true;

        resume.then(() => {
            // nothing to do if the manager was destroyed while the call was held
            if (this._context !== context) return;

            this._resuming = false;
            this._removeUnlockListeners();

            // Some platforms (mostly iOS) require an additional sound to be played.
            // This also performs a sanity check and verifies sounds can be played.
            const source = context.createBufferSource();
            source.buffer = context.createBuffer(1, 1, context.sampleRate);
            source.connect(context.destination);
            source.start(0);

            // onended is only called if everything worked as expected (context is running)
            source.onended = (event) => {
                source.disconnect(0);
                this.fire('resume');
            };
        }, (e) => {
            // closing the context on destroy can reject a held call, which is expected
            if (this._context !== context) return;

            this._resuming = false;
            Debug.error(`Attempted to resume the AudioContext on SoundManager.resume(), but it was rejected ${e}`);
        }).catch((e) => {
            Debug.error(`Attempted to resume the AudioContext on SoundManager.resume(), but threw an exception ${e}`);
        });
    }

    // resume the sound context and fire suspend event if it succeeds
    _suspend() {
        const context = this._context;
        if (!context) return;

        context.suspend().then(() => {
            this.fire('suspend');
        }, (e) => {
            Debug.error(`Attempted to suspend the AudioContext on SoundManager.suspend(), but it was rejected ${e}`);
        }).catch((e) => {
            Debug.error(`Attempted to suspend the AudioContext on SoundManager.suspend(), but threw an exception ${e}`);
        });
    }

    _unlockHandler() {
        const context = this._context;

        // Keep listening until the context runs, as an event without user activation (such as a
        // touchstart on iOS) cannot start it
        if (!context || context.state === CONTEXT_STATE_RUNNING) {
            this._removeUnlockListeners();
        } else if (!this._userSuspended) {
            this._resume();
        }
    }

    _registerUnlockListeners() {
        // attach to all user input events
        USER_INPUT_EVENTS.forEach((eventName) => {
            window.addEventListener(eventName, this._unlockHandlerFunc, false);
        });
    }

    _removeUnlockListeners() {
        USER_INPUT_EVENTS.forEach((eventName) => {
            window.removeEventListener(eventName, this._unlockHandlerFunc, false);
        });
    }
}

export { SoundManager };
