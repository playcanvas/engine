import { Debug } from '../core/debug.js';
import { platform } from '../core/platform.js';
import { getFetchCredentials, http } from '../platform/net/http.js';
import {
    WASMMODULE_AMMO, WASMMODULE_BASIS, WASMMODULE_DRACO, WASMMODULE_MESHOPT, WASMMODULE_ZSTD
} from './constants.js';

// the modules running on web workers: their script is downloaded and their wasm compiled once, and
// each worker instantiates them
const workerModules = [WASMMODULE_BASIS, WASMMODULE_DRACO];

// the modules that are JavaScript modules, embedding their wasm, which are imported
const importedModules = [WASMMODULE_MESHOPT];

// the number of times a failed download of the script of a module running on workers is retried
const defaultMaxRetries = 5;

// wrapper function that caches the func result on first invocation and
// then subsequently returns the cached value
const cachedResult = (func) => {
    const uninitToken = {};
    let result = uninitToken;
    return () => {
        if (result === uninitToken) {
            result = func();
        }
        return result;
    };
};

class Impl {
    static modules = {};

    // the number of failed imports, which gives the url of each later import a distinct fragment
    static failedImports = 0;

    // returns true if the running host supports wasm modules (all browsers except IE)
    static wasmSupported = cachedResult(() => {
        try {
            if (typeof WebAssembly === 'object' && typeof WebAssembly.instantiate === 'function') {
                const module = new WebAssembly.Module(Uint8Array.of(0x0, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00));
                if (module instanceof WebAssembly.Module) {
                    return new WebAssembly.Instance(module) instanceof WebAssembly.Instance;
                }
            }
        } catch (e) { }
        return false;
    });

    // load a script
    static loadScript(url, callback) {
        const s = document.createElement('script');
        s.setAttribute('src', url);
        s.onload = () => {
            callback(null);
        };
        s.onerror = () => {
            callback(`Failed to load script='${url}'`);
        };
        document.body.appendChild(s);
    }

    // call every function, also when one throws, and then rethrow the first exception, so that a
    // throwing callback leaves no other request unanswered
    static callAll(calls) {
        let first = null;
        for (const call of calls) {
            try {
                call();
            } catch (exception) {
                first ??= { exception };
            }
        }
        if (first) {
            throw first.exception;
        }
    }

    // the error of a module whose config has no url it can load
    static noUrlError(moduleName) {
        return Impl.wasmSupported() ?
            `The config of module=${moduleName} needs a glueUrl and a wasmUrl, or a fallbackUrl.` :
            `The config of module=${moduleName} needs a fallbackUrl, as WebAssembly is not supported.`;
    }

    // #if _DEBUG
    // report a module name in other letter case than the engine's, which configures an unrelated
    // module, and the options of the deprecated initialize functions, which do nothing here
    static checkConfig(moduleName, config) {
        const name = String(moduleName).toLowerCase();
        const known = [WASMMODULE_AMMO, WASMMODULE_BASIS, WASMMODULE_DRACO, WASMMODULE_MESHOPT, WASMMODULE_ZSTD];
        const match = known.find((knownName) => {
            const lower = knownName.toLowerCase();
            return knownName !== moduleName && (name === lower || name === lower.replace(/decoder(module)?$/, ''));
        });
        if (match) {
            Debug.warnOnce(`WasmModule: '${moduleName}' is not the name of an engine module, so the engine does not use its config. Did you mean '${match}'? Use the WASMMODULE_ constants for the names.`);
        }

        if (config?.jsUrl !== undefined) {
            Debug.removed(`The jsUrl option of WasmModule.setConfig is removed. Give the URL of the glue script of module=${moduleName} as glueUrl instead.`);
        }

        if (config?.lazyInit !== undefined) {
            Debug.removed(`The lazyInit option of WasmModule.setConfig is removed, as modules load when they are first needed. Call WasmModule.getInstance to load module=${moduleName} before that.`);
        }
    }
    // #endif

    // load a module, calling the callback once, with an error or the instance
    static load(moduleName, config, callback) {
        if (workerModules.includes(moduleName)) {
            Impl.loadForWorkers(moduleName, config, callback);
        } else if (importedModules.includes(moduleName)) {
            Impl.importModule(moduleName, config, callback);
        } else {
            Impl.loadWasm(moduleName, config, callback);
        }
    }

