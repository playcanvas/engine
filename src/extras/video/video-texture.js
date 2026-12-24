import { Debug } from '../../core/debug.js';
import { EventHandler } from '../../core/event-handler.js';
import { ADDRESS_CLAMP_TO_EDGE, FILTER_LINEAR, PIXELFORMAT_SRGBA8 } from '../../platform/graphics/constants.js';
import { GraphicsDevice } from '../../platform/graphics/graphics-device.js';
import { Texture } from '../../platform/graphics/texture.js';

// the ready state of a video with data for its current frame
const HAVE_CURRENT_DATA = 2;

/**
 * A texture showing a video, kept up to date as the video plays. It writes each new frame of the
 * video to its {@link VideoTexture#texture}, only when the video has a new frame, and follows the
 * size of the video. The application owns the video element: it sets its source, and plays,
 * pauses or seeks it, and the video texture never changes it.
 *
 * ```javascript
 * const video = document.createElement('video');
 * video.src = 'clip.mp4';
 * video.loop = true;
 * video.muted = true;
 * video.playsInline = true;
 * video.play();
 *
 * const videoTexture = new VideoTexture(app.graphicsDevice, video);
 * material.emissiveMap = videoTexture.texture;
 * ```
 *
 * A browser plays a video automatically only when it is muted, and iOS plays it inline only with
 * `playsInline` set. A webcam is shown by setting the stream of `getUserMedia` as the `srcObject`
 * of the video.
 *
 * The video is controlled through the video element, and the texture follows it:
 *
 * ```javascript
 * // pause and resume: a paused video costs no uploads, and the texture keeps its last frame
 * video.pause();
 * video.play();
 *
 * // jump to another time, also while paused: the texture shows the frame the video lands on
 * // once the seek completes, as seeking is asynchronous
 * video.currentTime = 12.5;
 *
 * // play at another speed: the texture shows the frames the video presents
 * video.playbackRate = 0.5;
 *
 * // stop updating the texture and destroy it, which leaves the video element as it is
 * videoTexture.destroy();
 * ```
 *
 * A frame is written only when the video presents a new one, so a 30 fps video is uploaded 30
 * times a second, whatever the frame rate of the application, and frames the browser drops are
 * skipped.
 *
 * Relevant Engine API examples:
 *
 * - [Video Texture](https://playcanvas.github.io/#/graphics/video-texture)
 * - [Webcam](https://playcanvas.github.io/#/graphics/webcam)
 *
 * @category Graphics
 */
class VideoTexture extends EventHandler {
    /**
     * Fired when the texture is resized to the size of the video: when the size becomes known, and
     * when it changes, as an adaptive stream can do. The handler is passed the new width and
     * height.
     *
     * @event
     * @example
     * videoTexture.on('resize', (width, height) => {
     *     screen.setLocalScale(width / height, 1, 1);
     * });
     */
    static EVENT_RESIZE = 'resize';

    /**
     * Fired after a frame of the video is written to the texture: each new frame the video
     * presents, the frame a video loads or is seeked to, and the frame written again after a lost
     * context. Nothing is fired while the video is paused, so it suits work which only needs doing
     * for a new frame, such as reading the texture back. A frame written in the constructor fires
     * the event before a handler can be added.
     *
     * @event
     * @example
     * videoTexture.on('frame', () => {
     *     const texture = videoTexture.texture;
     *     texture.read({ width: 1, height: 1, mipLevel: texture.numLevels - 1, frequent: true }).then((pixels) => {
     *         console.log('average color of the frame', pixels);
     *     });
     * });
     */
    static EVENT_FRAME = 'frame';

    /**
     * @type {GraphicsDevice}
     * @private
     */
    _device;

    /**
     * @type {HTMLVideoElement}
     * @private
     */
    _video;

    /**
     * @type {Texture}
     * @private
     */
    _texture;

    /**
     * The handle of the pending video frame callback, or -1.
     *
     * @type {number}
     * @private
     */
    _frameCallback = -1;

