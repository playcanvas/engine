import { RenderView } from '../../scene/render-view.js';
import { Texture } from '../../platform/graphics/texture.js';
import { Mat4 } from '../../core/math/mat4.js';
import { ADDRESS_CLAMP_TO_EDGE, FILTER_LINEAR, FILTER_NEAREST, PIXELFORMAT_RGB8, PIXELFORMAT_R32F } from '../../platform/graphics/constants.js';

/**
 * @import { EventHandle } from '../../core/event-handle.js'
 * @import { GraphicsDevice } from '../../platform/graphics/graphics-device.js'
 * @import { XrManager } from './xr-manager.js'
 */

/**
 * Represents an XR View which represents a screen (monoscopic scenario such as a mobile phone) or an eye
 * (stereoscopic scenario such as an HMD context). It provides access to the view's color and depth information
 * based on the capabilities of underlying AR system.
 *
 * @category XR
 */
class XrView extends RenderView {
    /**
     * Fired when the depth sensing texture has been resized. The {@link depthUvMatrix} needs
     * to be updated for relevant shaders. The handler is passed the new width and height of the
     * depth texture in pixels.
     *
     * @event
     * @example
     * view.on('depth:resize', () => {
     *     material.setParameter('matrix_depth_uv', view.depthUvMatrix);
     * });
     */
    static EVENT_DEPTHRESIZE = 'depth:resize';

    /**
     * @type {XrManager}
     * @private
     */
    _manager;

    /**
     * @type {XRView}
     * @private
     */
    _xrView;

    /**
     * @type {XRCamera}
     * @private
     */
    _xrCamera = null;

    /**
     * @type {Texture|null}
     * @private
     */
    _textureColor = null;

    /**
     * @type {Texture|null}
     * @private
     */
    _textureDepth = null;

    /**
     * True if the views share {@link _textureDepth}, a texture array with a layer for each view,
     * which {@link XrViews} uploads. Views share one for CPU depth sensing with more than one view.
     *
     * @type {boolean}
     * @private
     */
    _sharesTextureDepth = false;

    /**
     * This view's CPU depth for the current frame, when the views share a depth texture, or null.
     *
     * @type {Float32Array|Uint8Array|null}
     * @ignore
     */
    _depthData = null;

    /**
     * The size of this view's depth information, which can differ from the size of a texture that
     * the views share.
     *
     * @private
     */
    _depthWidth = 4;

    /** @private */
    _depthHeight = 4;

    /**
     * @type {XRDepthInformation|null}
     * @private
     */
    _depthInfo = null;

    /**
     * @type {EventHandle|null}
     * @private
     */
    _evtDeviceLost = null;

    /**
     * @type {Uint8Array}
     * @private
     */
    _emptyDepthBuffer = new Uint8Array(32);

    /** @private */
    _depthMatrix = new Mat4();

    /**
     * Create a new XrView instance.
     *
     * @param {XrManager} manager - WebXR Manager.
     * @param {XRView} xrView - XRView object that is created by WebXR API.
     * @param {number} viewsCount - Number of views available for the session.
     * @ignore
     */
    constructor(manager, xrView, viewsCount) {
        super();

        this._manager = manager;
        this._xrView = xrView;

        const device = this._manager.app.graphicsDevice;

        if (this._manager.views.supportedColor) {
            this._xrCamera = this._xrView.camera;

            // color texture
            if (this._manager.views.availableColor && this._xrCamera) {
                this._textureColor = new Texture(device, {
                    format: PIXELFORMAT_RGB8,
                    mipmaps: false,
                    addressU: ADDRESS_CLAMP_TO_EDGE,
                    addressV: ADDRESS_CLAMP_TO_EDGE,
                    minFilter: FILTER_LINEAR,
                    magFilter: FILTER_LINEAR,
                    width: this._xrCamera.width,
                    height: this._xrCamera.height,
                    name: `XrView-${this._xrView.eye}-Color`
                });
            }
        }

        const views = this._manager.views;
        if (views.supportedDepth && views.availableDepth) {
            if (viewsCount > 1 && !views.depthGpuOptimized) {
                // each view gets its CPU depth separately, so the views share a texture array, as
                // they share the GPU depth texture array, and XrViews uploads it once they all have
                views._textureDepthShared ??= this._createTextureDepth(device, viewsCount, 'XrViews-Depth');
                this._textureDepth = views._textureDepthShared;
                this._sharesTextureDepth = true;
            } else {
                this._textureDepth = this._createTextureDepth(device, (viewsCount === 1) ? 0 : viewsCount, `XrView-${this._xrView.eye}-Depth`);
            }
        }

        if (this._textureColor || this._textureDepth) {
            this._evtDeviceLost = device.on('devicelost', this._onDeviceLost, this);
        }
    }

