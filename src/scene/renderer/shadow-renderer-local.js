import { math } from '../../core/math/math.js';
import { Quat } from '../../core/math/quat.js';
import {
    LIGHTTYPE_OMNI, LIGHTTYPE_SPOT
} from '../constants.js';
import { ShadowMap } from './shadow-map.js';
import { RenderPassShadowLocalNonClustered } from './render-pass-shadow-local-non-clustered.js';

const _frameRotation = new Quat();

/**
 * @import { FrameGraph } from '../../scene/frame-graph.js'
 * @import { GraphicsDevice } from '../../platform/graphics/graphics-device.js'
 * @import { Light } from '../../scene/light.js'
 * @import { LightTextureAtlas } from '../lighting/light-texture-atlas.js'
 * @import { Renderer } from './renderer.js'
 * @import { ShadowRenderer } from './shadow-renderer.js'
 */

class ShadowRendererLocal {
    // temporary list to collect lights to render shadows for
    shadowLights = [];

    /** @type {Renderer} */
    renderer;

    /** @type {ShadowRenderer} */
    shadowRenderer;

    /** @type {GraphicsDevice} */
    device;

    constructor(renderer, shadowRenderer) {
        this.renderer = renderer;
        this.shadowRenderer = shadowRenderer;
        this.device = renderer.device;
    }

    // Minimal prerequisite for local shadow-pass creation: ensure the shadow map exists. This is
    // caster- and camera-independent, so it can run early in the frame (before the frame graph is
    // built and before mesh culling), mirroring ShadowRendererDirectional#prepareShadowMap, so the
    // map exists when the frame graph build and the forward pass reference it. Clustered lighting
    // uses the shadow atlas, so no per-light map is allocated.
    prepareShadowMap(light) {
        if (!this.renderer.scene.clusteredLightingEnabled && !light._shadowMap) {
            light._shadowMap = ShadowMap.create(this.device, light);
        }
    }

    // cull local shadow map
    cull(light, comp, casters = null) {

        const isClustered = this.renderer.scene.clusteredLightingEnabled;

        // force light visibility if function was manually called
        light.visibleThisFrame = true;

        // allocate shadow map unless in clustered lighting mode
        this.prepareShadowMap(light);

        const type = light._type;
        const faceCount = type === LIGHTTYPE_SPOT ? 1 : 6;

        for (let face = 0; face < faceCount; face++) {

            // render data are shared between cameras for local lights, so pass null for camera
            const lightRenderData = light.getRenderData(null, face);
            const shadowCam = lightRenderData.shadowCamera;

            shadowCam.nearClip = light.attenuationEnd / 1000;
            shadowCam.farClip = light.attenuationEnd;

            const shadowCamNode = shadowCam._node;
            const lightNode = light._node;
            shadowCamNode.setPosition(lightNode.getPosition());

            if (type === LIGHTTYPE_SPOT) {
                shadowCam.fov = light._outerConeAngle * 2;

                // the camera looks down the negative z-axis of the light's frame, the way the
                // light shines
                shadowCamNode.setRotation(light._getFrameRotation(_frameRotation));

            } else if (type === LIGHTTYPE_OMNI) {

                // when rendering omni shadows to an atlas, use larger fov by few pixels to allow shadow filtering to stay on a single face
                if (isClustered) {
                    // the atlas of clustered lights, created by featureClusteredLights
                    const atlas = /** @type {LightTextureAtlas} */ (this.renderer.lightTextureAtlas);
                    const tileSize = atlas.shadowAtlasResolution * light.atlasViewport.z / 3;    // using 3x3 for cubemap
                    const texelSize = 2 / tileSize;
                    const filterSize = texelSize * atlas.shadowEdgePixels;
                    shadowCam.fov = Math.atan(1 + filterSize) * math.RAD_TO_DEG * 2;
                } else {
                    shadowCam.fov = 90;
                }
            }

            shadowCam.updateFrustum();

            // cull shadow casters - a spot light has a single face and is culled against its
            // frustum, an omni light is culled against all six faces in a single pass below
            if (type === LIGHTTYPE_SPOT) {
                this.shadowRenderer.cullShadowCasters(comp, light, lightRenderData.visibleCasters, shadowCam, casters);
            }
        }

        if (type === LIGHTTYPE_OMNI) {
            this.shadowRenderer.cullShadowCastersOmni(comp, light, casters);
        }
    }

    prepareLights(shadowLights, lights) {

        // A previous frame may have been interrupted before the shadow pass cleared this list.
        shadowLights.length = 0;

        let shadowCamera;
        for (let i = 0; i < lights.length; i++) {
            const light = lights[i];

            if (this.shadowRenderer.needsShadowRendering(light) && light.atlasViewportAllocated) {

                shadowLights.push(light);

                for (let face = 0; face < light.numShadowFaces; face++) {
                    shadowCamera = this.shadowRenderer.prepareFace(light, null, face);
                }
            }
        }

        return shadowCamera;
    }

    /**
     * Prepare render passes for rendering of shadows for local non-clustered lights. Each shadow face
     * is a separate render pass as it renders to a separate render target.
     *
     * @param {FrameGraph} frameGraph - The frame graph.
     * @param {Light[]} localLights - The list of local lights.
     */
    buildNonClusteredRenderPasses(frameGraph, localLights) {

        for (let i = 0; i < localLights.length; i++) {
            const light = localLights[i];

            if (this.shadowRenderer.needsShadowRendering(light)) {

                // only spot lights support VSM
                const applyVsm = light._type === LIGHTTYPE_SPOT;

                // create render pass per face
                const faceCount = light.numShadowFaces;
                for (let face = 0; face < faceCount; face++) {
                    const renderPass = new RenderPassShadowLocalNonClustered(this.device, this.shadowRenderer, light, face, applyVsm);
                    frameGraph.addPass(renderPass);
                }
            }
        }
    }
}

export { ShadowRendererLocal };
