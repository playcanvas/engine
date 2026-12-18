import {
    ADDRESS_CLAMP_TO_EDGE, Color, Entity, FILTER_NEAREST, GAMMA_NONE, LAYERID_UI, Layer,
    PIXELFORMAT_RGBA8, PROJECTION_ORTHOGRAPHIC, RENDERTARGET_ORIGIN_TOP, RenderTarget, Script,
    Sprite, Texture, TextureAtlas, Vec2, Vec4
} from 'playcanvas';

/**
 * Draws the game at a low, fixed resolution and shows it on the canvas enlarged by a whole
 * number, so that each pixel of the game is a square of canvas pixels. Attach it to the entity
 * that has the camera that sees the game.
 */
export class LowResScreen extends Script {
    static scriptName = 'lowResScreen';

    /**
     * The width of the low resolution screen in pixels. It is read once, when the script starts.
     *
     * @attribute
     */
    width = 192;

    /**
     * The height of the low resolution screen in pixels. It is read once, when the script
     * starts.
     *
     * @attribute
     */
    height = 256;

    /**
     * @type {Texture | null}
     * @private
     */
    _texture = null;

    /**
     * @type {RenderTarget | null}
     * @private
     */
    _renderTarget = null;

    /**
     * @type {Layer | null}
     * @private
     */
    _layer = null;

    /**
     * @type {Entity | null}
     * @private
     */
    _display = null;

    /**
     * @type {Entity | null}
     * @private
     */
    _displayCamera = null;

    /**
     * @type {number}
     * @private
     */
    _scale = 1;

    /**
     * @private
     */
    _onResize = () => {
        this._fit();
    };

    initialize() {
        const { app, width, height } = this;
        const device = app.graphicsDevice;

        const camera = this.entity.camera;
        if (!camera) {
            console.error('LowResScreen: the entity needs a camera component');
            return;
        }

        // The game is drawn into a texture of its own, not on the canvas
        const texture = new Texture(device, {
            name: 'low-res-screen',
            width,
            height,
            format: PIXELFORMAT_RGBA8,
            mipmaps: false,
            minFilter: FILTER_NEAREST,
            magFilter: FILTER_NEAREST,
            addressU: ADDRESS_CLAMP_TO_EDGE,
            addressV: ADDRESS_CLAMP_TO_EDGE
        });
        this._texture = texture;

        // Its rows run from the top down on every graphics API, so it can be drawn as a sprite
        this._renderTarget = new RenderTarget({
            name: 'low-res-screen',
            colorBuffer: texture,
            origin: RENDERTARGET_ORIGIN_TOP
        });
        camera.renderTarget = this._renderTarget;

        // The UI is drawn by the display camera, so that it is as sharp as the canvas
        camera.layers = camera.layers.filter((/** @type {number} */ id) => id !== LAYERID_UI);

        // The texture is a sprite in a layer of its own
        const layer = new Layer({ name: 'LowResScreen' });
        this._layer = layer;
        app.scene.layers.insert(layer, 0);

        const atlas = new TextureAtlas();
        atlas.texture = texture;
        atlas.frames = {
            screen: {
                rect: new Vec4(0, 0, width, height),
                pivot: new Vec2(0.5, 0.5),
                border: new Vec4()
            }
        };
        const sprite = new Sprite(device, { atlas, frameKeys: ['screen'], pixelsPerUnit: 1 });

        const display = new Entity('low-res-display');
        display.addComponent('sprite', { sprite, layers: [layer.id] });
        app.root.addChild(display);
        this._display = display;

        // A second camera draws that layer on the canvas. The texture holds colors as they are
        // to be shown, so they must not be corrected again.
        const displayCamera = new Entity('low-res-display-camera');
        displayCamera.addComponent('camera', {
            projection: PROJECTION_ORTHOGRAPHIC,
            nearClip: 1,
            farClip: 100,
            clearColor: Color.BLACK,
            layers: [layer.id, LAYERID_UI],
            priority: 1,
            gammaCorrection: GAMMA_NONE
        });
        app.root.addChild(displayCamera);
        this._displayCamera = displayCamera;

        device.on('resizecanvas', this._onResize);
        this._fit();

        this.on('destroy', () => this._cleanup());
    }

    /**
     * The number of canvas pixels to a pixel of the low resolution screen.
     *
     * @type {number}
     */
    get scale() {
        return this._scale;
    }

    /**
     * Converts a position on the page to a position on the low resolution screen.
     *
     * @param {number} pageX - The x position on the page.
     * @param {number} pageY - The y position on the page.
     * @param {Vec2} [out] - A vector to receive the result.
     * @returns {Vec2} The position in pixels of the screen, from its top left corner.
     */
    pagePosToScreen(pageX, pageY, out = new Vec2()) {
        const device = this.app.graphicsDevice;
        const canvas = device.canvas;
        const rect = canvas.getBoundingClientRect();

        // page position to pixels of the canvas
        const cx = (pageX - window.scrollX - rect.left) * device.width / canvas.clientWidth;
        const cy = (pageY - window.scrollY - rect.top) * device.height / canvas.clientHeight;

        // the top left corner of the screen on the canvas, as placed by _fit()
        const left = Math.floor(device.width / 2) - this.width * this._scale / 2;
        const top = Math.ceil(device.height / 2) - this.height * this._scale / 2;

        return out.set((cx - left) / this._scale, (cy - top) / this._scale);
    }

    /**
     * Shows the screen at the largest whole multiple of its size that fits the canvas, in the
     * middle.
     *
     * @private
     */
    _fit() {
        const display = this._display;
        const displayCamera = this._displayCamera;
        if (!display || !displayCamera) {
            return;
        }

        const { width, height } = this.app.graphicsDevice;
        this._scale = Math.max(1, Math.floor(Math.min(width / this.width, height / this.height)));
        display.setLocalScale(this._scale, this._scale, 1);

        // A world unit is a pixel of the canvas. Where the canvas is an odd number of pixels
        // across, the camera is half a pixel off center, so the edges of the screen fall between
        // pixels.
        if (displayCamera.camera) {
            displayCamera.camera.orthoHeight = height / 2;
        }
        displayCamera.setPosition((width % 2) / 2, (height % 2) / 2, 50);
    }

    /**
     * @private
     */
    _cleanup() {
        this.app.graphicsDevice.off('resizecanvas', this._onResize);

        if (this._layer) {
            this.app.scene.layers.remove(this._layer);
            this._layer = null;
        }

        this._display?.destroy();
        this._display = null;
        this._displayCamera?.destroy();
        this._displayCamera = null;

        if (this.entity.camera) {
            this.entity.camera.renderTarget = null;
        }
        this._renderTarget?.destroy();
        this._renderTarget = null;
        this._texture?.destroy();
        this._texture = null;
    }
}
