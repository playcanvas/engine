import { math } from '../../../core/math/math.js';
import { PIXELFORMAT_RGBA8 } from '../../../platform/graphics/constants.js';
import glslComposeCasPS from './glsl/compose-ps.js';
import wgslComposeCasPS from './wgsl/compose-ps.js';
import { CameraFrameEffect } from '../../render-passes/camera-frame-effect.js';
import { COMPOSESLOT_SCENE } from '../../render-passes/constants.js';

/**
 * @import { GraphicsDevice } from '../../../platform/graphics/graphics-device.js'
 */

/**
 * The sharpening effect, using contrast adaptive sharpening (CAS). This can be used to increase the
 * sharpness of the rendered image, often to counteract the blurriness of the TAA effect, or of
 * rendering to a lower resolution render target.
 *
 * Applied to the scene image, after the fringing and ahead of the other effects. With an HDR scene
 * format, the sharpening adapts to the exposed image, so it looks the same at any exposure.
 *
 * Every {@link CameraFrame} constructs and registers one, whose sharpness is set through
 * {@link CameraFrame#rendering}, and which is available as `cameraFrame.getEffect('cas')`.
 *
 * @category Graphics
 */
class CasEffect extends CameraFrameEffect {
    /**
     * The sharpening intensity, 0-1 range. Defaults to 0, making it disabled.
     *
     * @type {number}
     */
    sharpness = 0;

    /**
     * @param {GraphicsDevice} device - The graphics device.
     */
    constructor(device) {
        super(device, 'cas', {
            slot: COMPOSESLOT_SCENE,
            glsl: glslComposeCasPS,
            wgsl: wgslComposeCasPS
        });


        // CAS works on an LDR image; until the scene format is known, assume an HDR one
        this.setDefine('CAS_HDR', true);
    }

    /**
     * Gets whether the effect contributes to the frame. A zero sharpness disables it, the
     * sharpness being the effect's on/off control.
     *
     * @type {boolean}
     */
    get active() {
        return this.enabled && this.sharpness > 0;
    }

    update() {
        // an HDR scene is mapped to LDR around the sharpening
        const format = this.cameraFrame?.hdrFormat;
        if (format !== undefined) {
            this.setDefine('CAS_HDR', format !== PIXELFORMAT_RGBA8);
        }

        this.setUniform('sharpness', math.lerp(-0.125, -0.2, this.sharpness));
    }
}

export { CasEffect };
