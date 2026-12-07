import { Vec4 } from '../../core/math/vec4.js';
import { BlendState } from '../../platform/graphics/blend-state.js';
import { SEMANTIC_POSITION } from '../../platform/graphics/constants.js';
import { DebugGraphics } from '../../platform/graphics/debug-graphics.js';
import { BLUR_GAUSSIAN, LIGHTTYPE_DIRECTIONAL } from '../constants.js';
import { RenderPassShaderQuad } from '../graphics/render-pass-shader-quad.js';
import { ShaderUtils } from '../shader-lib/shader-utils.js';

/**
 * @import { Camera } from '../camera.js'
 * @import { GraphicsDevice } from '../../platform/graphics/graphics-device.js'
 * @import { Light } from '../light.js'
 * @import { RenderTarget } from '../../platform/graphics/render-target.js'
 * @import { Shader } from '../../platform/graphics/shader.js'
 * @import { ShadowMapCache } from './shadow-map-cache.js'
 */

const pixelOffset = new Float32Array(2);
const blurScissorRect = new Vec4(1, 1, 0, 0);

function gauss(x, sigma) {
    return Math.exp(-(x * x) / (2.0 * sigma * sigma));
}

function gaussWeights(kernelSize) {
    const sigma = (kernelSize - 1) / (2 * 3);

    const halfWidth = (kernelSize - 1) * 0.5;
    const values = new Array(kernelSize);
    let sum = 0.0;
    for (let i = 0; i < kernelSize; ++i) {
        values[i] = gauss(i - halfWidth, sigma);
        sum += values[i];
    }

    for (let i = 0; i < kernelSize; ++i) {
        values[i] /= sum;
    }
    return values;
}

/**
 * The blur of the VSM shadow maps of directional and spot lights, created by the VSM feature on
 * the shadow renderer.
 *
 * @ignore
 */
class ShadowVsmBlur {
    /**
     * The passes blurring VSM shadow maps, one for each blur shader, reused every frame.
     *
     * @type {Map<Shader, RenderPassShaderQuad>}
     * @private
     */
    _passes = new Map();

    /**
     * The blur shaders, by blur mode and filter size.
     *
     * @type {Object<number, Shader>[]}
     * @private
     */
    _shaders = [{}, {}];

    /**
     * The gaussian weights, by filter size.
     *
     * @type {Object<number, number[]>}
     * @private
     */
    _weights = {};

    /**
     * @param {GraphicsDevice} device - The graphics device.
     * @param {ShadowMapCache} shadowMapCache - The cache of the temporary shadow maps of the blur.
     */
    constructor(device, shadowMapCache) {
        this.device = device;
        this.shadowMapCache = shadowMapCache;

        const scope = device.scope;
        this.sourceId = scope.resolve('source');
        this.pixelOffsetId = scope.resolve('pixelOffset');
        this.weightId = scope.resolve('weight[0]');
    }

    /**
     * Releases the blur passes.
     */
    destroy() {
        this._passes.forEach(pass => pass.destroy());
        this._passes.clear();
    }

    /**
     * Returns the blur shader of a blur mode and filter size, creating it on first use.
     *
     * @param {number} blurMode - The blur mode, {@link BLUR_BOX} or {@link BLUR_GAUSSIAN}.
     * @param {number} filterSize - The number of samples of the blur.
     * @returns {Shader} The blur shader.
     * @private
     */
    _getShader(blurMode, filterSize) {
        const cache = this._shaders;
        let blurShader = cache[blurMode][filterSize];
        if (!blurShader) {
            this._weights[filterSize] = gaussWeights(filterSize);

            const defines = new Map();
            defines.set('{SAMPLES}', filterSize);
            if (blurMode === 1) defines.set('GAUSS', '');

            blurShader = ShaderUtils.createShader(this.device, {
                uniqueName: `blurVsm${blurMode}${filterSize}`,
                attributes: { vertex_position: SEMANTIC_POSITION },
                vertexChunk: 'fullscreenQuadVS',
                fragmentChunk: 'blurVSMPS',
                fragmentDefines: defines
            });

            cache[blurMode][filterSize] = blurShader;
        }

        return blurShader;
    }

