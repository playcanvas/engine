import { Quat } from '../../core/math/quat.js';
import { Vec2 } from '../../core/math/vec2.js';
import { random } from '../../core/math/random.js';
import { LIGHTTYPE_DIRECTIONAL } from '../../scene/constants.js';
import { BakeLight } from './bake-light.js';

const _tempPoint = new Vec2();
const _frameRotation = new Quat();
const _jitter = new Quat();

// a bake light representing a directional, omni or spot type of light
class BakeLightSimple extends BakeLight {
    constructor(lightmapper, light) {
        super(lightmapper.scene, light, lightmapper.lightingParams, lightmapper.scene.physicalUnits);
    }

    get numVirtualLights() {
        // only directional lights support multiple samples
        if (this.light.type === LIGHTTYPE_DIRECTIONAL) {
            return this.light.bakeNumSamples;
        }

        return 1;
    }

    prepareVirtualLight(index, numVirtualLights) {

        // set to original rotation
        const light = this.light;
        light._node.setLocalRotation(this.rotation);

        // random adjustment to the directional light facing, turning the frame of the light around
        // its x and y axes, across the negative z-axis the light shines along
        if (index > 0) {
            const directionalSpreadAngle = light.bakeArea;
            random.circlePointDeterministic(_tempPoint, index, numVirtualLights);
            _tempPoint.mulScalar(directionalSpreadAngle * 0.5);
            const frameRotation = light._nodeToFrameRotation(this.rotation, _frameRotation);
            frameRotation.mul(_jitter.setFromEulerAngles(_tempPoint.x, -_tempPoint.y, 0));
            light._node.setLocalRotation(light._frameToNodeRotation(frameRotation, _jitter));
        }

        // update transform
        light._node.getWorldTransform();

        // split the light between the virtual lights
        this.setBrightnessScale(1 / numVirtualLights);
    }
}

export { BakeLightSimple };
