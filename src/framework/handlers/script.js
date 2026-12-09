import { platform } from '../../core/platform.js';
import { Debug } from '../../core/debug.js';
import { script } from '../script.js';
import { ScriptTypes } from '../script/script-types.js';
import { registerScript } from '../script/script-create.js';
import { ResourceLoader } from './loader.js';
import { ResourceHandler } from './handler.js';
import { hasFeature } from '../../scene/features/constants.js';
import { FEATURE_SCRIPTS } from '../features/constants.js';
import { Script, getDeclaredScriptName, getScriptRegistryName, toLowerCamelCase } from '../script/script.js';

/**
 * @import { AppBase } from '../app-base.js'
 */

/**
 * Resource handler for loading JavaScript files dynamically. Two types of JavaScript files can be
 * loaded, PlayCanvas scripts which contain calls to {@link createScript}, or regular JavaScript
 * files, such as third-party libraries.
 *
 * @category Asset
 */
class ScriptHandler extends ResourceHandler {
    /**
     * Create a new ScriptHandler instance.
     *
     * @param {AppBase} app - The running {@link AppBase}.
     * @ignore
     */
    constructor(app) {
        super(app, 'script');

        Debug.assert(hasFeature(app.graphicsDevice, FEATURE_SCRIPTS), 'The script handler is installed by featureScripts. Add it to AppOptions#features instead of listing the handler in AppOptions#resourceHandlers.');

        this._scripts = { };
        this._cache = { };

        /**
         * The file hash each module script was first imported with, by its URL without the query.
         *
         * @type {Map<string, string>}
         * @private
         */
        this._modules = new Map();
    }

    clearCache() {
        for (const key in this._cache) {
            const element = this._cache[key];
            const parent = element.parentNode;
            if (parent) {
                parent.removeChild(element);
            }
        }
        this._cache = {};
    }

    load(url, callback, asset) {
        // Scripts don't support bundling since we concatenate them. Below is for consistency.
        if (typeof url === 'string') {
            url = {
                load: url,
                original: url
            };
        }

        const self = this;
        script.app = this._app;

        // the key the loader cached this script under, cleared once loaded so an edit loads it again
        const key = ResourceLoader.makeKey(url.load, 'script');

        const onScriptLoad = (url.load, (err, url, extra) => {
            if (!err) {
                const obj = { };

                for (let i = 0; i < ScriptTypes._types.length; i++) {
                    obj[ScriptTypes._types[i].name] = ScriptTypes._types[i];
                }

                ScriptTypes._types.length = 0;

                callback(null, obj, extra);

                // no cache for scripts
                delete self._loader._cache[key];
            } else {
                callback(err);
            }
        });

        // check if we're loading a module or a classic script
        const [basePath] = url.load.split('?');
        const isEsmScript = basePath.endsWith('.mjs');

        if (isEsmScript) {
            // the first import uses the plain URL, so it is the same module that other scripts import.
            // the browser keeps a module for as long as the page, so a file edited since then is
            // imported under a new URL to evaluate its new code
            const hash = asset?.file?.hash;
            const first = this._modules.get(basePath);
            if (first === undefined) {
                this._modules.set(basePath, hash ?? '');
            }
            const edited = first !== undefined && !!hash && hash !== first;
            this._loadModule(edited ? `${basePath}?t=${hash}` : basePath, onScriptLoad);
        } else {
            this._loadScript(url.load, onScriptLoad);
        }
    }

    open(url, data) {
        return data;
    }

    patch(asset, assets) { }

    _loadScript(url, callback) {
        const head = document.head;
        const element = document.createElement('script');
        this._cache[url] = element;

        // use async=false to force scripts to execute in order
        element.async = false;

        element.addEventListener('error', (e) => {
            callback(`Script: ${e.target.src} failed to load`);
        }, false);

        let done = false;
        element.onload = element.onreadystatechange = function () {
            if (!done && (!this.readyState || (this.readyState === 'loaded' || this.readyState === 'complete'))) {
                done = true; // prevent double event firing
                callback(null, url, element);
            }
        };
        // set the src attribute after the onload callback is set, to avoid an instant loading failing to fire the callback
        element.src = url;

        head.appendChild(element);
    }

    _loadModule(url, callback) {

        // resolve a relative URL as the page would in a browser, and against the working directory
        // in Node.js, rather than against the location of the engine module
        let baseUrl = import.meta.url;
        if (platform.browser && window.location.origin !== 'null') {
            baseUrl = window.location.origin + window.location.pathname;
        } else if (platform.environment === 'node') {
            const cwdUrl = new URL('file:///');
            cwdUrl.pathname = `${process.cwd()}/`;
            baseUrl = cwdUrl.href;
        }
        const importUrl = new URL(url, baseUrl);

        // @ts-ignore
        import(importUrl.toString()).then((module) => {

            const filename = /** @type {string} */ (importUrl.pathname.split('/').pop());
            const scriptSchema = this._app.assets.find(filename, 'script')?.data?.scripts;

            for (const key in module) {
                const scriptClass = module[key];
                const extendsScriptType = scriptClass.prototype instanceof Script;

                if (extendsScriptType) {

                    // the name declared on THIS class, as a static field or through the setter; an
                    // inherited one belongs to a base
                    const declaredName = getDeclaredScriptName(scriptClass);

                    // a base class extended by scripts declares a null name, and is not a script itself
                    if (declaredName === null) {
                        continue;
                    }

                    if (!declaredName) {
                        Debug.warnOnce(`The Script class "${scriptClass.name}" must have a static "scriptName" property: \`${scriptClass.name}.scriptName = "${toLowerCamelCase(scriptClass.name)}";\`. This will be an error in future versions of PlayCanvas.`);
                    }

                    const scriptName = getScriptRegistryName(scriptClass);

                    // skip exports whose name cannot be resolved rather than registering under an
                    // invalid key
                    if (!scriptName) {
                        Debug.error(`Script class exported as '${key}' from '${url}' has no resolvable name and was skipped. Add a static "scriptName" property.`);
                        continue;
                    }

                    // Register the script name
                    registerScript(scriptClass, scriptName, this._app);

                    // Store any schema associated with the script
                    if (scriptSchema) this._app.scripts.addSchema(scriptName, scriptSchema[scriptName]);
                }
            }

            callback(null, url, null);

        }).catch((err) => {
            callback(err);
        });
    }
}

export { ScriptHandler };