    /**
     * Renders the VSM blur of a shadow map into a render target, within the blur scissor rectangle.
     *
     * @param {Shader} blurShader - The blur shader.
     * @param {RenderTarget} target - The render target to render into.
     * @param {boolean} precompile - True to only precompile the blur.
     * @private
     */
    _render(blurShader, target, precompile) {
        let pass = this._passes.get(blurShader);
        if (!pass) {
            pass = new RenderPassShaderQuad(this.device);
            pass.name = 'VSMShadowBlur';
            pass.shader = blurShader;

            // the viewport is set to the whole render target, as the pass uses the scissor rectangle
            // only together with it
            pass.viewport = new Vec4();
            pass.scissor = blurScissorRect;
            this._passes.set(blurShader, pass);
        }

        pass.init(target);
        pass.viewport.set(0, 0, target.width, target.height);
        if (precompile) {
            pass.precompile();
        } else {
            pass.render();
        }
    }

    /**
     * Blurs the VSM shadow map of a light, horizontally into a temporary shadow map and vertically
     * back into its own.
     *
     * @param {Light} light - The light.
     * @param {Camera|null} camera - The camera of a directional light, or the shadow camera.
     * @param {number} cascadeMask - The cascades rendered this frame.
     * @param {boolean} [precompile] - True to only precompile the blur.
     */
    apply(light, camera, cascadeMask, precompile = false) {

        const device = this.device;

        DebugGraphics.pushGpuMarker(device, `VSM ${light._node.name}`);

        // render state
        device.setBlendState(BlendState.NOBLEND);

        const lightRenderData = light.getRenderData(light._type === LIGHTTYPE_DIRECTIONAL ? camera : null, 0);
        const shadowCam = lightRenderData.shadowCamera;
        const origShadowMap = shadowCam.renderTarget;

        // temporary render target for blurring
        // TODO: this is probably not optimal and shadow map could have depth buffer on in addition to color buffer,
        // and for blurring only one buffer is needed.
        const tempShadowMap = this.shadowMapCache.get(device, light);
        const tempRt = tempShadowMap.renderTargets[0];

        const blurMode = light.vsmBlurMode;
        const filterSize = light._vsmBlurSize;
        const blurShader = this._getShader(blurMode, filterSize);

        const resolution = light._shadowResolution;
        blurScissorRect.set(1, 1, resolution - 2, resolution - 2);

        // Blur horizontal into scratch storage, including the samples needed at cascade edges.
        this.sourceId.setValue(origShadowMap.colorBuffer);
        pixelOffset[0] = 1 / light._shadowResolution;
        pixelOffset[1] = 0;
        this.pixelOffsetId.setValue(pixelOffset);
        if (blurMode === BLUR_GAUSSIAN) this.weightId.setValue(this._weights[filterSize]);
        this._render(blurShader, tempRt, precompile);

        // Blur vertical
        this.sourceId.setValue(tempRt.colorBuffer);
        pixelOffset[1] = pixelOffset[0];
        pixelOffset[0] = 0;
        this.pixelOffsetId.setValue(pixelOffset);
        if (light._type === LIGHTTYPE_DIRECTIONAL && cascadeMask !== (1 << light.shadowCascadeCount) - 1) {
            // Cached cascades already contain filtered moments. Blurring them again would
            // progressively soften their shadows until their next scheduled update.
            for (let cascade = 0; cascade < light.shadowCascadeCount; cascade++) {
                if (!(cascadeMask & (1 << cascade))) continue;

                const viewport = light.cascades[cascade];
                const x = Math.max(1, viewport.x * resolution);
                const y = Math.max(1, viewport.y * resolution);
                const right = Math.min(resolution - 1, (viewport.x + viewport.z) * resolution);
                const top = Math.min(resolution - 1, (viewport.y + viewport.w) * resolution);
                blurScissorRect.set(x, y, right - x, top - y);
                this._render(blurShader, origShadowMap, precompile);
            }
        } else {
            this._render(blurShader, origShadowMap, precompile);
        }

        // return the temporary shadow map back to the cache
        this.shadowMapCache.add(light, tempShadowMap);

        DebugGraphics.popGpuMarker(device);
    }
}

export { ShadowVsmBlur };
