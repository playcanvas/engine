/**
 * @import { ElementInput } from './input/element-input.js'
 * @import { Feature } from '../scene/features/feature.js'
 * @import { GamePads } from '../platform/input/game-pads.js'
 * @import { GraphicsDevice } from '../platform/graphics/graphics-device.js'
 * @import { Keyboard } from '../platform/input/keyboard.js'
 * @import { Material } from '../scene/materials/material.js'
 * @import { Mouse } from '../platform/input/mouse.js'
 * @import { PhysicsWorld } from './physics/physics-world.js'
 * @import { TouchDevice } from '../platform/input/touch-device.js'
 */

/**
 * AppOptions holds configuration settings utilized in the creation of an {@link AppBase} instance.
 * It allows functionality to be included or excluded from the AppBase instance.
 *
 * @category Framework
 */
class AppOptions {
    /**
     * Input handler for {@link ElementComponent}s.
     *
     * @type {ElementInput}
     */
    elementInput;

    /**
     * Keyboard handler for input.
     *
     * @type {Keyboard}
     */
    keyboard;

    /**
     * Mouse handler for input.
     *
     * @type {Mouse}
     */
    mouse;

    /**
     * TouchDevice handler for input.
     *
     * @type {TouchDevice}
     */
    touch;

    /**
     * Gamepad handler for input.
     *
     * @type {GamePads}
     */
    gamepads;

    /**
     * Prefix to apply to script urls before loading.
     *
     * @type {string}
     */
    scriptPrefix;

    /**
     * Prefix to apply to asset urls before loading.
     *
     * @type {string}
     */
    assetPrefix;

    /**
     * Scripts in order of loading first.
     *
     * @type {string[]}
     */
    scriptsOrder;

    /**
     * The physics backend used to simulate rigid bodies, collisions and joints, such as
     * {@link NullPhysicsWorld} or a backend of the application. When set, the application installs
     * it into the {@link RigidBodyComponentSystem} during {@link AppBase#init}, so
     * {@link AppOptions#features} must list {@link featurePhysics}, which brings the physics
     * components without bundling a backend. The rigid body system registers its contact
     * listener with the world. When omitted, {@link featurePhysicsAmmo} creates an
     * {@link AmmoPhysicsWorld} once the application libraries have loaded, if the Ammo.js
     * WasmModule is present. The application takes ownership of the world and destroys it with
     * the application.
     *
     * @type {PhysicsWorld}
     * @alpha
     */
    physicsWorld;

    /**
     * The graphics device.
     *
     * @type {GraphicsDevice}
     */
    graphicsDevice;

    /**
     * The material of meshes without a material, such as render components of a primitive type
     * created without one. Without it, {@link featureDefaultMaterial}, which {@link featureAll}
     * includes, makes a {@link StandardMaterial} the default material, and without that feature
     * meshes without a material are not rendered. It takes precedence over the feature.
     *
     * @type {Material|undefined}
     * @example
     * const options = new AppOptions();
     * options.defaultMaterial = new StandardMaterial();
     */
    defaultMaterial;

