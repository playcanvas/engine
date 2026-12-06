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

    // load a wasm module, calling the callback once, with an error or the instance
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
            finish('No supported wasm modules found.', null);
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

        module.initializing = true;
        Impl.loadWasm(moduleName, config, (err, instance) => {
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
     * @param {string} moduleName - Name of the module.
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

export {
    WasmModule
};
