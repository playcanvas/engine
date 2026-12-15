// This module must stay free of module-scope side effects: everything here is a plain alias or a
// deprecated helper function, so bundlers can drop it entirely when unused (package.json declares
// "sideEffects": false). Prototype-patch shims live at the bottom of the module that defines the
// class they patch, so they only ship when that class does.
//
// Tag each deprecated export with `@deprecated` and `@ignore`: the API reference hides it either
// way, but editors and the published typings only mark it as deprecated when it is tagged.

import {
    ACTIVE_TAG, CF_KINEMATIC_OBJECT, CF_NO_CONTACT_RESPONSE, CF_STATIC_OBJECT, DISABLE_DEACTIVATION,
    DISABLE_SIMULATION, ISLAND_SLEEPING, WANTS_DEACTIVATION
} from '../framework/physics/ammo/constants.js';
import { GltfHandler } from '../framework/handlers/gltf.js';
import { GltfResource } from '../framework/parsers/gltf-resource.js';

// INPUT

/**
 * @deprecated Use Keyboard.EVENT_KEYDOWN instead.
 * @ignore
 */
export const EVENT_KEYDOWN = 'keydown';

/**
 * @deprecated Use Keyboard.EVENT_KEYUP instead.
 * @ignore
 */
export const EVENT_KEYUP = 'keyup';

/**
 * @deprecated Use Mouse.EVENT_MOUSEDOWN instead.
 * @ignore
 */
export const EVENT_MOUSEDOWN = 'mousedown';

/**
 * @deprecated Use Mouse.EVENT_MOUSEMOVE instead.
 * @ignore
 */
export const EVENT_MOUSEMOVE = 'mousemove';

/**
 * @deprecated Use Mouse.EVENT_MOUSEUP instead.
 * @ignore
 */
export const EVENT_MOUSEUP = 'mouseup';

/**
 * @deprecated Use Mouse.EVENT_MOUSEWHEEL instead.
 * @ignore
 */
export const EVENT_MOUSEWHEEL = 'mousewheel';

/**
 * @deprecated Use TouchDevice.EVENT_TOUCHSTART instead.
 * @ignore
 */
export const EVENT_TOUCHSTART = 'touchstart';

/**
 * @deprecated Use TouchDevice.EVENT_TOUCHEND instead.
 * @ignore
 */
export const EVENT_TOUCHEND = 'touchend';

/**
 * @deprecated Use TouchDevice.EVENT_TOUCHMOVE instead.
 * @ignore
 */
export const EVENT_TOUCHMOVE = 'touchmove';

/**
 * @deprecated Use TouchDevice.EVENT_TOUCHCANCEL instead.
 * @ignore
 */
export const EVENT_TOUCHCANCEL = 'touchcancel';

/**
 * @deprecated Use GamePads.EVENT_GAMEPADCONNECTED instead.
 * @ignore
 */
export const EVENT_GAMEPADCONNECTED = 'gamepadconnected';

/**
 * @deprecated Use GamePads.EVENT_GAMEPADDISCONNECTED instead.
 * @ignore
 */
export const EVENT_GAMEPADDISCONNECTED = 'gamepaddisconnected';

/**
 * @deprecated Use XrInput.EVENT_SELECT instead.
 * @ignore
 */
export const EVENT_SELECT = 'select';

/**
 * @deprecated Use XrInput.EVENT_SELECTSTART instead.
 * @ignore
 */
export const EVENT_SELECTSTART = 'selectstart';

/**
 * @deprecated Use XrInput.EVENT_SELECTEND instead.
 * @ignore
 */
export const EVENT_SELECTEND = 'selectend';

// FRAMEWORK

// Bullet collision flags and activation states, only meaningful when passed to the native Ammo.js
// body (RigidBodyComponent#body). The physics components never take them.
export const BODYFLAG_STATIC_OBJECT = CF_STATIC_OBJECT;
export const BODYFLAG_KINEMATIC_OBJECT = CF_KINEMATIC_OBJECT;
export const BODYFLAG_NORESPONSE_OBJECT = CF_NO_CONTACT_RESPONSE;
export const BODYSTATE_ACTIVE_TAG = ACTIVE_TAG;
export const BODYSTATE_ISLAND_SLEEPING = ISLAND_SLEEPING;
export const BODYSTATE_WANTS_DEACTIVATION = WANTS_DEACTIVATION;
export const BODYSTATE_DISABLE_DEACTIVATION = DISABLE_DEACTIVATION;
export const BODYSTATE_DISABLE_SIMULATION = DISABLE_SIMULATION;

// The glTF classes, previously named after the container asset type. Each alias is the class
// itself, so instanceof checks keep working, and its type, so type annotations do. The build
// copies the deprecation of each const onto its typedef (utils/plugins/rollup-types-fixup.mjs).

/**
 * @deprecated Use GltfHandler instead.
 * @ignore
 */
export const ContainerHandler = GltfHandler;

/** @typedef {GltfHandler} ContainerHandler */

/**
 * @deprecated Use GltfResource instead.
 * @ignore
 */
export const ContainerResource = GltfResource;

/** @typedef {GltfResource} ContainerResource */
