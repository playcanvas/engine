import { Debug } from '../core/debug.js';
import { Color } from '../core/math/color.js';
import { skyReplacement } from './scene-legacy-hints.js';
import { ConstantSky } from './sky/constant-sky.js';
import { LegacyImageSky } from './sky/legacy-image-sky.js';
import { ENVATLAS_LEVELS } from './sky/sky.js';
import { assignSkyboxSky, setSkyboxTextures } from './sky/skybox-sky.js';
import { SkySettings } from './skybox/sky-settings.js';

/**
 * @import { Scene } from './scene.js'
 */

// The sky API of engine V2 on the scene, which featureLegacySky installs. Only the feature imports
// this module, so applications without the feature do not bundle it.
//
// The properties set the environment and the background of the scene together, and the last one set
// is used, whichever API it is set through.

/**
 * The sky made of the skybox and the environment atlas, which can light the scene without being
 * drawn.
 *
 * @ignore
 */
class LegacySky extends LegacyImageSky {
    /**
     * Whether the sky is drawn, see {@link SkySettings#enabled}.
     */
    enabled = true;

    /**
     * The sky lighting the scene while there is no skybox, of the ambientLight color of the scene.
     */
    ambientSky = new ConstantSky(Color.BLACK);

    get visible() {
        return this.enabled && super.visible;
    }
}

const deprecated = (name) => {
    Debug.deprecated(`Scene#${name} is deprecated. ${skyReplacement(name)}`);
};

// a texture of the sky made of the skybox
const textureAccessor = textureName => ({
    get: scene => scene._skyboxSky[textureName],
    set: (scene, value) => {
        scene._skyboxSky[textureName] = value;
        assignSkyboxSky(scene, value);
    }
});

// a setting both the environment and the background have
const sharedAccessor = settingName => ({
    get: scene => scene.background[settingName],
    set: (scene, value) => {
        scene.background[settingName] = value;
        scene.environment[settingName] = value;
    }
});

const accessors = {
    envAtlas: /* #__PURE__ */ textureAccessor('envLighting'),
    skybox: /* #__PURE__ */ textureAccessor('skyCubemap'),
    skyboxIntensity: /* #__PURE__ */ sharedAccessor('intensity'),
    skyboxLuminance: /* #__PURE__ */ sharedAccessor('luminance'),
    skyboxRotation: /* #__PURE__ */ sharedAccessor('rotation'),
    skyboxMip: {
        get: scene => scene.background.blur * ENVATLAS_LEVELS,
        set: (scene, value) => {
            scene.background.blur = value / ENVATLAS_LEVELS;
        }
    },
    skyboxHighlightMultiplier: {
        get: scene => scene.background.highlightMultiplier,
        set: (scene, value) => {
            scene.background.highlightMultiplier = value;
        }
    },
    ambientLight: {
        get: scene => scene._skyboxSky.ambientSky.color,
        set: (scene, value) => {
            scene._skyboxSky.ambientSky.color = value;
        }
    },
    ambientLuminance: {
        get: scene => scene.environment.luminance,
        set: (scene, value) => {
            // the luminance is that of the skybox when there is one
            if (scene.environment.sky === scene._skyboxSky.ambientSky) {
                scene.environment.luminance = value;
            }
        }
    },
    sky: {
        get: scene => scene._sky
    }
};

/**
 * Defines the sky API of engine V2 on a scene: the envAtlas, skybox and sky properties, those
 * starting with `skybox` and `ambient`, and setSkybox.
 *
 * @param {Scene} scene - The scene.
 * @ignore
 */
const installLegacySky = (scene) => {
    const sky = new LegacySky();
    scene._skyboxSky = sky;
    scene._sky = new SkySettings(scene, sky);
    scene.environment.sky = sky.ambientSky;

    // on the scene itself, so that the scenes of other applications are left alone
    for (const name in accessors) {
        const { get, set } = accessors[name];
        Object.defineProperty(scene, name, {
            get: () => {
                deprecated(name);
                return get(scene);
            },
            set: set && ((value) => {
                deprecated(name);
                set(scene, value);
            }),
            configurable: true
        });
    }

    scene.setSkybox = (textures) => {
        deprecated('setSkybox');
        setSkyboxTextures(scene, null);
        setSkyboxTextures(scene, textures);
    };
};

export { LegacySky, installLegacySky };
