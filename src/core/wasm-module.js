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

    // a non-empty description of an error, as an empty one would read as a success. String() also
    // describes a symbol, and a value that cannot be described gets the fallback
    static describeError(err) {
        let description = '';
        try {
            description = String(err?.message ?? err ?? '');
        } catch (e) {
            description = '';
        }
        return description || 'unknown error';
    }

    // call every request, also when some throw, and then rethrow the first exception
    static notify(requests, call) {
        let failed = false;
        let exception;
        requests.forEach((request) => {
            try {
                call(request);
            } catch (e) {
                if (!failed) {
                    failed = true;
                    exception = e;
                }
            }
        });
        if (failed) {
            throw exception;
        }
    }

    // load a wasm module. The callback is called once, with an error or the instance.
    static loadWasm(moduleName, config, callback) {
        let done = false;
        let callbackThrew = false;
        const finish = (err, instance) => {
            if (!done) {
                done = true;
                try {
                    callback(err, instance);
                } catch (e) {
                    // flagged, so that it is not taken for an error of the module's factory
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
                    return;
                }

                const module = window[moduleName];

                // clear the module from the global window since we used to store global instance here
                window[moduleName] = undefined;

                if (typeof module !== 'function') {
                    finish(`Script='${loadUrl}' did not define module=${moduleName}`, null);
                    return;
                }

                // instantiate the module, which can also fail by aborting or rejecting
                let instantiated;
                try {
                    instantiated = module({
                        locateFile: () => config.wasmUrl,
                        onAbort: () => {
                            finish('wasm module aborted.', null);
                        }
                    });
                } catch (err) {
                    // an exception of the callbacks a synchronous abort ran propagates
                    if (callbackThrew) {
                        throw err;
                    }
                    finish(Impl.describeError(err), null);
                    return;
                }

                if (typeof instantiated?.then !== 'function') {
                    finish(`Module=${moduleName} did not return a promise`, null);
                    return;
                }
                instantiated.then((instance) => {
                    finish(null, instance);
                }, (err) => {
                    finish(Impl.describeError(err), null);
                });
            });
        } else {
            finish(Impl.wasmSupported() ?
                `Module=${moduleName} has no glueUrl and wasmUrl, nor a fallbackUrl` :
                `Module=${moduleName} has no fallbackUrl, and WebAssembly is not supported`, null);
        }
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

        // a configuration cleared while requests wait leaves them for the next one
        if (!config) {
            return;
        }
        module.initializing = true;

        // a configuration without a usable url fails here too, so that no request waits forever
        Impl.loadWasm(moduleName, config, (err, instance) => {
            module.initializing = false;
            if (err) {
                // the requests with an error callback fail; those without one keep waiting, and are
                // served by a later attempt, which the next request or configuration starts. They
                // are taken before the error handler runs, so that a request the handler makes
                // belongs to the attempt it starts
                const waiting = module.callbacks;
                module.callbacks = waiting.filter(request => !request.errorCallback);

                // every request fails also when the error handler or an error callback throws, and
                // the first exception propagates afterwards
                let handlerFailed = false;
                let handlerException;
                try {
                    if (config.errorHandler) {
                        config.errorHandler(err);
                    } else {
                        console.error(`failed to initialize module=${moduleName} error=${err}`);
                    }
                } catch (e) {
                    handlerFailed = true;
                    handlerException = e;
                }
                try {
                    Impl.notify(waiting, request => request.errorCallback?.(err));
                } catch (e) {
                    if (!handlerFailed) {
                        throw e;
                    }
                }
                if (handlerFailed) {
                    throw handlerException;
                }
            } else {
                module.instance = instance;
                const waiting = module.callbacks;
                module.callbacks = [];
                Impl.notify(waiting, request => request.callback(instance));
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
 * A pure static utility class which supports immediate and lazy loading of
 * [WebAssembly](https://developer.mozilla.org/en-US/docs/WebAssembly) modules. Note that you can
 * load WebAssembly modules even before instantiating your {@link AppBase} instance.
 *
 * This class is generally only needed if you are developing against the Engine directly. Editor
 * projects automatically load WebAssembly modules included in the project's assets.
 *
 * Do not use this class to load the Basis WebAssembly module. Instead, please refer to
 * {@link basisInitialize}.
 *
 * @example
 * // Load the Ammo.js physics engine
 * WasmModule.setConfig('Ammo', {
 *     glueUrl: `ammo.wasm.js`,
 *     wasmUrl: `ammo.wasm.wasm`,
 *     fallbackUrl: `ammo.js`
 * });
 * await new Promise((resolve) => {
 *     WasmModule.getInstance('Ammo', () => resolve());
 * });
 * @category Framework
 */
class WasmModule {
    /**
     * Set a wasm module's configuration.
     *
     * @param {string} moduleName - Name of the module.
     * @param {object} [config] - The configuration object.
     * @param {string} [config.glueUrl] - URL of glue script.
     * @param {string} [config.wasmUrl] - URL of the wasm script.
     * @param {string} [config.fallbackUrl] - URL of the fallback script to use when wasm modules
     * aren't supported.
     * @param {number} [config.numWorkers] - For modules running on worker threads, the number of
     * threads to use. Default value is based on module implementation.
     * @param {ModuleErrorCallback} [config.errorHandler] - Function to be called if the module fails
     * to download.
     */
    static setConfig(moduleName, config) {
        const module = Impl.getModule(moduleName);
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
     * Get a wasm module instance. The instance will be created if necessary and returned
     * in the second parameter to callback.
     *
     * If the module fails to load, the error callback is called with the error, and the next
     * request tries to load the module again. A request without an error callback keeps waiting
     * for a later attempt to succeed.
     *
     * @param {string} moduleName - Name of the module.
     * @param {ModuleInstanceCallback} callback - The function called when the instance is
     * available.
     * @param {ModuleErrorCallback} [errorCallback] - The function called if the module fails to
     * load, after the error handler of the configuration.
     * @example
     * const decoder = await new Promise((resolve, reject) => {
     *     WasmModule.getInstance('ZstdDecoderModule', resolve, err => reject(new Error(err)));
     * });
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

export {
    WasmModule
};
