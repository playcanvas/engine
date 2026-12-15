import { Vec3 } from '../../core/math/vec3.js';
import { random } from '../../core/math/random.js';
import { Color } from '../../core/math/color.js';
import { Entity } from '../entity.js';
import { Debug } from '../../core/debug.js';
import { LIGHTTYPE_DIRECTIONAL, SHADOW_PCF3_32F } from '../../scene/constants.js';
import { BakeLight } from './bake-light.js';

const _tempPoint = new Vec3();

// bake light representing an ambient light (cubemap or constant)
class BakeLightAmbient extends BakeLight {
    constructor(lightmapper) {

        const scene = lightmapper.scene;

        // the occlusion of the ambient light is baked from directional shadows, when their feature
        // is installed
        const castShadows = BakeLight.canBakeShadows(scene, LIGHTTYPE_DIRECTIONAL);
        if (!castShadows) {
            Debug.warnOnce('The lightmapper bakes the ambient light without its occlusion, as featureDirectionalShadows is not listed in AppOptions#features.');
        }

        const lightEntity = new Entity('AmbientLight');
        lightEntity.addComponent('light', {
            type: 'directional',
            affectDynamic: true,
            affectLightmapped: false,
            bake: true,
            bakeNumSamples: scene.ambientBakeNumSamples,
            castShadows,
            shadowDistance: 1,  // this is updated during shadow map rendering
            shadowResolution: 2048,
            shadowType: SHADOW_PCF3_32F,
            color: Color.WHITE,
            intensity: 1,
            bakeDir: false
        });

        // the light accumulates ambient occlusion, which the bake shader then multiplies by the ambient
        // light (and its luminance), so it uses its intensity even with physical units
        super(scene, lightEntity.light.light, lightmapper.lightingParams, false);
    }

    get numVirtualLights() {
        return this.light.bakeNumSamples;
    }

    prepareVirtualLight(index, numVirtualLights) {

        // aim the light from the point on the sphere towards its center: lookAt aims the negative
        // z-axis of the node, which then aims the frame of the light, the way the light shines
        random.spherePointDeterministic(_tempPoint, index, numVirtualLights, 0, this.scene.ambientBakeSpherePart);
        const node = this.light._node;
        node.lookAt(_tempPoint.mulScalar(-1));
        this.light._setFrameRotation(node.getRotation());

        // intensity of the virtual light depends on the sphere part used, and also needs to take into account
        // the fact N dot L used to bake it lowers total intensity
        const fullIntensity = 2 * Math.PI * this.scene.ambientBakeSpherePart;
        this.light.intensity = fullIntensity / numVirtualLights;
    }
}

export { BakeLightAmbient };