    // load a wasm module with a script element and instantiate it, calling the callback once, with
    // an error or the instance
    static loadWasm(moduleName, config, callback) {
        let done = false;
        let callbackThrew = false;
        const finish = (err, instance) => {
            if (!done) {
                done = true;
                try {
                    callback(err, instance);
                } catch (e) {
                    callbackThrew = true;
                    throw e;
                }
            }
        };

        const loadUrl = (Impl.wasmSupported() && config.glueUrl && config.wasmUrl) ? config.glueUrl : config.fallbackUrl;
        if (loadUrl) {
            Impl.loadScript(loadUrl, (err) => {
                if (err) {
                    finish(err, null);
                } else {
                    const module = window[moduleName];

                    // clear the module from the global window since we used to store global instance here
                    window[moduleName] = undefined;

                    if (typeof module !== 'function') {
                        finish(`Script='${loadUrl}' did not define module=${moduleName}`, null);
                        return;
                    }

                    const fail = (err) => {
                        finish(`wasm module failed: ${String(err?.message ?? err)}`, null);
                    };

                    // instantiate the module. A factory that throws, or returns no promise, fails the
                    // load like one that rejects
                    try {
                        module({
                            locateFile: () => config.wasmUrl,
                            onAbort: (what) => {
                                finish(what ? `wasm module aborted: ${what}` : 'wasm module aborted.', null);
                            }
                        }).then((instance) => {
                            finish(null, instance);
                        }, fail);
                    } catch (err) {
                        // the load can be reported synchronously, by an abort or by the thenable of an
                        // older Emscripten module: an exception the callback threw then propagates,
                        // and one the factory throws after aborting was reported already
                        if (callbackThrew) {
                            throw err;
                        }
                        fail(err);
                    }
                }
            });
        } else {
            finish(Impl.noUrlError(moduleName), null);
        }
    }

    // download the script of a module running on workers and compile its wasm, for the workers to
    // instantiate, calling the callback once, with an error or the instance: the script source and
    // the compiled module, which is null for the fallback script
    static loadForWorkers(moduleName, config, callback) {
        const useWasm = !!(Impl.wasmSupported() && config.glueUrl && config.wasmUrl);
        const scriptUrl = useWasm ? config.glueUrl : config.fallbackUrl;
        if (!scriptUrl) {
            callback(Impl.noUrlError(moduleName), null);
            return;
        }

        const maxRetries = config.maxRetries ?? defaultMaxRetries;
        const source = new Promise((resolve, reject) => {
            const options = {
                cache: true,
                responseType: 'text',
                retry: maxRetries > 0,
                maxRetries: maxRetries
            };
            http.get(scriptUrl, options, (err, response) => {
                if (err) {
                    reject(new Error(`Failed to load script='${scriptUrl}' (${err?.message ?? err})`));
                } else {
                    resolve(response);
                }
            });
        });

        const module = useWasm ? Impl.compileWasm(config.wasmUrl) : null;

        Promise.all([source, module]).then(([source, module]) => {
            callback(null, { source, module });
        }, (err) => {
            callback(String(err?.message ?? err), null);
        });
    }

    // download and compile a wasm module
    static compileWasm(url) {
        const credentials = getFetchCredentials();

        const compileBuffer = () => {
            return fetch(url, { credentials })
            .then((response) => {
                if (!response.ok) {
                    throw new Error(`status ${response.status}`);
                }
                return response.arrayBuffer();
            })
            .then(buffer => WebAssembly.compile(buffer));
        };

        const compiled = WebAssembly.compileStreaming ?
            WebAssembly.compileStreaming(fetch(url, { credentials })).catch((err) => {
                Debug.warn(`compileStreaming() failed for ${url} (${err}), falling back to arraybuffer download.`);
                return compileBuffer();
            }) :
            compileBuffer();

        return compiled.catch((err) => {
            throw new Error(`Failed to compile wasm='${url}' (${err?.message ?? err})`);
        });
    }

    // resolve a relative module url as the page or worker would, as a dynamic import resolves it
    // against the engine instead
    static resolveImportUrl(url) {
        let baseUrl;
        if (platform.environment === 'node') {
            const cwdUrl = new URL('file:///');
            cwdUrl.pathname = `${process.cwd()}/`;
            baseUrl = cwdUrl.href;
        } else {
            // the document base honors <base href>, and a worker has no document
            baseUrl = globalThis.document?.baseURI ?? globalThis.location?.href;
        }

        const resolved = new URL(url, baseUrl);

        // browsers keep a failed module import for its url, so a retry imports a distinct url. A
        // fragment is not sent to the server, so signed urls stay valid.
        if (Impl.failedImports > 0) {
            resolved.hash = `wasm-module-retry-${Impl.failedImports}`;
        }

        return resolved.toString();
    }

