import { expect } from 'chai';

import refractionDynamicGLSL from '../../../src/scene/shader-lib/glsl/chunks/lit/frag/refractionDynamic.js';
import refractionDynamicWGSL from '../../../src/scene/shader-lib/wgsl/chunks/lit/frag/refractionDynamic.js';

// Dynamic refraction samples the scene colour map. Where nothing was drawn behind the material
// (a transparent canvas over the host page) that sample is the clear colour with alpha below 1,
// so the chunk must keep the sampled alpha and fill the missing backdrop from the environment
// along the refracted direction instead of refracting black.
describe('Lit shader dynamic refraction backdrop', function () {

    it('keeps the scene colour map alpha in GLSL', function () {
        expect(refractionDynamicGLSL).to.contain('sceneAlpha = sceneSample.a;');
        expect(refractionDynamicGLSL).to.contain('backdropAlpha.r = sceneAlpha;');
        expect(refractionDynamicGLSL).to.contain('backdropAlpha.b = sceneAlpha;');
    });

    it('adds the environment where the backdrop is missing in GLSL', function () {
        expect(refractionDynamicGLSL).to.contain('#if LIT_REFLECTION_SOURCE != NONE');
        expect(refractionDynamicGLSL).to.contain(
            'refraction += dReflection.rgb * (vec3(1.0) - backdropAlpha);'
        );
    });

    it('keeps the scene colour map alpha in WGSL', function () {
        expect(refractionDynamicWGSL).to.contain('sceneAlpha = sceneSample.a;');
        expect(refractionDynamicWGSL).to.contain('backdropAlpha.r = sceneAlpha;');
        expect(refractionDynamicWGSL).to.contain('backdropAlpha.b = sceneAlpha;');
    });

    it('adds the environment where the backdrop is missing in WGSL', function () {
        expect(refractionDynamicWGSL).to.contain('#if LIT_REFLECTION_SOURCE != NONE');
        expect(refractionDynamicWGSL).to.contain(
            'refraction += dReflection.rgb * (vec3f(1.0) - backdropAlpha);'
        );
    });
});
