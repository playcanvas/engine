/**
 * @import { ElementInput } from './input/element-input.js'
 * @import { Feature } from '../scene/features/feature.js'
 * @import { GamePads } from '../platform/input/game-pads.js'
 * @import { GraphicsDevice } from '../platform/graphics/graphics-device.js'
 * @import { Keyboard } from '../platform/input/keyboard.js'
 * @import { Mouse } from '../platform/input/mouse.js'
 * @import { PhysicsWorld } from './physics/physics-world.js'
 * @import { TouchDevice } from '../platform/input/touch-device.js'
 */

/**
 * The options of an application, shared by the {@link AppOptions} of each entry point. The
 * AppOptions of each entry point extends it with the features of the devices the entry point
 * supports.
 *
 * @ignore
 */
class AppOptionsBase {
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
     * The features the app requires, such as {@link featureAnim}, {@link featureParticles} or
     * {@link featureGsplat}. A feature brings in everything one piece of engine functionality
     * needs, for example its component system and the resource handlers of its assets, and
     * features the app does not list can be dropped from its bundle by tree-shaking. Features a
     * listed feature depends on are installed with it.
     *
     * @type {Feature[]}
     * @example
     * const options = new AppOptions();
     * options.features = [featureAnim];
     */
    features = [];

    /**
     * The features of the devices the entry point of the options supports, installed before
     * {@link AppOptions#features}: the core shader chunks of each device's shader language. Set by
     * the AppOptions of each entry point. The options of the root entry point support both
     * devices, and those of the 'playcanvas/webgl' and 'playcanvas/webgpu' entry points their
     * device only, so that an application built from one does not bundle the shader chunks of the
     * other device.
     *
     * @type {Feature[]}
     * @ignore
     */
    platformFeatures = [];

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

export { AppOptionsBase };