    /**
     * @param {GraphicsDevice} device - The graphics device.
     * @param {number} arrayLength - The number of layers, or 0 for a 2D texture.
     * @param {string} name - The name of the texture.
     * @returns {Texture} The depth texture.
     * @private
     */
    _createTextureDepth(device, arrayLength, name) {
        const filtering = this._manager.views.depthGpuOptimized ? FILTER_NEAREST : FILTER_LINEAR;

        const texture = new Texture(device, {
            format: this._manager.views.depthPixelFormat,
            arrayLength,
            mipmaps: false,
            addressU: ADDRESS_CLAMP_TO_EDGE,
            addressV: ADDRESS_CLAMP_TO_EDGE,
            minFilter: filtering,
            magFilter: filtering,
            width: 4,
            height: 4,
            name
        });

        // empty, of the texture's data type, as WebGL requires
        const empty = (this._manager.views.depthPixelFormat === PIXELFORMAT_R32F) ?
            new Float32Array(16) :
            this._emptyDepthBuffer;
        for (let i = 0; i < texture._levels.length; i++) {
            texture._levels[i] = empty;
        }

        texture.upload();
        return texture;
    }

    /**
     * Texture associated with this view's camera color. Equals to null if camera color is
     * not available or is not supported.
     *
     * @type {Texture|null}
     */
    get textureColor() {
        return this._textureColor;
    }

    /**
     * Texture that contains packed depth information which is reconstructed using the underlying
     * AR system. This texture can be used (not limited to) for reconstructing real world
     * geometry, virtual object placement, occlusion of virtual object by the real world geometry,
     * and more.
     * The format of this texture is any of `PIXELFORMAT_LA8`, {@link PIXELFORMAT_DEPTH}, or
     * {@link PIXELFORMAT_R32F} based on {@link XrViews#depthPixelFormat}. It is UV transformed
     * based on the underlying AR system which can be normalized using {@link depthUvMatrix}.
     * When the session has more than one view, it is a texture array with a layer for each view,
     * in the order of {@link XrViews#list}, which a shader can select with the `view_index`
     * uniform. Equals to null if camera depth is not supported.
     *
     * @type {Texture|null}
     * @example
     * // GPU path, attaching texture to material
     * material.setParameter('texture_depthSensingMap', view.textureDepth);
     * material.setParameter('matrix_depth_uv', view.depthUvMatrix.data);
     * material.setParameter('depth_to_meters', view.depthValueToMeters);
     * @example
     * // GLSL shader to unpack depth texture
     * // when depth information is provided in form of LA8
     * varying vec2 vUv0;
     *
     * uniform sampler2D texture_depthSensingMap;
     * uniform mat4 matrix_depth_uv;
     * uniform float depth_to_meters;
     *
     * void main(void) {
     *     // transform UVs using depth matrix
     *     vec2 texCoord = (matrix_depth_uv * vec4(vUv0.xy, 0.0, 1.0)).xy;
     *
     *     // get luminance alpha components from depth texture
     *     vec2 packedDepth = texture2D(texture_depthSensingMap, texCoord).ra;
     *
     *     // unpack into single value in millimeters
     *     float depth = dot(packedDepth, vec2(255.0, 256.0 * 255.0)) * depth_to_meters; // m
     *
     *     // normalize: 0m to 8m distance
     *     depth = min(depth / 8.0, 1.0); // 0..1 = 0m..8m
     *
     *     // paint scene from black to white based on distance
     *     gl_FragColor = vec4(depth, depth, depth, 1.0);
     * }
     */
    get textureDepth() {
        return this._textureDepth;
    }

    /**
     * 4x4 matrix that should be used to transform depth texture UVs to normalized UVs in a shader.
     * It is updated when the depth texture is resized. Refer to {@link EVENT_DEPTHRESIZE}.
     *
     * @type {Mat4}
     * @example
     * material.setParameter('matrix_depth_uv', view.depthUvMatrix.data);
     */
    get depthUvMatrix() {
        return this._depthMatrix;
    }

    /**
     * Multiply this coefficient number by raw depth value to get depth in meters.
     *
     * @type {number}
     * @example
     * material.setParameter('depth_to_meters', view.depthValueToMeters);
     */
    get depthValueToMeters() {
        return this._depthInfo?.rawValueToMeters || 0;
    }

    /**
     * An eye with which this view is associated. Can be any of:
     *
     * - {@link XREYE_NONE}: None - indicates a monoscopic view (likely mobile phone screen).
     * - {@link XREYE_LEFT}: Left - indicates left eye view.
     * - {@link XREYE_RIGHT}: Right - indicates a right eye view.
     *
     * @type {string}
     */
    get eye() {
        return this._xrView.eye;
    }

