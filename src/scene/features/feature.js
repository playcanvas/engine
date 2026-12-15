/**
 * @import { GraphicsDevice } from '../../platform/graphics/graphics-device.js'
 * @import { ShaderChunkCollection } from '../../platform/graphics/shader-chunk-collection.js'
 * @import { Renderer } from '../renderer/renderer.js'
 */

/**
 * What features are installed into: the graphics device, and the renderer. The application is the
 * host; the type only keeps scene level code from referencing it.
 *
 * @typedef {object} FeatureHost
 * @property {GraphicsDevice} graphicsDevice - The graphics device the feature's shader chunks are
 * registered with.
 * @property {Renderer} [renderer] - The renderer.
 * @property {Set<string>} [featureNames] - The names of the features installed into the host,
 * recorded in debug builds only.
 * @ignore
 */

/**
 * An optional part of the engine: the engine code and the shader chunks of one piece of
 * functionality. An application installs the features it uses, and features it does not reference
 * can be dropped by tree-shaking.
 *
 * Features are created at module scope, so every `new Feature()` must be annotated
 * `/* #__PURE__ *\/` for bundlers to drop the features an application does not use, together with
 * the chunks they reference. The constructor must therefore stay free of side effects.
 *
 * A feature is named by the `name` of its definition, in a debug only block, so that release
 * builds strip it and identify features by object:
 *
 * ```javascript
 * export const featureExample = /* #__PURE__ *\/ new Feature({
 *     // #if _DEBUG
 *     name: 'example',
 *     // #endif
 *     requires: [featureOther]
 * });
 * ```
 *
 * The name is part of the definition, rather than set by a statement after it, which would keep
 * the feature in a debug bundle, with the shader chunks it references, even when unused.
 *
 * @ignore
 */
class Feature {
    /**
     * The name of the feature, which only debug builds keep, for the debug checks of installed
     * features and for error messages.
     *
     * @type {string|undefined}
     * @ignore
     */
    name;

    /**
     * The shader chunks of the feature, registered with the graphics device in the language of
     * each collection. A list holds one collection per language, for a feature whose chunks are
     * chosen by package condition, which may resolve to one language or to both.
     *
     * @type {ShaderChunkCollection|ShaderChunkCollection[]|null}
     * @ignore
     */
    chunks;

    /**
     * Creates the engine objects of the feature.
     *
     * @type {((host: FeatureHost) => void)|null}
     * @ignore
     */
    install;

    /**
     * The features this feature needs, installed before it.
     *
     * @type {Feature[]}
     * @ignore
     */
    requires;

    /**
     * The component system classes of the feature. The application creates them together with
     * the component systems of its other features, all in their `order`, rather than the feature
     * creating them when it is installed, so that they handle the per-frame events in the same
     * order however they are added. Only the features listed in the options of the application
     * bring component systems.
     *
     * @type {Function[]}
     * @ignore
     */
    componentSystems;

    /**
     * Creates a new Feature.
     *
     * @param {object} definition - The definition of the feature.
     * @param {string} [definition.name] - The name of the feature, given in a debug only block, so
     * that release builds strip it.
     * @param {ShaderChunkCollection|ShaderChunkCollection[]} [definition.chunks] - The shader
     * chunks of the feature, one collection or a list of them in different languages.
     * @param {(host: FeatureHost) => void} [definition.install] - Creates the engine objects of
     * the feature.
     * @param {Feature[]} [definition.requires] - The features this feature needs.
     * @param {Function[]} [definition.componentSystems] - The component system classes of the
     * feature.
     * @ignore
     */
    constructor({ name, chunks = null, install = null, requires = [], componentSystems = [] }) {
        this.name = name;
        this.chunks = chunks;
        this.install = install;
        this.requires = requires;
        this.componentSystems = componentSystems;
    }
}

export { Feature };