    // import a JavaScript module, or take the decoder object the config gives instead, calling the
    // callback once, with an error or the instance: the module's export named after it, or its
    // default export, once its `ready` promise, if it has one, resolves
    static importModule(moduleName, config, callback) {
        let instance;
        if (config.decoder) {
            instance = Promise.resolve(config.decoder);
        } else if (config.url) {
            // @ts-ignore
            instance = import(Impl.resolveImportUrl(config.url)).then(
                exports => exports[moduleName] ?? exports.default,
                (err) => {
                    Impl.failedImports++;
                    throw new Error(`Failed to import module='${config.url}' (${err?.message ?? err})`);
                }
            );
        } else {
            callback(`The config of module=${moduleName} needs a url or a decoder.`, null);
            return;
        }

        instance
        .then(instance => (instance?.ready ? Promise.resolve(instance.ready).then(() => instance) : instance))
        .then((instance) => {
            callback(null, instance);
        }, (err) => {
            callback(String(err?.message ?? err), null);
        });
    }

    // get state object for the named module
    static getModule(name) {
        if (!Impl.modules.hasOwnProperty(name)) {
            Impl.modules[name] = {
                config: null,
                initializing: false,
                instance: null,
                callbacks: []
            };
        }
        return Impl.modules[name];
    }

    static initialize(moduleName, module) {
        if (module.initializing) {
            return;
        }

        const config = module.config;

        module.initializing = true;
        Impl.load(moduleName, config, (err, instance) => {
            // after a failure, the next request or configuration loads the module again
            module.initializing = false;
            const requests = module.callbacks;
            if (err) {
                // requests without an error callback keep waiting for a later load
                module.callbacks = requests.filter(request => !request.errorCallback);
                Impl.callAll([
                    () => {
                        if (config.errorHandler) {
                            config.errorHandler(err);
                        } else {
                            console.error(`failed to initialize module=${moduleName} error=${err}`);
                        }
                    },
                    ...requests.map(request => () => request.errorCallback?.(err))
                ]);
            } else {
                module.instance = instance;
                module.callbacks = [];
                Impl.callAll(requests.map(request => () => request.callback(instance)));
            }
        });
    }
}

/**
 * @callback ModuleErrorCallback
 * Callback used by {@link WasmModule.setConfig} and {@link WasmModule.getInstance}.
 * @param {string} error - If the instance fails to load this will contain a description of the error.
 * @returns {void}
 */

/**
 * @callback ModuleInstanceCallback
 * Callback used by {@link WasmModule.getInstance}.
 * @param {any} moduleInstance - The module instance.
 * @returns {void}
 */

/**
 * A pure static utility class which configures and loads
 * [WebAssembly](https://developer.mozilla.org/en-US/docs/WebAssembly) modules, including the ones
 * the engine uses: the Basis transcoder ({@link WASMMODULE_BASIS}), the Draco mesh decoder
 * ({@link WASMMODULE_DRACO}), the meshoptimizer decoder ({@link WASMMODULE_MESHOPT}) and the zstd
 * decoder ({@link WASMMODULE_ZSTD}), and Ammo.js physics ({@link WASMMODULE_AMMO}).
 *
 * A module is configured with {@link WasmModule.setConfig}, and loads when the engine first needs
 * it, such as for the first Basis texture, or when {@link WasmModule.getInstance} requests it,
 * which also loads it ahead of that. Modules can be configured and loaded even before an
 * {@link AppBase} is created.
 *
 * Most modules are loaded with a script element and instantiated on the main thread. The Basis
 * transcoder and the Draco decoder run on web workers instead: their script is downloaded and
 * their wasm compiled once, and each worker instantiates them. The meshoptimizer decoder is a
 * JavaScript module, which is imported.
 *
 * Editor projects configure the WebAssembly modules included in the project's assets.
 *
 * @example
 * // Load the Ammo.js physics engine
 * WasmModule.setConfig(WASMMODULE_AMMO, {
 *     glueUrl: 'ammo.wasm.js',
 *     wasmUrl: 'ammo.wasm.wasm',
 *     fallbackUrl: 'ammo.js'
 * });
 * await new Promise((resolve) => {
 *     WasmModule.getInstance(WASMMODULE_AMMO, () => resolve());
 * });
 * @example
 * // Configure the Basis transcoder, which loads for the first Basis texture
 * WasmModule.setConfig(WASMMODULE_BASIS, {
 *     glueUrl: 'basis.wasm.js',
 *     wasmUrl: 'basis.wasm.wasm',
 *     fallbackUrl: 'basis.js',
 *     numWorkers: 2
 * });
 *
 * // Optionally, load it now, before the first texture needs it
 * WasmModule.getInstance(WASMMODULE_BASIS, () => console.log('Basis transcoder loaded'));
 * @example
 * // Configure the meshoptimizer decoder
 * WasmModule.setConfig(WASMMODULE_MESHOPT, { url: 'meshopt_decoder.mjs' });
 * @category Framework
 */
