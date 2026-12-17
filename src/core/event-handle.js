import { Debug } from '../core/debug.js';

/**
 * @import { EventHandler } from './event-handler.js'
 * @import { HandleEventCallback } from './event-handler.js'
 */

/**
 * Event Handle that is created by {@link EventHandler} and can be used for easier event removal
 * and management.
 *
 * @example
 * const evt = obj.on('test', (a, b) => {
 *     console.log(a + b);
 * });
 * obj.fire('test');
 *
 * evt.off(); // easy way to remove this event
 * obj.fire('test'); // this will not trigger an event
 * @example
 * // store an array of event handles
 * let events = [];
 *
 * events.push(objA.on('testA', () => {}));
 * events.push(objB.on('testB', () => {}));
 *
 * // when needed, remove all events
 * events.forEach((evt) => {
 *     evt.off();
 * });
 * events = [];
 * @category Framework
 */
class EventHandle {
    /**
     * @type {EventHandler}
     * @private
     */
    handler;

    /**
     * @type {string}
     * @ignore
     */
    name;

    /**
     * @type {HandleEventCallback}
     * @ignore
     */
    callback;

    /**
     * @type {object}
     * @ignore
     */
    scope;

    /**
     * @type {boolean}
     * @ignore
     */
    _once;

    /**
     * True if this once listener has already been called, including during a nested fire.
     *
     * @private
     */
    _onceFired = false;

    /**
     * True if event has been removed.
     *
     * @private
     */
    _removed = false;

    /**
     * @param {EventHandler} handler - source object of the event.
     * @param {string} name - Name of the event.
     * @param {HandleEventCallback} callback - Function that is called when event is fired.
     * @param {object} scope - Object that is used as `this` when event is fired.
     * @param {boolean} [once] - If this is a single event and will be removed after event is fired.
     */
    constructor(handler, name, callback, scope, once = false) {
        this.handler = handler;
        this.name = name;
        this.callback = callback;
        this.scope = scope;
        this._once = once;
    }

    /**
     * Remove this event from its handler.
     */
    off() {
        if (this._removed) return;
        this.handler.offByHandle(this);
    }

    /**
     * @param {string} name - Name of the event to bind the callback to.
     * @param {HandleEventCallback} callback - Function that is called when the event is fired.
     * @param {object} [scope] - Object to use as `this` when the event is fired. Defaults to this
     * event handle.
     * @returns {EventHandle} The handle of the new event.
     * @deprecated Call {@link EventHandler#on} on the event handler instead.
     * @ignore
     */
    on(name, callback, scope = this) {
        Debug.deprecated('Using chaining with EventHandler.on is deprecated, subscribe to an event from EventHandler directly instead.');
        return this.handler._addCallback(name, callback, scope, false);
    }

    /**
     * @param {string} name - Name of the event to bind the callback to.
     * @param {HandleEventCallback} callback - Function that is called when the event is fired.
     * @param {object} [scope] - Object to use as `this` when the event is fired. Defaults to this
     * event handle.
     * @returns {EventHandle} The handle of the new event.
     * @deprecated Call {@link EventHandler#once} on the event handler instead.
     * @ignore
     */
    once(name, callback, scope = this) {
        Debug.deprecated('Using chaining with EventHandler.once is deprecated, subscribe to an event from EventHandler directly instead.');
        return this.handler._addCallback(name, callback, scope, true);
    }

    /**
     * Mark if event has been removed.
     *
     * @type {boolean}
     * @ignore
     */
    set removed(value) {
        if (!value) return;
        this._removed = true;
    }

    /**
     * True if event has been removed.
     *
     * @type {boolean}
     * @ignore
     */
    get removed() {
        return this._removed;
    }

    // don't stringify EventHandle to JSON by JSON.stringify
    toJSON(key) {
        return undefined;
    }
}

export { EventHandle };