    /**
     * Create a new VideoTexture.
     *
     * @param {GraphicsDevice} device - The graphics device.
     * @param {HTMLVideoElement} video - The video element, owned by the application.
     * @param {object} [options] - The options of the texture, see {@link Texture}. They default to
     * {@link PIXELFORMAT_SRGBA8}, as video holds sRGB colors, no mipmaps, linear filtering and
     * {@link ADDRESS_CLAMP_TO_EDGE} addressing. With mipmaps, they are generated once for each new
     * frame of the video.
     * @example
     * // a video on a surface seen at a distance, sampled with mipmaps
     * const videoTexture = new VideoTexture(app.graphicsDevice, video, {
     *     mipmaps: true,
     *     minFilter: FILTER_LINEAR_MIPMAP_LINEAR
     * });
     */
    constructor(device, video, options = {}) {
        super();

        this._device = device;
        this._video = video;

        // a placeholder of 1x1 pixels, which can be bound before the size of the video is known
        this._texture = new Texture(device, {
            name: 'VideoTexture',
            width: 1,
            height: 1,
            format: PIXELFORMAT_SRGBA8,
            mipmaps: false,
            minFilter: FILTER_LINEAR,
            magFilter: FILTER_LINEAR,
            addressU: ADDRESS_CLAMP_TO_EDGE,
            addressV: ADDRESS_CLAMP_TO_EDGE,
            ...options,

            // each frame of the video is written again, so no copy is kept
            keepCpuCopy: false
        });

        // the size of the video becomes known, or changes
        video.addEventListener('loadedmetadata', this._onResize);
        video.addEventListener('resize', this._onResize);

        // a frame to show without a new frame callback, which does not fire while the video is
        // paused: the first frame of a paused video, and the frame a paused video is seeked to
        video.addEventListener('loadeddata', this._onWrite);
        video.addEventListener('seeked', this._onWrite);

        // the texture is created again without its content after a lost context
        device.on(GraphicsDevice.EVENT_DEVICERESTORED, this._onWrite);

        Debug.call(() => {
            if (typeof video.requestVideoFrameCallback !== 'function') {
                Debug.warnOnce('VideoTexture: this browser does not provide requestVideoFrameCallback, so the texture only shows the first frame of the video, and the frames it is seeked to.');
            }
        });

        this._requestFrame();
        this._onWrite();
    }

    /**
     * Gets the texture showing the video. It is the same texture for the lifetime of the video
     * texture, resized to the size of the video.
     *
     * @type {Texture}
     */
    get texture() {
        return this._texture;
    }

    /**
     * Gets the video element the texture shows.
     *
     * @type {HTMLVideoElement}
     */
    get video() {
        return this._video;
    }

    /**
     * Stops updating the texture and destroys it. The video element is not changed.
     */
    destroy() {
        const video = this._video;
        if (this._frameCallback !== -1) {
            video.cancelVideoFrameCallback?.(this._frameCallback);
            this._frameCallback = -1;
        }
        video.removeEventListener('loadedmetadata', this._onResize);
        video.removeEventListener('resize', this._onResize);
        video.removeEventListener('loadeddata', this._onWrite);
        video.removeEventListener('seeked', this._onWrite);
        this._device.off(GraphicsDevice.EVENT_DEVICERESTORED, this._onWrite);

        this._texture?.destroy();
        this._texture = null;
        this.off();
    }

    /**
     * Requests the next frame of the video.
     *
     * @private
     */
    _requestFrame() {
        if (this._texture && typeof this._video.requestVideoFrameCallback === 'function') {
            this._frameCallback = this._video.requestVideoFrameCallback(this._onFrame);
        }
    }

    /**
     * Writes a new frame of the video, and requests the next one. Frame callbacks run before the
     * application renders its frame, so the write is not inside a render pass.
     *
     * @private
     */
    _onFrame = () => {
        this._frameCallback = -1;
        this._onWrite();
        this._requestFrame();
    };

    /**
     * Resizes the texture to the size of the video, when known and different.
     *
     * @private
     */
    _onResize = () => {
        const { videoWidth, videoHeight } = this._video;
        const texture = this._texture;
        if (texture && videoWidth > 0 && videoHeight > 0 &&
            (texture.width !== videoWidth || texture.height !== videoHeight)) {
            texture.resize(videoWidth, videoHeight);
            this.fire(VideoTexture.EVENT_RESIZE, videoWidth, videoHeight);
        }
    };

    /**
     * Writes the current frame of the video to the texture, when the video has one, resizing the
     * texture first when the size of the video changed, and fires the frame event.
     *
     * @private
     */
    _onWrite = () => {
        const video = this._video;
        if (!this._texture || video.videoWidth === 0 || video.videoHeight === 0 || video.readyState < HAVE_CURRENT_DATA) {
            return;
        }
        this._onResize();
        this._texture.write(video);
        this.fire(VideoTexture.EVENT_FRAME);
    };
}

export { VideoTexture };