class WasmModule {
    /**
     * Set a module's configuration. The module loads when it is first needed or requested, so
     * setting the configuration downloads nothing. A module that has loaded keeps its instance
     * when its configuration is set again.
     *
     * @param {string} moduleName - Name of the module, such as {@link WASMMODULE_BASIS}.
     * @param {object} [config] - The configuration object.
     * @param {string} [config.glueUrl] - URL of glue script.
     * @param {string} [config.wasmUrl] - URL of the wasm script.
     * @param {string} [config.fallbackUrl] - URL of the fallback script to use when wasm modules
     * aren't supported.
     * @param {ModuleErrorCallback} [config.errorHandler] - Function to be called if the module fails
     * to download.
     * @param {number} [config.numWorkers] - For the Basis transcoder, the Draco decoder and the
     * meshoptimizer decoder, the number of web workers to use. Defaults to 1 for Basis and Draco,
     * and to 0 for meshopt, which then decodes on the main thread. While more workers can transcode
     * or decode faster, they take longer to start and use more memory, so test the application on
     * all target platforms when changing this value.
     * @param {number} [config.maxRetries] - For the Basis transcoder and the Draco decoder, the
     * number of times a failed download of the glue or fallback script is retried. Defaults to 5.
     * @param {boolean} [config.eagerWorkers] - For the Basis transcoder, whether jobs are given to
     * workers as soon as they are queued, independent of their workload (the default), which can
     * unbalance the workload but leaves no delay between jobs. Otherwise a worker is given a new
     * job when it has finished the previous one, which balances the workload, but can leave the
     * worker idle for a short time between jobs.
     * @param {string[]} [config.rgbPriority] - For the Basis transcoder, the compressed texture
     * formats, in priority order, for textures without alpha. The supported formats are 'astc',
     * 'atc', 'dxt', 'etc1', 'etc2' and 'pvr'.
     * @param {string[]} [config.rgbaPriority] - For the Basis transcoder, the compressed texture
     * formats, in priority order, for textures with alpha. The supported formats are 'astc', 'atc',
     * 'dxt', 'etc1', 'etc2' and 'pvr'.
     * @param {string} [config.url] - For the meshoptimizer decoder, the URL of the decoder module
     * (`meshopt_decoder.mjs`), which is imported. A relative URL resolves against the page.
     * Decoding files using `KHR_meshopt_compression` needs meshoptimizer 1.0 or later.
     * @param {object} [config.decoder] - For the meshoptimizer decoder, the decoder object itself,
     * such as the `MeshoptDecoder` exported by the meshoptimizer package, used in place of `url`.
     */
    static setConfig(moduleName, config) {
        const module = Impl.getModule(moduleName);
        // #if _DEBUG
        Impl.checkConfig(moduleName, config);
        // #endif

        module.config = config;
        if (module.callbacks.length > 0) {
            // start module initialize immediately since there are pending getInstance requests
            Impl.initialize(moduleName, module);
        }
    }

    /**
     * Get a wasm module's configuration.
     *
     * @param {string} moduleName - Name of the module.
     * @returns {object | undefined} The previously set configuration.
     */
    static getConfig(moduleName) {
        return Impl.modules?.[moduleName]?.config;
    }

    /**
     * Get a module's instance, loading the module if necessary, and calling the callback once it
     * has loaded. Requesting a module loads it before the engine first needs it. A request made
     * before the module is configured waits for its configuration.
     *
     * The instance of the meshoptimizer decoder is the decoder object. The Basis transcoder and
     * the Draco decoder run on web workers, so the callback only reports that they have loaded,
     * and their instance is internal to the engine.
     *
     * @param {string} moduleName - Name of the module, such as {@link WASMMODULE_AMMO}.
     * @param {ModuleInstanceCallback} callback - The function called when the instance is
     * available.
     * @param {ModuleErrorCallback} [errorCallback] - The function called if the module fails to
     * load. A request without one keeps waiting, and a later request loads the module again.
     */
    static getInstance(moduleName, callback, errorCallback) {
        const module = Impl.getModule(moduleName);

        if (module.instance) {
            callback(module.instance);
        } else {
            module.callbacks.push({ callback, errorCallback });
            if (module.config) {
                // config has been provided, kick off module initialize
                Impl.initialize(moduleName, module);
            }
        }
    }
}

/**
 * Forgets a module's configuration and instance, so that it is configured and loaded again. Used
 * by tests.
 *
 * @param {string} moduleName - Name of the module.
 * @ignore
 */
const resetWasmModule = (moduleName) => {
    delete Impl.modules[moduleName];
};

export {
    WasmModule,
    resetWasmModule
};