    /**
     * @param {XRFrame} frame - XRFrame from requestAnimationFrame callback.
     * @param {XRView} xrView - XRView from WebXR API.
     * @ignore
     */
    update(frame, xrView) {
        this._xrView = xrView;
        if (this._manager.views.availableColor) {
            this._xrCamera = this._xrView.camera;
        }

        // viewport
        const viewport = this._manager.xrBridge.getViewport(frame, this._xrView);
        this.setViewport(viewport.x, viewport.y, viewport.width, viewport.height);

        // matrices: WebXR provides both the view-to-world (transform.matrix) and world-to-view
        // (transform.inverse.matrix) matrices, so both are passed to avoid recomputing the inverse
        this.setView(
            this._xrView.projectionMatrix,
            this._xrView.transform.matrix,
            this._xrView.transform.inverse.matrix
        );

        this._updateTextureColor();
        this._updateDepth(frame);
    }

    /** @private */
    _updateTextureColor() {
        if (!this._manager.views.availableColor || !this._xrCamera || !this._textureColor) {
            return;
        }

        this._manager.xrBridge?.syncCameraColorTexture(this._xrCamera, this._textureColor);
    }

    /**
     * @param {XRFrame} frame - XRFrame from requestAnimationFrame callback.
     * @private
     */
    _updateDepth(frame) {
        this._depthData = null;

        if (!this._manager.views.availableDepth || !this._textureDepth) {
            return;
        }

        const gpu = this._manager.views.depthGpuOptimized;

        const infoSource = gpu ? this._manager.graphicsBinding : frame;
        if (!infoSource) {
            this._depthInfo = null;
            return;
        }

        const depthInfo = infoSource.getDepthInformation(this._xrView);
        if (!depthInfo) {
            this._depthInfo = null;
            return;
        }

        let matrixDirty = !this._depthInfo !== !depthInfo;
        this._depthInfo = depthInfo;

        const width = this._depthInfo?.width || 4;
        const height = this._depthInfo?.height || 4;

        let resized = false;

        // resizing
        if (this._depthWidth !== width || this._depthHeight !== height) {
            this._depthWidth = width;
            this._depthHeight = height;

            if (gpu) {
                // the texture aliases the XR system's texture, which has this size
                this._textureDepth._width = width;
                this._textureDepth._height = height;
            } else {
                // reallocate, as data of the new size can't be uploaded to the old one, and a
                // texture array's storage is immutable. A texture the views share is resized once.
                this._textureDepth.resize(width, height);
            }

            matrixDirty = true;
            resized = true;
        }

        // update depth matrix
        if (matrixDirty) {
            if (this._depthInfo) {
                this._depthMatrix.data.set(this._depthInfo.normDepthBufferFromNormView.matrix);
            } else {
                this._depthMatrix.setIdentity();
            }
        }

        // update texture
        if (this._depthInfo) {
            if (gpu) {
                this._manager.xrBridge?.syncCameraDepthTexture(
                    this._depthInfo,
                    this._textureDepth,
                    this._manager.views.depthPixelFormat ?? PIXELFORMAT_R32F
                );
            } else {
                // cpu, as a typed array that matches the texture's data type, as WebGL requires
                const data = (this._manager.views.depthPixelFormat === PIXELFORMAT_R32F) ?
                    new Float32Array(this._depthInfo.data) :
                    new Uint8Array(this._depthInfo.data);

                if (this._sharesTextureDepth) {
                    this._depthData = data;
                } else {
                    this._textureDepth._levels[0] = data;
                    this._textureDepth.upload();
                }
            }
        } else {
            // clear
            this._textureDepth._levels[0] = this._emptyDepthBuffer;
            this._textureDepth.upload();
        }

        if (resized) this.fire('depth:resize', width, height);
    }

    _onDeviceLost() {
        this._depthInfo = null;
    }

    /**
     * Get a depth value from depth information in meters. The specified UV is in the range 0..1,
     * with the origin in the top-left corner of the depth texture.
     *
     * @param {number} u - U coordinate of pixel in depth texture, which is in range from 0.0 to
     * 1.0 (left to right).
     * @param {number} v - V coordinate of pixel in depth texture, which is in range from 0.0 to
     * 1.0 (top to bottom).
     * @returns {number|null} Depth in meters or null if depth information is currently not
     * available.
     * @example
     * const depth = view.getDepth(u, v);
     * if (depth !== null) {
     *     // depth in meters
     * }
     */
    getDepth(u, v) {
        if (this._manager.views.depthGpuOptimized) {
            return null;
        }

        return this._depthInfo?.getDepthInMeters(u, v) ?? null;
    }

    /** @ignore */
    destroy() {
        this._depthInfo = null;
        this._depthData = null;

        // the graphics device outlives the view, which its listener would otherwise keep alive
        this._evtDeviceLost?.off();
        this._evtDeviceLost = null;

        if (this._textureColor) {
            this._textureColor.destroy();
            this._textureColor = null;
        }

        if (this._textureDepth) {
            // XrViews destroys a texture the views share
            if (!this._sharesTextureDepth) {
                this._textureDepth.destroy();
            }
            this._textureDepth = null;
        }
    }
}

export { XrView };
