import { expect } from 'chai';

import { VideoTexture } from '../../../src/extras/video/video-texture.js';
import {
    ADDRESS_CLAMP_TO_EDGE, ADDRESS_REPEAT, FILTER_LINEAR, PIXELFORMAT_RGBA8, PIXELFORMAT_SRGBA8
} from '../../../src/platform/graphics/constants.js';
import { GraphicsDevice } from '../../../src/platform/graphics/graphics-device.js';
import { Texture } from '../../../src/platform/graphics/texture.js';
import { createGraphicsDevice } from '../../device.mjs';
import { jsdomSetup, jsdomTeardown } from '../../jsdom.mjs';

describe('VideoTexture', function () {

    /** @type {GraphicsDevice} */
    let device;

    beforeEach(function () {
        jsdomSetup();

        // a video is a browser source the texture writes
        globalThis.HTMLVideoElement = window.HTMLVideoElement;
        device = createGraphicsDevice(document.createElement('canvas'));
    });

    afterEach(function () {
        device.destroy();
        device = null;
        delete globalThis.HTMLVideoElement;
        jsdomTeardown();
    });

    // a video element whose size, ready state and frame callbacks the test controls
    const createVideo = () => {
        const video = document.createElement('video');
        const state = { width: 0, height: 0, readyState: 0, callbacks: new Map(), nextHandle: 1, cancelled: [] };
        Object.defineProperty(video, 'videoWidth', { get: () => state.width });
        Object.defineProperty(video, 'videoHeight', { get: () => state.height });
        Object.defineProperty(video, 'readyState', { get: () => state.readyState });
        video.requestVideoFrameCallback = (callback) => {
            const handle = state.nextHandle++;
            state.callbacks.set(handle, callback);
            return handle;
        };
        video.cancelVideoFrameCallback = (handle) => {
            state.callbacks.delete(handle);
            state.cancelled.push(handle);
        };

        // the video gets data of a size, and presents a new frame
        const load = (width, height) => {
            state.width = width;
            state.height = height;
            state.readyState = 4;
        };
        const presentFrame = () => {
            const callbacks = [...state.callbacks.values()];
            state.callbacks.clear();
            callbacks.forEach(callback => callback(0, {}));
        };
        return { video, state, load, presentFrame };
    };

    // a video texture whose texture records the sources written to it
    const createVideoTexture = (video, options) => {
        const videoTexture = new VideoTexture(device, video, options);
        const writes = [];
        videoTexture.texture.write = source => writes.push(source);
        return { videoTexture, writes };
    };

    it('creates a placeholder texture with the defaults of a video, which options override', function () {
        const { video } = createVideo();
        const videoTexture = new VideoTexture(device, video);
        const texture = videoTexture.texture;
        expect([texture.width, texture.height]).to.deep.equal([1, 1]);
        expect(texture.format).to.equal(PIXELFORMAT_SRGBA8);
        expect(texture.mipmaps).to.be.false;
        expect([texture.minFilter, texture.magFilter]).to.deep.equal([FILTER_LINEAR, FILTER_LINEAR]);
        expect([texture.addressU, texture.addressV]).to.deep.equal([ADDRESS_CLAMP_TO_EDGE, ADDRESS_CLAMP_TO_EDGE]);
        expect(texture.keepCpuCopy).to.be.false;
        expect(videoTexture.video).to.equal(video);
        videoTexture.destroy();

        // the 1x1 placeholder has no mipmaps, the texture resized to the video does
        const { video: video2, load } = createVideo();
        const custom = new VideoTexture(device, video2, { format: PIXELFORMAT_RGBA8, mipmaps: true, addressU: ADDRESS_REPEAT });
        expect(custom.texture.format).to.equal(PIXELFORMAT_RGBA8);
        expect(custom.texture.addressU).to.equal(ADDRESS_REPEAT);
        load(64, 32);
        video2.dispatchEvent(new window.Event('loadedmetadata'));
        expect(custom.texture.mipmaps).to.be.true;
        expect(custom.texture.numLevels).to.equal(7);
        custom.destroy();
    });

    it('resizes the texture to the video, and fires the resize event when the size changes', function () {
        const { video, state } = createVideo();
        const { videoTexture } = createVideoTexture(video);
        const sizes = [];
        videoTexture.on(VideoTexture.EVENT_RESIZE, (width, height) => sizes.push([width, height]));

        state.width = 64;
        state.height = 32;
        video.dispatchEvent(new window.Event('loadedmetadata'));
        video.dispatchEvent(new window.Event('loadedmetadata'));
        state.width = 128;
        state.height = 64;
        video.dispatchEvent(new window.Event('resize'));

        expect([videoTexture.texture.width, videoTexture.texture.height]).to.deep.equal([128, 64]);
        expect(sizes).to.deep.equal([[64, 32], [128, 64]]);
        videoTexture.destroy();
    });

    it('writes each new frame of the video, and only when it has one, firing the frame event', function () {
        const { video, load, presentFrame } = createVideo();
        const { videoTexture, writes } = createVideoTexture(video);

        // no data yet
        presentFrame();
        expect(writes).to.have.lengthOf(0);

        let frames = 0;
        videoTexture.on(VideoTexture.EVENT_FRAME, () => frames++);

        load(64, 32);
        presentFrame();
        presentFrame();
        expect(writes).to.deep.equal([video, video]);
        expect(frames).to.equal(2);
        expect(videoTexture.texture.width).to.equal(64);
        videoTexture.destroy();
    });

    it('writes the frame of a paused video when it loads, is seeked, and after a lost context', function () {
        const { video, load } = createVideo();
        const { videoTexture, writes } = createVideoTexture(video);
        let frames = 0;
        videoTexture.on(VideoTexture.EVENT_FRAME, () => frames++);
        load(64, 32);
        video.dispatchEvent(new window.Event('loadeddata'));
        video.dispatchEvent(new window.Event('seeked'));
        device.fire(GraphicsDevice.EVENT_DEVICERESTORED);
        expect(writes).to.have.lengthOf(3);
        expect(frames).to.equal(3);
        videoTexture.destroy();
    });

    it('writes the current frame of a video which already has one when created', function () {
        const { video, load } = createVideo();
        load(64, 32);

        // the frame is written in the constructor, before the texture can record it, so the writes
        // of all textures are recorded instead
        const writes = [];
        const write = Texture.prototype.write;
        Texture.prototype.write = source => writes.push(source);
        try {
            const videoTexture = new VideoTexture(device, video);
            expect([videoTexture.texture.width, videoTexture.texture.height]).to.deep.equal([64, 32]);
            expect(writes).to.deep.equal([video]);
            videoTexture.destroy();
        } finally {
            Texture.prototype.write = write;
        }
    });

    it('stops updating and destroys the texture when destroyed, leaving the video alone', function () {
        const { video, state, load, presentFrame } = createVideo();
        const { videoTexture, writes } = createVideoTexture(video);
        const texture = videoTexture.texture;
        videoTexture.destroy();

        load(64, 32);
        presentFrame();
        video.dispatchEvent(new window.Event('loadeddata'));
        video.dispatchEvent(new window.Event('loadedmetadata'));
        device.fire(GraphicsDevice.EVENT_DEVICERESTORED);

        expect(writes).to.have.lengthOf(0);
        expect(state.cancelled).to.have.lengthOf(1);
        expect(videoTexture.texture).to.equal(null);
        expect(texture.device).to.not.be.ok;
    });
});
