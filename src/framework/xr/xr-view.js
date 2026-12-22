import { RenderView } from '../../scene/render-view.js';
import { Texture } from '../../platform/graphics/texture.js';
import { Mat4 } from '../../core/math/mat4.js';
import { ADDRESS_CLAMP_TO_EDGE, FILTER_LINEAR, FILTER_NEAREST, PIXELFORMAT_RGBA8, PIXELFORMAT_R32F } from '../../platform/graphics/constants.js';
import { XRDEPTHSENSINGFORMAT_F32 } from './constants.js';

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
     * Depth sensed on the CPU as 16-bit integers, converted to floats for the depth texture.
     *
     * @type {Float32Array|null}
     * @private
     */
    _depthFloats = null;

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

    /** @private */
    _depthMatrix = new Mat4();

    /**
     * The distance to the near plane of depth values stored as in a depth buffer, or null for
     * linear depth values.
     *
     * @type {number|null}
     * @private
     */
    _depthNear = null;

    /**
     * The distance to the far plane of depth values stored as in a depth buffer, or null for
     * linear depth values.
     *
     * @type {number|null}
     * @private
     */
    _depthFar = null;

    /**
     * Projection matrix of the view the depth was sensed from.
     *
     * @type {Mat4}
     * @private
     */
    _depthProjMat = new Mat4();

    /**
     * Transform of the view the depth was sensed from, in the reference space of the session.
     *
     * @type {Mat4}
     * @private
     */
    _depthTransform = new Mat4();

    /**
     * World transform of the view the depth was sensed from. Derived.
     *
     * @type {Mat4}
     * @private
     */
    _depthWorldTransform = new Mat4();

    /**
     * Whether depth information has come. Until it has, the depth view is this view, and after, it
     * is the view the last depth was sensed from, through frames without depth information too.
     *
     * @type {boolean}
     * @private
     */
    _depthSensed = false;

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

        // until depth information comes, the depth view is this view
        this._depthProjMat.set(xrView.projectionMatrix);
        this._depthTransform.set(xrView.transform.matrix);

        const device = this._manager.app.graphicsDevice;

        if (this._manager.views.supportedColor) {
            this._xrCamera = this._xrView.camera;

            // color texture
            if (this._manager.views.availableColor && this._xrCamera) {
                this._textureColor = new Texture(device, {
                    format: PIXELFORMAT_RGBA8,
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

        if (this._manager.views.supportedDepth && this._manager.views.availableDepth) {
            // depth on the CPU is filtered where the device can filter floats. Depth on the GPU is the
            // browser's own texture, which can hold values stored as in a depth buffer
            const filterable = !this._manager.views.depthGpuOptimized && device.textureFloatFilterable;
            const filter = filterable ? FILTER_LINEAR : FILTER_NEAREST;

            this._textureDepth = new Texture(device, {
                format: this._manager.views.depthPixelFormat,
                arrayLength: (viewsCount === 1) ? 0 : viewsCount,
                mipmaps: false,
                addressU: ADDRESS_CLAMP_TO_EDGE,
                addressV: ADDRESS_CLAMP_TO_EDGE,
                minFilter: filter,
                magFilter: filter,
                width: 4,
                height: 4,
                name: `XrView-${this._xrView.eye}-Depth`
            });
        }

        if (this._textureColor || this._textureDepth) {
            this._evtDeviceLost = device.on('devicelost', this._onDeviceLost, this);
        }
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
     * Texture that contains depth information which is reconstructed using the underlying AR
     * system. This texture can be used (not limited to) for reconstructing real world geometry,
     * virtual object placement, occlusion of virtual object by the real world geometry, and more.
     * The format of this texture is {@link PIXELFORMAT_R32F} or {@link PIXELFORMAT_DEPTH}, see
     * {@link XrViews#depthPixelFormat}, with the depth in the red channel.
     * It is UV transformed based on the underlying AR system which can be normalized using
     * {@link depthUvMatrix}. Equals to null if camera depth is not supported.
     *
     * Depth sensed on the CPU, which is when {@link XrViews#depthGpuOptimized} is false, is
     * linearly filtered when {@link GraphicsDevice#textureFloatFilterable} is true. Otherwise, and
     * for depth on the GPU, a sample gives the nearest texel. Filtering smooths the low resolution
     * of the depth, but blends the depths on the two sides of an edge, and values of 0, where there
     * is no depth. To read exact values, whatever the filtering, fetch texels rather than sample
     * them: with `texelFetch` in GLSL, or `textureLoad` in WGSL.
     *
     * A shader which filters the depth itself where samples are not filtered can be told so by a
     * define set from the filter of this texture. The `CAPS_TEXTURE_FLOAT_FILTERABLE` define, which
     * all shaders get, is not enough: it is for what the device supports, and depth on the GPU is not
     * filtered even where it is defined.
     *
     * @type {Texture|null}
     * @example
     * // attaching texture to material
     * material.setParameter('texture_depthSensingMap', view.textureDepth);
     * material.setParameter('matrix_depth_uv', view.depthUvMatrix.data);
     * material.setParameter('depth_to_meters', view.depthValueToMeters);
     * @example
     * // GLSL shader to show linear depth, which is when view.depthNear is null
     * varying vec2 vUv0;
     *
     * uniform highp sampler2D texture_depthSensingMap;
     * uniform mat4 matrix_depth_uv;
     * uniform float depth_to_meters;
     *
     * void main(void) {
     *     // transform UVs using depth matrix
     *     vec2 texCoord = (matrix_depth_uv * vec4(vUv0.xy, 0.0, 1.0)).xy;
     *
     *     // get depth in meters
     *     float depth = texture2D(texture_depthSensingMap, texCoord).r * depth_to_meters;
     *
     *     // normalize: 0m to 8m distance
     *     depth = min(depth / 8.0, 1.0); // 0..1 = 0m..8m
     *
     *     // paint scene from black to white based on distance
     *     gl_FragColor = vec4(depth, depth, depth, 1.0);
     * }
     * @example
     * // GLSL to read the exact depth of a texel in meters, without filtering
     * ivec2 size = textureSize(texture_depthSensingMap, 0);
     * ivec2 texel = clamp(ivec2(texCoord * vec2(size)), ivec2(0), size - 1);
     * float depth = texelFetch(texture_depthSensingMap, texel, 0).r * depth_to_meters;
     * @example
     * // tell the shader whether samples of the depth are filtered, for it to use #ifdef DEPTH_FILTERED
     * app.xr.views.on('add', (view) => {
     *     if (view.textureDepth) {
     *         material.setDefine('DEPTH_FILTERED', view.textureDepth.magFilter === FILTER_LINEAR);
     *         material.update();
     *     }
     * });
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
     * Multiply this coefficient number by raw depth value to get depth in meters, when depth values
     * are linear: when {@link depthNear} is null.
     *
     * @type {number}
     * @example
     * material.setParameter('depth_to_meters', view.depthValueToMeters);
     */
    get depthValueToMeters() {
        return this._depthInfo?.rawValueToMeters || 0;
    }

    /**
     * The distance in meters from the depth view (see {@link depthProjectionMatrix}) to its near
     * plane, when depth values are stored as in a depth buffer: relative to the near and far
     * planes, rather than linear. Quest Browser gives depth this way. A value `d` from
     * {@link textureDepth}, in the range 0 to 1, is then `depthNear * depthFar / (depthFar - d *
     * (depthFar - depthNear))` meters away along the view direction of the depth view, or
     * `depthNear / (1 - d)` meters when {@link depthFar} is infinite.
     *
     * Null when depth values are linear, as the WebXR Depth Sensing specification defines them:
     * multiply them by {@link depthValueToMeters} to get meters. Also null until depth information
     * has come.
     *
     * @type {number|null}
     * @example
     * // the depth in meters of a value read from the depth texture
     * const near = view.depthNear;
     * const far = view.depthFar;
     * let meters;
     * if (near === null) {
     *     meters = value * view.depthValueToMeters;
     * } else if (far === Infinity) {
     *     meters = near / (1 - value);
     * } else {
     *     meters = near * far / (far - value * (far - near));
     * }
     */
    get depthNear() {
        return this._depthNear;
    }

    /**
     * The distance in meters from the depth view to its far plane, when depth values are stored as
     * in a depth buffer, see {@link depthNear}. Infinity when the depth has no far plane, as on
     * Quest. Null when depth values are linear, or until depth information has come.
     *
     * @type {number|null}
     */
    get depthFar() {
        return this._depthFar;
    }

    /**
     * The projection matrix of the view the depth was sensed from, the depth view. Depth
     * information can give a view of its own, when the depth sensor isn't aligned with this view.
     * Otherwise the depth view is this view, and this is this view's projection matrix. The depth
     * view is also this view until depth information comes, and in a session without depth
     * sensing. Through frames without depth information, it stays the view the last depth was
     * sensed from.
     *
     * With {@link depthWorldTransform}, it places what {@link textureDepth} holds in the world, and
     * finds where a point of the world is in the texture.
     *
     * @type {Mat4}
     * @example
     * // a shader that places depth in the world
     * material.setParameter('matrix_depthProjection', view.depthProjectionMatrix.data);
     * material.setParameter('matrix_depthWorld', view.depthWorldTransform.data);
     */
    get depthProjectionMatrix() {
        return this._depthProjMat;
    }

    /**
     * The world transform of the depth view, see {@link depthProjectionMatrix}. As for the view, it
     * includes the transform of the parent of the XR camera.
     *
     * @type {Mat4}
     */
    get depthWorldTransform() {
        // the camera is null once the session has ended
        const parent = this._manager.camera?.parent;
        if (parent) {
            this._depthWorldTransform.mul2(parent.getWorldTransform(), this._depthTransform);
        } else {
            this._depthWorldTransform.copy(this._depthTransform);
        }
        return this._depthWorldTransform;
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
        // until depth information comes, the depth view is this view, as it is without depth sensing
        if (!this._depthSensed) {
            this._depthProjMat.set(this._xrView.projectionMatrix);
            this._depthTransform.set(this._xrView.transform.matrix);
        }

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
        this._depthSensed = true;

        // the view the depth was sensed from, which depth information can give, or else this view
        const depthView = depthInfo.projectionMatrix && depthInfo.transform ? depthInfo : this._xrView;
        this._depthProjMat.set(depthView.projectionMatrix);
        this._depthTransform.set(depthView.transform.matrix);

        // the planes that depth values stored as in a depth buffer are relative to, which Quest
        // Browser gives, though the WebXR Depth Sensing specification does not define them
        const { depthNear, depthFar } = /** @type {XRDepthInformation & { depthNear?: number|null, depthFar?: number|null }} */ (depthInfo);
        this._depthNear = depthNear ?? null;
        this._depthFar = this._depthNear === null ? null : (depthFar ?? Infinity);

        const width = this._depthInfo?.width || 4;
        const height = this._depthInfo?.height || 4;

        let resized = false;

        // resizing
        if (this._textureDepth.width !== width || this._textureDepth.height !== height) {
            if (gpu) {
                // the texture stands for the browser's own, which it takes on below
                this._textureDepth._width = width;
                this._textureDepth._height = height;
            } else {
                // depth on the CPU is uploaded each frame, and an upload into a texture already on
                // the GPU keeps that texture's size, so the texture is reallocated at the new size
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
        if (gpu) {
            this._manager.xrBridge?.syncCameraDepthTexture(
                this._depthInfo,
                this._textureDepth,
                this._manager.views.depthPixelFormat ?? PIXELFORMAT_R32F
            );
        } else {
            this._writeDepth(this._depthInfo.data);
        }

        if (resized) this.fire('depth:resize', width, height);
    }

    /**
     * Writes depth sensed on the CPU to the depth texture, as floats. The browser gives it as floats
     * or as 16-bit integers, which the 'luminance-alpha' and 'unsigned-short' formats both are.
     * Depth on the CPU supports a single view, so a texture array, used for several views, is not
     * written.
     *
     * @param {ArrayBuffer} data - The depth data, the size of the depth texture.
     * @private
     */
    _writeDepth(data) {
        const texture = this._textureDepth;
        if (texture.array) {
            return;
        }

        if (this._manager.views.depthFormat === XRDEPTHSENSINGFORMAT_F32) {
            texture.write(new Float32Array(data));
            return;
        }

        const values = new Uint16Array(data);
        if (this._depthFloats?.length !== values.length) {
            this._depthFloats = new Float32Array(values.length);
        }
        this._depthFloats.set(values);
        texture.write(this._depthFloats);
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

        // the graphics device outlives the view, which its listener would otherwise keep alive
        this._evtDeviceLost?.off();
        this._evtDeviceLost = null;

        if (this._textureColor) {
            this._textureColor.destroy();
            this._textureColor = null;
        }

        if (this._textureDepth) {
            this._textureDepth.destroy();
            this._textureDepth = null;
        }
    }
}

export { XrView };