    /**
     * The features the app requires. A feature brings in everything one piece of engine
     * functionality needs, for example its component system and the resource handlers of its
     * assets, and features the app does not list can be dropped from its bundle by tree-shaking.
     * Features a listed feature depends on are installed with it. Without a feature, its
     * components, asset types and settings report the feature to add in debug builds.
     *
     * What needs which feature:
     *
     * - Components: "anim" needs {@link featureAnim}; "audiolistener" and "sound" need
     * {@link featureSound}; "element", "screen", "button", "layoutgroup", "layoutchild",
     * "scrollview" and "scrollbar" need {@link featureUi}; "collision", "rigidbody" and "joint"
     * need {@link featurePhysicsAmmo}, or {@link featurePhysics} with a physics backend of the
     * application; "gsplat" needs {@link featureGsplat}; "light" needs {@link featureLights};
     * "model" needs {@link featureModel}; "particlesystem" needs {@link featureParticles}; "render"
     * needs {@link featureRender}; "script" needs {@link featureScripts}; and "sprite" needs
     * {@link featureSprites}. The camera component is part of the core.
     * - Lights: {@link featureLights} brings {@link featureLightsBasic},
     * {@link featureDirectionalShadows} (with {@link featureDirectionalPcf},
     * {@link featureDirectionalPcss} and {@link featureDirectionalVsm}),
     * {@link featureLocalShadows} and {@link featureClusteredLights}, which can also be listed on
     * their own. Area lights need {@link featureAreaLights}. Lights shine along the negative z-axis
     * of their entity; the deprecated {@link featureLegacyLightDirection} keeps the negative y-axis
     * direction of engine V2.
     * - Asset types: "texture" needs {@link featureTextureAssets}, which brings the feature of each
     * format, {@link featureTextureImage}, {@link featureTextureBasis}, {@link featureTextureDds},
     * {@link featureTextureKtx} and {@link featureTextureHdr}; "gltf" and "container", its older
     * name, need {@link featureGltfAssets}, which brings {@link featureGltfBasic}, {@link featureGltfDraco}
     * and {@link featureGltfMeshopt}; "font" needs {@link featureFontAssets}; "animation",
     * "animclip" and "animstategraph" need {@link featureAnim}; "audio" needs {@link featureSound};
     * "script" needs {@link featureScripts}; "gsplat" needs {@link featureGsplat}; "model" needs
     * {@link featureModel}; "textureatlas" and "sprite" need {@link featureTextureAtlasAssets};
     * "cubemap" needs {@link featureCubemapAssets}; "scene", "hierarchy", "template", "material"
     * and "folder" need {@link featureProjectAssets}; and "bundle" needs {@link featureBundles}.
     * "json", "text", "binary", "html", "css" and "shader" are part of the core.
     * - Sky: drawing the sky behind the scene, {@link Scene#background}, needs {@link featureBackground}.
     * Lighting the scene, {@link Scene#environment}, needs no feature.
     * - Other: {@link AppBase#xr} needs {@link featureXr}, {@link AppBase#lightmapper} needs
     * {@link featureLightmapper}, {@link AppBase#batcher} needs {@link featureBatching},
     * {@link AppBase#i18n} with localization assets needs {@link featureI18n},
     * {@link GraphicsDevice#gpuProfiler} needs {@link featureGpuProfiler}, and meshes without a
     * material need {@link featureDefaultMaterial} or {@link AppOptions#defaultMaterial}.
     *
     * The features form a tree, and listing a feature brings the features below it.
     * {@link featureAll} brings every feature but the deprecated APIs, to start with everything
     * and list the individual features later. {@link featureLegacy} brings the deprecated APIs:
     *
     * ```text
     * featureAll
     * ├─ featureDefaultMaterial
     * ├─ featureRender
     * ├─ featureLights
     * │  ├─ featureLightsBasic
     * │  ├─ featureDirectionalShadows
     * │  │  ├─ featureDirectionalPcf
     * │  │  ├─ featureDirectionalPcss
     * │  │  └─ featureDirectionalVsm
     * │  ├─ featureLocalShadows
     * │  └─ featureClusteredLights
     * ├─ featureAreaLights
     * ├─ featureParticles
     * ├─ featureGsplat
     * ├─ featureSprites
     * ├─ featureModel
     * ├─ featureBatching
     * ├─ featureLightmapper
     * ├─ featureXr
     * ├─ featureGpuProfiler
     * ├─ featureUi
     * ├─ featureFontAssets
     * ├─ featureTextureAssets
     * │  ├─ featureTextureImage
     * │  ├─ featureTextureDds
     * │  ├─ featureTextureKtx
     * │  ├─ featureTextureHdr
     * │  └─ featureTextureBasis
     * ├─ featureGltfAssets
     * │  ├─ featureGltfBasic
     * │  ├─ featureGltfDraco
     * │  └─ featureGltfMeshopt
     * ├─ featureTextureAtlasAssets
     * ├─ featureCubemapAssets
     * ├─ featureProjectAssets
     * ├─ featureBundles
     * ├─ featureAnim
     * ├─ featureSound
     * ├─ featureScripts
     * ├─ featurePhysicsAmmo
     * │  └─ featurePhysics
     * ├─ featureI18n
     * └─ featureBackground
     *
     * featureLegacy
     * ├─ featureLegacyMaterials
     * ├─ featureLegacyLightDirection
     * ├─ featureLegacySky
     * └─ featureLegacyTexture
     * ```
     *
     * To bundle less, list the features below a feature that the application uses instead of the
     * feature itself. A feature below another works on its own, and brings what it builds on. For
     * example, list {@link featureDirectionalPcf} instead of {@link featureLights} for directional
     * lights with PCF shadows only, as it brings light components too, {@link featureTextureImage}
     * instead of {@link featureTextureAssets} for PNG, JPEG and WebP textures only, or
     * {@link featureGltfBasic} instead of {@link featureGltfAssets} for glTF files without
     * compressed meshes. The asserts of debug builds name the feature to add when a part of the
     * engine is used without its feature.
     *
     * List {@link featureLegacy} next to the other features while an application moves to the
     * current APIs, for example `[featureAll, featureLegacy]`, or only the deprecated APIs it
     * uses, such as {@link featureLegacyMaterials} for the gloss and environment APIs of
     * {@link StandardMaterial}, {@link featureLegacyLightDirection} for lights shining along the
     * negative y-axis of their entity, {@link featureLegacySky} for the sky and environment API of
     * engine V2, such as the `envAtlas` and `skybox` properties of the scene, or
     * {@link featureLegacyTexture} for the texture API of engine V2, such as `lock`, `setSource` and
     * `upload`.
     *
     * @type {Feature[]}
     * @example
     * const options = new AppOptions();
     * // an application that renders glTF files with lights and scripts
     * options.features = [
     *     featureRender, featureLights, featureScripts, featureGltfAssets, featureTextureAssets
     * ];
     * @example
     * // the same application, bundling only what it uses: directional lights with PCF shadows,
     * // glTF files without compressed meshes, and image textures
     * const options = new AppOptions();
     * options.features = [
     *     featureRender, featureDirectionalPcf, featureScripts, featureGltfBasic,
     *     featureTextureImage
     * ];
     */
    features = [];

    /**
     * Whether the app announces itself to developer tools, such as the PlayCanvas Inspector
     * browser extension, so they can find and inspect it. Set to false to keep a production build
     * from announcing itself. This is an opt-out, not a protection: code running on the page can
     * still reach the app by other means. Defaults to true.
     *
     * @type {boolean}
     */
    devtools = true;
}

export { AppOptions };
