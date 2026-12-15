import { Color, Entity, Mat4, Quat, Script, Vec2, Vec3, Vec4, XRTARGETRAY_POINTER } from 'playcanvas';

/** @import { Asset, XrInputSource } from 'playcanvas' */

// Pre-allocated vectors for performance
const tmpVec3A = new Vec3();
const tmpVec3B = new Vec3();
const tmpVec3C = new Vec3();
const tmpVec3D = new Vec3();
const tmpQuat = new Quat();
const tmpMat4 = new Mat4();
const tmpColor = new Color();

// How far a fingertip must come back out in front of a button it has pressed, in meters, before it
// can press again
const POKE_RELEASE = 0.01;

// How far beyond a button's edges, in its plane, a fingertip still presses it, in meters: enough to
// cover the gaps between buttons
const POKE_EDGE = 0.005;

// Finger joint IDs for extension detection (pre-allocated to avoid GC pressure)
const FINGER_JOINTS = [
    { tip: 'index-finger-tip', meta: 'index-finger-metacarpal' },
    { tip: 'middle-finger-tip', meta: 'middle-finger-metacarpal' },
    { tip: 'ring-finger-tip', meta: 'ring-finger-metacarpal' },
    { tip: 'pinky-finger-tip', meta: 'pinky-finger-metacarpal' }
];

/**
 * Whether an input source is a bare tracked hand. Some runtimes (SteamVR) also give a controller a
 * hand, posed from its finger sensors; it keeps its buttons and thumbsticks, so it stays a
 * controller. A bare hand has a generic-hand profile, or a gamepad with no axes.
 *
 * @param {XrInputSource} inputSource - The input source.
 * @returns {boolean} True for a bare hand.
 */
const isHand = inputSource => !!inputSource.hand &&
    (!inputSource.gamepad?.axes.length || inputSource.profiles.some(profile => profile.startsWith('generic-hand')));

/**
 * Provides a hybrid WebXR menu system that supports Hand Tracking ("Palm Up" gesture),
 * Controller button toggle, and an always-visible camera-anchored mode for debug HUDs. The
 * menu automatically picks the right input mode and switches between hand-anchored,
 * controller-anchored, and camera-anchored positioning.
 *
 * This script uses PlayCanvas' UI system (Screen and Element components) for rendering the menu,
 * providing proper text rendering. It picks the buttons itself, with pointer rays and fingertips.
 *
 * This script should be attached to an entity in your scene. It creates menu buttons dynamically
 * based on the `menuItems` configuration. When an interactive item is activated, it fires the
 * corresponding app event.
 *
 * Items in `menuItems` come in two kinds:
 *
 * - **Interactive buttons** — declared with both `label` and `eventName`. Clickable; fire
 *   `app.fire(eventName)` when triggered.
 * - **Labels** — declared with only `label` (no `eventName`). Non-interactive. Render in the
 *   same stack but skip click/hover, and their text is dimmed via {@link XrMenu#labelTextOpacity}.
 *   Useful for value readouts that can be updated at runtime with {@link XrMenu#setItemLabel}.
 *
 * Features:
 *
 * - **Hand Tracking** — detects "open palm facing camera" gesture to show the menu anchored
 *   to the palm.
 * - **Controller mode** — toggle menu visibility with a configurable gamepad button, anchored
 *   to the controller.
 * - **Always-visible mode** ({@link XrMenu#alwaysVisible}) — bypasses palm/button toggling,
 *   keeps the menu visible for the full XR session, and follows the camera at a configurable
 *   offset ({@link XrMenu#followDistance}, {@link XrMenu#followOffset}). Useful for debug HUDs.
 * - **XR ray picking** — pointer rays, of controllers and hands other than the one holding the
 *   menu, drive hover via ray-vs-`worldCorners` intersection in every mode, and a select (trigger
 *   press or pinch) on a hovered button clicks it. Self-contained: the buttons take no input from
 *   ElementInput, which the application doesn't need to create.
 * - **Finger pokes** — the index fingertip of a tracked hand presses a button when it reaches the
 *   button's surface from the front, anywhere on it, and presses again once it has come back out.
 *   The button it hovers lightens as it nears the surface, to show the one it is about to press.
 *   While a hand reaches for the buttons, its pointer ray is ignored.
 * - **Runtime label updates** — {@link XrMenu#setItemLabel} changes the displayed text of any
 *   item (interactive or label-only) after the menu has been built. The new text is persisted
 *   into `menuItems` so it survives a future regeneration.
 * - Smooth following with configurable dampening, in the space of the camera's parent (the XR
 *   rig): moving the rig, as teleporting or turning does, moves the menu with it at once.
 * - Labels too long for their buttons shrink to fit them.
 * - Fires `'xr:menu:active'` app event when menu visibility changes (for coordination with
 *   other scripts).
 * - Fires `'xr:menu:select'` app event, with the input source, when a select (trigger press or
 *   pinch) starts on one of its buttons, so that other scripts leave that select to the menu:
 *   `XrNavigation` neither aims nor teleports with it.
 *
 * @example
 * // Configure menu items via script attributes — mix interactive buttons with read-only labels:
 * menuItems: [
 *     { label: 'STATUS: idle' },                            // label-only row
 *     { label: 'Teleport', eventName: 'menu:teleport' },    // interactive
 *     { label: 'Settings', eventName: 'menu:settings' },
 *     { label: 'Exit',     eventName: 'xr:end' }
 * ]
 *
 * @example
 * // Update a label at runtime (e.g. show live values):
 * const xrMenu = menuEntity.script.xrMenu;
 * app.on('update', () => xrMenu.setItemLabel(0, `STATUS: ${currentStatus}`));
 *
 * @example
 * // Always-visible debug HUD anchored to the right of the eye line:
 * menuEntity.script.create(XrMenu, {
 *     properties: {
 *         menuItems: [ ... ],
 *         alwaysVisible: true,
 *         followDistance: 0.6,
 *         followOffset: new Vec2(0.25, -0.15)
 *     }
 * });
 * @category XR
 */
class XrMenu extends Script {
    static scriptName = 'xrMenu';

    /**
     * Array of menu item definitions. Item kinds:
     * - Interactive button: `{ label, eventName }` — fires `app.fire(eventName)` when activated.
     * - Label (read-only): `{ label }` — non-interactive; update via {@link XrMenu#setItemLabel}.
     * - Number row: `{ type: 'number', label, value, decEvent, incEvent }` — a single line with a
     *   `label: value` readout and '-' / '+' buttons firing `decEvent` / `incEvent`. Update the
     *   value via {@link XrMenu#setItemValue}.
     *
     * @type {Array<{label?: string, value?: string, eventName?: string, type?: string, decEvent?: string, incEvent?: string}>}
     * @attribute
     */
    menuItems = [];

    /**
     * Audio asset for button click sound.
     *
     * @type {Asset|null}
     * @attribute
     */
    clickSound = null;

    /**
     * Font asset for button text. Required for text rendering.
     *
     * @type {Asset|null}
     * @attribute
     */
    fontAsset = null;

    /**
     * Where the menu appears, in meters, from what holds it. On a tracked hand, Z is how far it is
     * from the middle of the palm, along the palm's normal, and X and Y are not used. On a
     * controller, it is from the controller's grip, in a frame turned across the floor to face
     * the camera: X is to the right, Y up and Z toward the camera. Either way, the menu faces the
     * camera.
     *
     * @type {Vec3}
     * @attribute
     */
    menuOffset = new Vec3(0, 0.1, 0.06);

    /**
     * Vertical spacing between menu buttons in meters.
     *
     * @type {number}
     * @attribute
     * @range [0.001, 0.05]
     * @precision 0.001
     */
    buttonSpacing = 0.0025;

    /**
     * Width of each button in meters.
     *
     * @type {number}
     * @attribute
     * @range [0.02, 0.3]
     * @precision 0.01
     */
    buttonWidth = 0.075;

    /**
     * Height of each button in meters.
     *
     * @type {number}
     * @attribute
     * @range [0.01, 0.1]
     * @precision 0.001
     */
    buttonHeight = 0.015;

    /**
     * Font size for button text in UI pixels.
     *
     * @type {number}
     * @attribute
     * @range [4, 48]
     */
    fontSize = 8;

    /**
     * Overall scale multiplier for the entire menu.
     *
     * @type {number}
     * @attribute
     * @range [0.5, 2]
     * @precision 0.1
     */
    menuScale = 1.0;

    /**
     * How quickly the menu follows the anchor point. Higher values = snappier movement.
     *
     * @type {number}
     * @attribute
     * @range [1, 30]
     */
    followSpeed = 25;

    /**
     * Dot product threshold for detecting palm-up gesture. Higher values require the palm
     * to face more directly toward the camera.
     *
     * @type {number}
     * @attribute
     * @range [0.3, 0.95]
     * @precision 0.05
     */
    palmUpThreshold = 0.6;

    /**
     * Gamepad button index used to toggle the menu in controller mode.
     * Default is 4 (typically Y button on left controller, B on right).
     *
     * @type {number}
     * @attribute
     * @range [0, 10]
     */
    toggleButtonIndex = 4;

    /**
     * Which hand the menu should be attached to ('left' or 'right').
     *
     * @type {string}
     * @attribute
     */
    preferredHand = 'left';

    /**
     * How far in front of a button a fingertip hovers it, in meters. The fingertip presses the
     * button when it reaches its surface. A hand whose fingertip is within twice this distance of
     * the buttons is reaching for them, and its pointer ray is ignored.
     *
     * @type {number}
     * @attribute
     * @range [0.01, 0.1]
     * @precision 0.01
     */
    touchDistance = 0.05;

    /**
     * Cooldown time after button press before another press is allowed (seconds).
     *
     * @type {number}
     * @attribute
     * @range [0.1, 1.0]
     * @precision 0.1
     */
    pressCooldown = 0.3;

    /**
     * Background color of menu buttons. Default is a dark slate so white text reads cleanly.
     *
     * @type {Color}
     * @attribute
     */
    buttonColor = new Color(0.12, 0.14, 0.18, 0.85);

    /**
     * Color of menu buttons when hovered. Default matches the typical XR pointer-ray cyan so
     * "ray on button" reads as a single visual feedback loop. A button a fingertip hovers turns
     * from this toward {@link XrMenu#pressColor} as the fingertip nears its surface, to show the
     * button the fingertip is about to press.
     *
     * @type {Color}
     * @attribute
     */
    hoverColor = new Color(0.30, 0.65, 0.95, 1);

    /**
     * Color of menu buttons when pressed/activated.
     *
     * @type {Color}
     * @attribute
     */
    pressColor = new Color(0.55, 0.85, 1.0, 1);

    /**
     * Text color for button labels.
     *
     * @type {Color}
     * @attribute
     */
    textColor = new Color(0.95, 0.97, 1.0);

    /**
     * Opacity multiplier applied to text on label-only items (those declared without an
     * `eventName`). Used so interactive buttons read as the primary affordance and label rows
     * sit visually behind them. Range 0..1.
     *
     * @type {number}
     * @attribute
     * @range [0, 1]
     * @precision 0.05
     */
    labelTextOpacity = 0.65;

    /**
     * Optional texture asset for button backgrounds.
     *
     * @type {Asset|null}
     * @attribute
     */
    buttonTexture = null;

    /**
     * Duration of fade in/out animation in seconds.
     *
     * @type {number}
     * @attribute
     * @range [0, 1]
     * @precision 0.05
     */
    fadeDuration = 0.15;

    /**
     * When true, the menu is shown for the full duration of the XR session and follows the
     * camera, rather than being toggled by the palm-up gesture or controller button. Hand-tracking
     * finger-touch and controller-ray interaction still work. Useful for debug HUDs.
     *
     * @type {boolean}
     * @attribute
     */
    alwaysVisible = false;

    /**
     * Distance in meters in front of the camera to place the menu when {@link alwaysVisible} is on.
     *
     * @type {number}
     * @attribute
     * @range [0.2, 2]
     * @precision 0.05
     */
    followDistance = 0.6;

    /**
     * Lateral and vertical offset in meters applied in camera-local space when
     * {@link alwaysVisible} is on. `x` is positive-right, `y` is positive-up.
     *
     * @type {Vec2}
     * @attribute
     */
    followOffset = new Vec2(0, -0.2);

    // Internal state
    /** @type {Entity|null} */
    _menuContainer = null;

    /** @type {Entity|null} */
    _screenEntity = null;

    /** @type {Entity[]} */
    _buttons = [];

    /**
     * Per-line layout descriptors (one per generated menu row). A simple row is
     * `{ kind: 'simple', entity }`; a number row is
     * `{ kind: 'number', labelEntity, minus, plus, labelX, minusX, plusX, baseLabel }`.
     *
     * @type {Array<Object>}
     */
    _rows = [];

    /**
     * Per-`menuItems` text-update targets, so {@link XrMenu#setItemLabel} / {@link XrMenu#setItemValue}
     * stay indexed by the original `menuItems` position even when a row expands into multiple
     * entities (number rows). Each entry is `{ entity, baseLabel }`.
     *
     * @type {Array<{entity: Entity, baseLabel: string|null}>}
     */
    _itemTargets = [];

    /** @type {Set<XrInputSource>} */
    _inputSources = new Set();

    /** @type {boolean} */
    _menuVisible = false;

    /** @type {boolean} */
    _toggleButtonWasPressed = false;

    /** @type {Vec3} */
    _targetPosition = new Vec3();

    /** @type {Quat} */
    _targetRotation = new Quat();

    /** @type {Entity|null} */
    _hoveredButton = null;

    /** @type {number} */
    _lastPressTime = 0;

    /** @type {XrInputSource|null} */
    _activeInputSource = null;

    /** @type {Entity|null} */
    _cameraEntity = null;

    /** @type {number} */
    _uiScale = 0.001; // Convert UI pixels to meters

    /** @type {number} */
    _currentOpacity = 0;

    /** @type {number} */
    _targetOpacity = 0;

    /** @type {boolean} */
    _followInitialized = false;

    /**
     * The position the menu follows its anchor at, in the space of the camera's parent: the XR
     * rig, which the session's reference space moves with. Teleporting or turning moves the rig,
     * and the menu with it at once; only how the anchor moves within the rig is smoothed.
     *
     * @type {Vec3}
     */
    _followPosition = new Vec3();

    /**
     * The rotation the menu follows its anchor at, in the space of the camera's parent.
     *
     * @type {Quat}
     */
    _followRotation = new Quat();

    /**
     * The interactive button a fingertip hovers this frame, if any. It is hovered rather than the
     * one a pointer ray is on.
     *
     * @type {Entity|null}
     */
    _touchedButton = null;

    /**
     * How far the skin of the fingertip hovering {@link XrMenu#_touchedButton} is in front of its
     * surface, in meters.
     *
     * @type {number}
     */
    _touchedDepth = Infinity;

    /**
     * The state of each hand that pokes the buttons: whether its fingertip can press one, as it has
     * been in front of the buttons since its last press, and whether it is near them.
     *
     * @type {Map<XrInputSource, {armed: boolean, near: boolean}>}
     */
    _pokes = new Map();

    /**
     * Per-input-source previous gamepad trigger (button 0) state, used to edge-detect "trigger pull"
     * during XR ray picking. WeakMap so entries clean up when the input source goes away.
     *
     * @type {WeakMap<XrInputSource, boolean>}
     * @private
     */
    _triggerWasPressed = new WeakMap();

    /**
     * The input sources whose trigger or pinch has clicked a button, until their select starts or
     * the trigger goes up. Quest reports a pinch on the gamepad before its select starts, and the ray
     * of a hand turns as it pinches, so the ray can have left the button by the time the select
     * starts.
     *
     * @type {WeakSet<XrInputSource>}
     * @private
     */
    _triggerClicks = new WeakSet();

    initialize() {
        if (!this.app.xr) {
            console.warn('XrMenu: XR is not available on this application');
            return;
        }

        // Find camera entity for palm detection
        this._cameraEntity = this.entity.findComponent('camera')?.entity || null;
        if (!this._cameraEntity) {
            // Try to find any camera in the scene
            this._cameraEntity = this.app.root.findComponent('camera')?.entity || null;
        }

        // Set up click sound (non-positional for UI feedback)
        if (this.clickSound) {
            this.entity.addComponent('sound', {
                positional: false
            });
            this.entity.sound?.addSlot('click', {
                asset: this.clickSound.id,
                volume: 0.5
            });
        }

        // Create menu container and UI
        this._createMenu();

        // Hide the menu until an XR session shows it. This can't go through
        // _setMenuVisible(false) — _menuVisible is already false, so it early-outs and leaves the
        // container enabled at the element opacities _createButton assigned, which renders the
        // menu at the world origin outside XR.
        this._hideImmediate();

        // Listen for XR input sources
        this.app.xr.input.on('add', this._onInputSourceAdd, this);
        this.app.xr.input.on('remove', this._onInputSourceRemove, this);

        // Listen for XR session end to clean up.
        this.app.xr.on('end', this._onXrEnd, this);

        // Drive clicks from the select/pinch event in addition to the gamepad-button polling in
        // _updateRayInteraction. This is required on platforms (e.g. Apple Vision Pro) where a pinch
        // arrives as a 'transient-pointer' select event with no pollable button on the hovering
        // 'tracked-pointer' source.
        this.app.xr.input.on('selectstart', this._onSelectStart, this);

        this.on('destroy', () => {
            this._onDestroy();
        });
    }

    _onDestroy() {
        if (this.app.xr) {
            this.app.xr.input.off('add', this._onInputSourceAdd, this);
            this.app.xr.input.off('remove', this._onInputSourceRemove, this);
            this.app.xr.input.off('selectstart', this._onSelectStart, this);
            this.app.xr.off('end', this._onXrEnd, this);
        }

        // Destroy menu container
        if (this._menuContainer) {
            this._menuContainer.destroy();
            this._menuContainer = null;
        }

        this._buttons = [];
        this._rows = [];
        this._itemTargets = [];
        this._inputSources.clear();
        this._pokes.clear();
    }

    _onXrEnd() {
        // _setMenuVisible fires 'xr:menu:active' for listeners when the menu was open, but only
        // requests the fade-out — which update() can no longer advance now that the session has
        // ended. _hideImmediate finishes the job, otherwise the menu stays frozen in the world at
        // its last headset-relative pose.
        this._setMenuVisible(false);
        this._hideImmediate();
        this._inputSources.clear();
        this._activeInputSource = null;
        this._followInitialized = false;
    }

    /**
     * Hides the menu at once, bypassing the opacity fade. Required whenever no XR session is
     * running: the fade in {@link XrMenu#update} only advances while `xr.active` is true, so a hide
     * requested outside a session (before the first one starts, or as one ends) would never
     * complete and the menu would keep rendering in the world.
     *
     * @private
     */
    _hideImmediate() {
        this._menuVisible = false;
        this._currentOpacity = 0;
        this._targetOpacity = 0;
        this._updateMenuOpacity(0);
        this._setHovered(null);
        this._pokes.clear();
        if (this._menuContainer) this._menuContainer.enabled = false;
    }

    /**
     * Handler for the raw 'selectstart' (pinch/trigger press) input event. Clicks the currently
     * hovered button. This is the click path for platforms where the pinch arrives as a separate
     * 'transient-pointer' select source (e.g. Apple Vision Pro) that the per-frame gamepad-button
     * pick loop can't see; the hovered button is already tracked via the 'tracked-pointer' ray.
     * On platforms (e.g. Quest) where the gamepad-button path has already clicked for the same
     * press, the select is the menu's without a second click, even if the ray has left the button.
     *
     * @param {XrInputSource} inputSource - The input source whose select started.
     * @private
     */
    _onSelectStart(inputSource) {
        // the trigger or pinch that started this select has already clicked a button
        if (this._triggerClicks.delete(inputSource) && this._menuVisible) {
            this.app.fire('xr:menu:select', inputSource);
            return;
        }

        // _hoveredButton is only ever an interactive button (labels are skipped during picking), and
        // it reflects whatever the pointer ray is currently on.
        if (this._hoveredButton) {
            // the select is the menu's, even when the click is debounced
            this.app.fire('xr:menu:select', inputSource);
            this._onButtonClick(this._hoveredButton);
        }
    }

    /**
     * Updates the displayed text of a menu item by index. Works for both interactive buttons
     * and label-only items (those declared without an `eventName`). The caller controls casing —
     * the text is written verbatim.
     *
     * @param {number} index - Index into the `menuItems` array passed at construction.
     * @param {string} text - New display text.
     * @returns {boolean} True if the item was found and updated, false otherwise.
     */
    setItemLabel(index, text) {
        // Persist the new text into menuItems so it survives a future _generateButtons call,
        // and so the *first* _generateButtons (which may run after this method when
        // setItemLabel is called synchronously after script.create) picks up the updated label
        // instead of the placeholder originally passed in menuItems.
        const item = this.menuItems[index];
        if (item) item.label = text;

        // Index by menuItems position via _itemTargets (robust to number rows expanding a single
        // item into multiple entities); fall back to the flat _buttons list before generation.
        const entity = this._itemTargets[index]?.entity ?? this._buttons[index];
        if (!entity) return false;

        // Prefer the direct ref captured in menuData; fall back to children[0] for items that
        // were created before menuData.textElement was added (defensive — shouldn't happen).
        // @ts-ignore - menuData is a custom property attached in _createButton
        const textElement = entity.menuData?.textElement ?? entity.children[0]?.element;
        if (!textElement) return false;
        textElement.text = text;
        // @ts-ignore
        if (entity.menuData) entity.menuData.label = text;
        return true;
    }

    /**
     * Updates the value shown on a `number` row, recomposing the displayed text as `LABEL: value`
     * from the row's static label. The new value is persisted into the `menuItems` entry so it
     * survives regeneration.
     *
     * @param {number} index - Index into the `menuItems` array (the number row).
     * @param {string} value - New value text (e.g. '1.5M').
     * @returns {boolean} True if the item was found and updated, false otherwise.
     */
    setItemValue(index, value) {
        const item = this.menuItems[index];
        if (item) item.value = value;

        const target = this._itemTargets[index];
        if (!target?.entity) return false;

        const text = target.baseLabel != null ? `${target.baseLabel}: ${value}` : `${value}`;
        // @ts-ignore - menuData is a custom property attached in _createButton
        const textElement = target.entity.menuData?.textElement ?? target.entity.children[0]?.element;
        if (!textElement) return false;
        textElement.text = text;
        return true;
    }

    /**
     * Sets the overall menu scale at runtime, re-applying it to the menu screen immediately.
     * Useful for compensating text readability when the XR framebuffer resolution is reduced
     * (scale the menu up so it covers more framebuffer pixels).
     *
     * @param {number} value - New overall scale multiplier for the whole menu.
     */
    setMenuScale(value) {
        this.menuScale = value;
        if (this._screenEntity) {
            const scale = this._uiScale * value;
            this._screenEntity.setLocalScale(scale, scale, scale);
        }
    }

    /**
     * Whether a pointer ray (controller or hand) is currently over an interactive menu button.
     * Updated every frame from the ray-picking pass. Useful for coordinating with world
     * interactors — e.g. a navigation script can skip teleporting when a select/pinch gesture
     * lands on the menu rather than the world.
     *
     * @type {boolean}
     */
    get isPointerOverMenu() {
        return this._hoveredButton !== null;
    }

    /**
     * @param {XrInputSource} inputSource - The input source that was added.
     * @private
     */
    _onInputSourceAdd(inputSource) {
        this._inputSources.add(inputSource);
    }

    /**
     * @param {XrInputSource} inputSource - The input source that was removed.
     * @private
     */
    _onInputSourceRemove(inputSource) {
        this._inputSources.delete(inputSource);
        this._pokes.delete(inputSource);
        if (this._activeInputSource === inputSource) {
            this._activeInputSource = null;
            this._setMenuVisible(false);
        }
    }

    /**
     * Creates the menu with PlayCanvas UI system.
     *
     * @private
     */
    _createMenu() {
        // Create a container entity for positioning
        this._menuContainer = new Entity('XrMenuContainer');
        this.app.root.addChild(this._menuContainer);

        // Create a world-space screen for UI
        this._screenEntity = new Entity('XrMenuScreen');
        this._screenEntity.addComponent('screen', {
            referenceResolution: new Vec2(1000, 1000),
            screenSpace: false,
            scaleBlend: 1
        });

        // Scale the screen to convert pixels to meters
        const scale = this._uiScale * this.menuScale;
        this._screenEntity.setLocalScale(scale, scale, scale);

        this._menuContainer.addChild(this._screenEntity);

        // Generate buttons from menuItems
        this._generateButtons();
    }

    /**
     * Generates menu buttons from the menuItems configuration.
     *
     * @private
     */
    _generateButtons() {
        if (!this._screenEntity) return;

        // Clear existing buttons
        for (const button of this._buttons) {
            button.destroy();
        }
        this._buttons = [];
        this._rows = [];
        this._itemTargets = [];

        // Convert meter sizes to UI pixels
        const widthPx = this.buttonWidth / this._uiScale;
        const heightPx = this.buttonHeight / this._uiScale;
        const spacingPx = this.buttonSpacing / this._uiScale;

        // Create buttons from menuItems
        for (let i = 0; i < this.menuItems.length; i++) {
            const item = this.menuItems[i];
            if (!item || typeof item !== 'object') continue;

            // Number row: a value readout plus '-' / '+' buttons on a single line.
            if (item.type === 'number') {
                const row = this._createNumberRow(item, i, widthPx, heightPx);
                this._screenEntity.addChild(row.labelEntity);
                this._screenEntity.addChild(row.minus);
                this._screenEntity.addChild(row.plus);
                // The label is non-interactive; minus/plus are interactive (picked + clicked like
                // any other button). All three are tracked in _buttons for picking/opacity.
                this._buttons.push(row.labelEntity, row.minus, row.plus);
                this._rows.push(row);
                this._itemTargets.push({ entity: row.labelEntity, baseLabel: row.baseLabel });
                continue;
            }

            const label = item.label || `Button ${i}`;
            const eventName = item.eventName || '';

            const button = this._createButton(label, eventName, i, widthPx, heightPx);
            if (button) {
                this._screenEntity.addChild(button);
                this._buttons.push(button);
                this._rows.push({ kind: 'simple', entity: button });
                this._itemTargets.push({ entity: button, baseLabel: null });
            }
        }

        // Layout rows vertically
        this._layoutButtons(heightPx, spacingPx);
    }

    /**
     * Creates a single menu button using PlayCanvas UI.
     *
     * @param {string} label - Display text for the button.
     * @param {string} eventName - Event to fire when button is activated.
     * @param {number} index - Index of the button in the menu.
     * @param {number} widthPx - Button width in pixels.
     * @param {number} heightPx - Button height in pixels.
     * @returns {Entity} The created button entity.
     * @private
     */
    _createButton(label, eventName, index, widthPx, heightPx) {
        const isLabel = !eventName;
        const button = new Entity(isLabel ? `MenuLabel_${index}` : `MenuButton_${index}`);

        // Resting element color. Textured backgrounds only apply to interactive buttons (labels
        // stay flat so they read as non-buttons), and a textured element must be tinted white to
        // show the texture — so the "base" color to restore after hover/press is per-button, not
        // always buttonColor.
        const useTexture = !isLabel && !!this.buttonTexture?.resource;
        const baseColor = useTexture ? new Color(1, 1, 1, this.buttonColor.a) : this.buttonColor;

        // Add element component for visual appearance (image type for button background). It
        // takes no input from ElementInput: its XR hover events are unreliable, and it clicks when
        // a select ends, after other scripts (such as XrNavigation) have acted on the select. This
        // script picks its buttons itself, with pointer rays and fingertips, and drives their
        // visuals with _setHovered / _setButtonPress.
        /** @type {Object} */
        const elementConfig = {
            type: 'image',
            anchor: new Vec4(0.5, 0.5, 0.5, 0.5),
            pivot: new Vec2(0.5, 0.5),
            width: widthPx,
            height: heightPx,
            color: baseColor,
            opacity: this.buttonColor.a,
            layers: [this.app.scene.layers.getLayerByName('UI')?.id ?? 0]
        };

        if (useTexture) {
            elementConfig.textureAsset = this.buttonTexture.id;
        }

        button.addComponent('element', elementConfig);

        // Store metadata
        // @ts-ignore - Adding custom property
        button.menuData = {
            label: label,
            eventName: eventName,
            index: index,
            isLabel: isLabel,
            baseColor: baseColor,
            /** @type {import('playcanvas').ElementComponent|null} */
            textElement: null // populated after the text child is created below
        };

        // Create text label as child. A label too long for its button shrinks to fit it, rather
        // than running past its edges.
        const textEntity = new Entity('ButtonText');
        textEntity.addComponent('element', {
            type: 'text',
            text: label,
            anchor: new Vec4(0, 0, 1, 1),
            pivot: new Vec2(0.5, 0.5),
            margin: new Vec4(4, 4, 4, 4),
            fontSize: this.fontSize,
            maxFontSize: this.fontSize,
            minFontSize: 1,
            autoFitWidth: true,
            color: this.textColor,
            fontAsset: this.fontAsset?.id ?? this._getDefaultFontAsset()?.id,
            autoWidth: false,
            autoHeight: false,
            wrapLines: false,
            alignment: new Vec2(0.5, 0.5)
        });
        button.addChild(textEntity);

        // Direct reference — avoids relying on children[0] indexing (cheap to mis-assume if a
        // future change adds a sibling element).
        // @ts-ignore - menuData is a custom property attached above
        button.menuData.textElement = textEntity.element;

        return button;
    }

    /**
     * Creates a single-line "number" row: a value readout on the left and small '-' / '+' buttons
     * on the right. The readout is a non-interactive label; the buttons fire `decEvent` / `incEvent`.
     * Returns the three entities plus their precomputed horizontal positions for {@link XrMenu#_layoutButtons}.
     *
     * @param {Object} item - The menu item ({ type:'number', label, value, decEvent, incEvent }).
     * @param {number} index - Index of the item in `menuItems`.
     * @param {number} widthPx - Full row width in pixels.
     * @param {number} heightPx - Row height in pixels.
     * @returns {Object} Row descriptor.
     * @private
     */
    _createNumberRow(item, index, widthPx, heightPx) {
        const gap = heightPx * 0.25;
        const btn = heightPx;                                       // square +/- buttons
        const labelWidth = Math.max(1, widthPx - 2 * btn - 2 * gap);

        // Centers, with the row centered at x = 0 (total width = widthPx).
        const left = -widthPx / 2;
        const labelX = left + labelWidth / 2;
        const minusX = left + labelWidth + gap + btn / 2;
        const plusX = left + labelWidth + gap + btn + gap + btn / 2;

        const baseLabel = item.label ?? '';
        const value = item.value ?? '';

        // Reuse _createButton for all three cells (label = non-interactive, minus/plus = buttons).
        const labelEntity = this._createButton(`${baseLabel}: ${value}`, '', index, labelWidth, heightPx);
        const minus = this._createButton('-', item.decEvent || '', index, btn, heightPx);
        const plus = this._createButton('+', item.incEvent || '', index, btn, heightPx);

        return { kind: 'number', labelEntity, minus, plus, labelX, minusX, plusX, baseLabel };
    }

    /**
     * Gets or creates a default font asset.
     *
     * @returns {Asset|null} The default font asset.
     * @private
     */
    _getDefaultFontAsset() {
        // Try to find an existing font in the asset registry
        const fonts = this.app.assets.filter(asset => asset.type === 'font');
        if (fonts.length > 0) {
            return fonts[0];
        }
        return null;
    }

    /**
     * Whether the press debounce cooldown has elapsed since the last accepted press.
     *
     * @returns {boolean} True when a new press may be accepted.
     * @private
     */
    _cooldownElapsed() {
        return Date.now() / 1000 - this._lastPressTime >= this.pressCooldown;
    }

    /**
     * Handles button click with visual feedback.
     *
     * @param {Entity} button - The clicked button.
     * @private
     */
    _onButtonClick(button) {
        // @ts-ignore
        const menuData = button.menuData;
        if (!menuData) return;

        // Debounce: avoid double-firing if multiple input paths (a select, the trigger seen by
        // ray picking, a fingertip) all detect the same press within pressCooldown.
        if (!this._cooldownElapsed()) return;
        this._lastPressTime = Date.now() / 1000;

        // Play click sound
        if (this.entity.sound) {
            this.entity.sound.play('click');
        }

        // Visual feedback - flash press color and scale
        this._setButtonPress(button, true);

        // Reset visual after short delay
        setTimeout(() => {
            this._setButtonPress(button, false);
        }, 150);

        // Fire the event. It can move the rig, as going back to the start does, after the menu has
        // been placed this frame: place it again, so that it moves with the rig at once.
        if (menuData.eventName) {
            this.app.fire(menuData.eventName);
            this._placeMenu();
        }
    }

    /**
     * Applies the visual (color + scale) matching a button's current press/hover state.
     * Single source of truth for button styling - press and hover transitions both funnel
     * through here.
     *
     * @param {Entity} button - The button to restyle.
     * @private
     */
    _applyButtonVisual(button) {
        if (!button.element) return;

        // @ts-ignore - _isPressed is a custom property attached in _setButtonPress
        if (button._isPressed) {
            button.element.color = this.pressColor;
            button.setLocalScale(0.95, 0.95, 1);
        } else if (this._hoveredButton === button) {
            if (button === this._touchedButton) {
                // a fingertip is on its way to pressing it: lighter the nearer it is
                const near = Math.min(1, Math.max(0, 1 - this._touchedDepth / this.touchDistance));
                button.element.color = tmpColor.lerp(this.hoverColor, this.pressColor, near);
            } else {
                button.element.color = this.hoverColor;
            }
            button.setLocalScale(1.05, 1.05, 1);
        } else {
            // @ts-ignore - menuData is a custom property attached in _createButton
            button.element.color = button.menuData?.baseColor ?? this.buttonColor;
            button.setLocalScale(1, 1, 1);
        }
    }

    /**
     * Sets press state on a button and refreshes its visual.
     *
     * @param {Entity} button - The button.
     * @param {boolean} pressed - Whether the button is pressed.
     * @private
     */
    _setButtonPress(button, pressed) {
        // @ts-ignore - Adding custom property
        button._isPressed = pressed;
        this._applyButtonVisual(button);
    }

    /**
     * Transitions hover to a new button (or null). Single owner of {@link XrMenu#_hoveredButton}:
     * updates the state, then refreshes the visuals of the buttons that changed.
     *
     * @param {Entity|null} button - The newly hovered button, or null to clear hover.
     * @private
     */
    _setHovered(button) {
        const prev = this._hoveredButton;
        if (prev === button) return;

        this._hoveredButton = button;
        if (prev) this._applyButtonVisual(prev);
        if (button) this._applyButtonVisual(button);
    }

    /**
     * Lays out buttons vertically in the menu.
     *
     * @param {number} heightPx - Button height in pixels.
     * @param {number} spacingPx - Spacing between buttons in pixels.
     * @private
     */
    _layoutButtons(heightPx, spacingPx) {
        // One line per row (a number row's value + '-' + '+' share a single line).
        const rows = this._rows;
        const totalHeight = (rows.length - 1) * (heightPx + spacingPx) + heightPx;
        const startY = totalHeight / 2 - heightPx / 2;

        for (let r = 0; r < rows.length; r++) {
            const y = startY - r * (heightPx + spacingPx);
            const row = rows[r];
            if (row.kind === 'number') {
                row.labelEntity.setLocalPosition(row.labelX, y, 0);
                row.minus.setLocalPosition(row.minusX, y, 0);
                row.plus.setLocalPosition(row.plusX, y, 0);
            } else {
                row.entity.setLocalPosition(0, y, 0);
            }
        }
    }

    /**
     * Sets menu visibility and fires the appropriate event.
     *
     * @param {boolean} visible - Whether the menu should be visible.
     * @private
     */
    _setMenuVisible(visible) {
        if (this._menuVisible === visible) return;

        this._menuVisible = visible;
        this._targetOpacity = visible ? 1 : 0;

        // Enable container immediately when showing (opacity will fade in)
        if (visible && this._menuContainer) {
            this._menuContainer.enabled = true;

            // Snap to current anchor position immediately (don't lerp from old position)
            if (this._activeInputSource) {
                const anchor = this._getAnchor(this._activeInputSource);
                if (anchor) {
                    this._snapFollow(anchor.position, anchor.rotation);
                }
            }
        }

        // Fire event for other scripts to coordinate (e.g., disable navigation while menu is open)
        this.app.fire('xr:menu:active', visible);

        // Reset hover state when hiding
        if (!visible) {
            this._setHovered(null);
            this._pokes.clear();
        }
    }

    /**
     * Updates the opacity of all menu elements.
     *
     * @param {number} opacity - Opacity value from 0 to 1.
     * @private
     */
    _updateMenuOpacity(opacity) {
        for (const button of this._buttons) {
            if (button.element) {
                button.element.opacity = opacity * this.buttonColor.a;
            }
            // Also update text opacity. Label-only items get a dim multiplier so the eye is drawn
            // to interactive buttons.
            // @ts-ignore - menuData is a custom property attached in _createButton
            const menuData = button.menuData;
            if (menuData?.textElement) {
                menuData.textElement.opacity = opacity * (menuData.isLabel ? this.labelTextOpacity : 1);
            }
        }
    }

    /**
     * Finds the preferred input source based on handedness setting.
     *
     * @returns {XrInputSource|null} The preferred input source or null.
     * @private
     */
    _findPreferredInput() {
        for (const inputSource of this._inputSources) {
            if (inputSource.handedness === this.preferredHand) {
                return inputSource;
            }
        }

        // Fallback to any available input
        for (const inputSource of this._inputSources) {
            if (inputSource.handedness !== 'none') {
                return inputSource;
            }
        }

        return null;
    }

    /**
     * Checks if the fingers are extended (open hand).
     * Measures the distance from fingertip to metacarpal (knuckle) -
     * when extended this is large (~8-10cm), when curled it's small (~3-5cm).
     *
     * @param {XrInputSource} inputSource - The hand input source.
     * @returns {boolean} True if fingers are extended.
     * @private
     */
    _areFingersExtended(inputSource) {
        const hand = inputSource.hand;
        if (!hand || !hand.tracking) return false;

        let extendedCount = 0;

        for (const finger of FINGER_JOINTS) {
            const tip = hand.getJointById(finger.tip);
            const meta = hand.getJointById(finger.meta);

            if (!tip || !meta) continue;

            // Distance from metacarpal (knuckle) to fingertip
            // Extended finger: ~8-10cm (0.08-0.10m)
            // Curled finger: ~3-5cm (0.03-0.05m)
            const tipToMeta = tip.getPosition().distance(meta.getPosition());

            // Threshold: finger is extended if tip is more than 6cm from knuckle
            if (tipToMeta > 0.06) {
                extendedCount++;
            }
        }

        // Require at least 3 fingers extended for "open hand"
        return extendedCount >= 3;
    }

    /**
     * Checks if the palm is facing the camera with an open hand gesture.
     *
     * @param {XrInputSource} inputSource - The hand input source.
     * @returns {boolean} True if palm is facing camera with open hand.
     * @private
     */
    _isPalmFacingCamera(inputSource) {
        // First check if fingers are extended (open hand)
        if (!this._areFingersExtended(inputSource)) {
            return false;
        }

        // Get palm normal using shared calculation
        const palmNormal = this._getPalmNormal(inputSource);
        if (!palmNormal) return false;

        // Get camera forward direction
        if (!this._cameraEntity) return false;

        const cameraForward = this._cameraEntity.forward;

        // Check if palm normal faces roughly toward camera (negative dot product)
        // We want the palm facing the user, so the normal should point toward the camera
        const dot = palmNormal.dot(cameraForward);

        // Negative dot means palm is facing camera
        return dot < -this.palmUpThreshold;
    }

    /**
     * Calculates the palm normal vector (pointing away from palm surface).
     *
     * @param {XrInputSource} inputSource - The hand input source.
     * @returns {Vec3|null} The palm normal or null.
     * @private
     */
    _getPalmNormal(inputSource) {
        const hand = inputSource.hand;
        if (!hand || !hand.tracking) return null;

        const wrist = hand.wrist;
        const middleMeta = hand.getJointById('middle-finger-metacarpal');
        const indexMeta = hand.getJointById('index-finger-metacarpal');
        const pinkyMeta = hand.getJointById('pinky-finger-metacarpal');

        if (!wrist || !middleMeta || !indexMeta || !pinkyMeta) return null;

        const wristPos = wrist.getPosition();
        const middlePos = middleMeta.getPosition();
        const indexPos = indexMeta.getPosition();
        const pinkyPos = pinkyMeta.getPosition();

        // Vector from wrist to middle finger base
        tmpVec3A.sub2(middlePos, wristPos);

        // Vector from index to pinky (across the palm)
        tmpVec3B.sub2(pinkyPos, indexPos);

        // Cross product gives palm normal
        tmpVec3C.cross(tmpVec3A, tmpVec3B).normalize();

        // Flip normal for left hand so it always points away from palm surface
        if (inputSource.handedness === 'left') {
            tmpVec3C.mulScalar(-1);
        }

        return tmpVec3C;
    }

    /**
     * Gets the palm anchor position and rotation for menu placement.
     *
     * Note: Returns references to reused internal Vec3/Quat objects for performance.
     * Callers must use the values immediately or copy them - do not store the references.
     *
     * @param {XrInputSource} inputSource - The hand input source.
     * @returns {{position: Vec3, rotation: Quat}|null} Anchor transform or null.
     * @private
     */
    _getPalmAnchor(inputSource) {
        const hand = inputSource.hand;
        if (!hand || !hand.tracking) return null;

        // Use middle-finger-phalanx-proximal (first knuckle) for positioning closer to palm center
        const middleProximal = hand.getJointById('middle-finger-phalanx-proximal');
        const middleMeta = hand.getJointById('middle-finger-metacarpal');
        if (!middleProximal || !middleMeta) return null;

        // Get palm normal (pointing away from palm surface, toward camera when palm is up)
        const palmNormal = this._getPalmNormal(inputSource);
        if (!palmNormal) return null;

        // Position at center of palm (halfway between metacarpal and proximal)
        this._targetPosition.lerp(middleMeta.getPosition(), middleProximal.getPosition(), 0.5);

        // Offset the menu along the palm normal (in front of palm)
        tmpVec3A.copy(palmNormal).mulScalar(this.menuOffset.z);
        this._targetPosition.add(tmpVec3A);

        this._faceCamera(this._targetPosition, this._targetRotation);

        return {
            position: this._targetPosition,
            rotation: this._targetRotation
        };
    }

    /**
     * Turns the menu to face the camera from where it is, upright: turned and tilted toward the
     * camera, with no roll.
     *
     * @param {Vec3} position - The menu's world position.
     * @param {Quat} rotation - Receives its world rotation. It is left as it is without a camera,
     * or with the camera at the position.
     * @private
     */
    _faceCamera(position, rotation) {
        if (!this._cameraEntity) return;

        tmpVec3A.sub2(this._cameraEntity.getPosition(), position);
        if (tmpVec3A.lengthSq() <= 0.001) return;
        tmpVec3A.normalize();

        const yaw = Math.atan2(tmpVec3A.x, tmpVec3A.z) * (180 / Math.PI);
        const pitch = -Math.asin(tmpVec3A.y) * (180 / Math.PI);
        rotation.setFromEulerAngles(pitch, yaw, 0);
    }

    /**
     * Gets the controller anchor position and rotation for menu placement.
     *
     * Note: Returns references to reused internal Vec3/Quat objects for performance.
     * Callers must use the values immediately or copy them - do not store the references.
     *
     * @param {XrInputSource} inputSource - The controller input source.
     * @returns {{position: Vec3, rotation: Quat}|null} Anchor transform or null.
     * @private
     */
    _getControllerAnchor(inputSource) {
        if (!inputSource.grip) return null;

        const position = inputSource.getPosition();
        if (!position) return null;

        // The offset is in a frame at the grip, turned across the floor to face the camera. It is
        // not in the grip's own space, whose Z axis runs down the handle: there, the menu would sit
        // at the base of the controller, facing the floor
        let towardX = 0;
        let towardZ = 1;
        if (this._cameraEntity) {
            const camera = this._cameraEntity.getPosition();
            const dx = camera.x - position.x;
            const dz = camera.z - position.z;
            const across = Math.sqrt(dx * dx + dz * dz);
            if (across > 1e-6) {
                towardX = dx / across;
                towardZ = dz / across;
            }
        }
        const offset = this.menuOffset;
        this._targetPosition.set(
            position.x + offset.x * towardZ + offset.z * towardX,
            position.y + offset.y,
            position.z - offset.x * towardX + offset.z * towardZ
        );

        this._faceCamera(this._targetPosition, this._targetRotation);

        return {
            position: this._targetPosition,
            rotation: this._targetRotation
        };
    }

    /**
     * Gets the menu anchor transform for an input source - the palm for tracked hands, the
     * controller grip otherwise.
     *
     * Note: Returns references to reused internal Vec3/Quat objects for performance.
     * Callers must use the values immediately or copy them - do not store the references.
     *
     * @param {XrInputSource} inputSource - The input source.
     * @returns {{position: Vec3, rotation: Quat}|null} Anchor transform or null.
     * @private
     */
    _getAnchor(inputSource) {
        return isHand(inputSource) ?
            this._getPalmAnchor(inputSource) :
            this._getControllerAnchor(inputSource);
    }

    /**
     * Smoothly moves the menu container toward a target transform at
     * {@link XrMenu#followSpeed}. It is smoothed in the space of the camera's parent, the XR rig,
     * so that moving the rig moves the menu with it at once.
     *
     * @param {Vec3} position - Target world position.
     * @param {Quat} rotation - Target world rotation.
     * @param {number} dt - Delta time.
     * @private
     */
    _smoothFollow(position, rotation, dt) {
        const t = Math.min(1, this.followSpeed * dt);
        this._toFollowSpace(position, rotation);
        this._followPosition.lerp(this._followPosition, tmpVec3B, t);
        this._followRotation.slerp(this._followRotation, tmpQuat, t);
        this._placeMenu();
    }

    /**
     * Moves the menu container to a target transform at once.
     *
     * @param {Vec3} position - Target world position.
     * @param {Quat} rotation - Target world rotation.
     * @private
     */
    _snapFollow(position, rotation) {
        this._toFollowSpace(position, rotation);
        this._followPosition.copy(tmpVec3B);
        this._followRotation.copy(tmpQuat);
        this._placeMenu();
    }

    /**
     * Converts a world transform to the space the menu follows its anchor in: that of the
     * camera's parent, or world space for a camera without one. The result goes in tmpVec3B and
     * tmpQuat.
     *
     * @param {Vec3} position - World position.
     * @param {Quat} rotation - World rotation.
     * @private
     */
    _toFollowSpace(position, rotation) {
        const rig = this._cameraEntity?.parent;
        if (rig) {
            tmpMat4.copy(rig.getWorldTransform()).invert().transformPoint(position, tmpVec3B);
            tmpQuat.copy(rig.getRotation()).invert().mul(rotation);
        } else {
            tmpVec3B.copy(position);
            tmpQuat.copy(rotation);
        }
    }

    /**
     * Places the menu container at its follow transform.
     *
     * @private
     */
    _placeMenu() {
        const container = this._menuContainer;
        if (!container) return;
        const rig = this._cameraEntity?.parent;
        if (rig) {
            rig.getWorldTransform().transformPoint(this._followPosition, tmpVec3B);
            tmpQuat.mul2(rig.getRotation(), this._followRotation);
            container.setPosition(tmpVec3B);
            container.setRotation(tmpQuat);
        } else {
            container.setPosition(this._followPosition);
            container.setRotation(this._followRotation);
        }
    }

    /**
     * While the menu is visible (or still fading out), smoothly follows the anchor transform
     * of the given input source.
     *
     * @param {XrInputSource} inputSource - The input source anchoring the menu.
     * @param {number} dt - Delta time.
     * @private
     */
    _followAnchor(inputSource, dt) {
        if ((!this._menuVisible && this._currentOpacity <= 0) || !this._menuContainer) return;

        const anchor = this._getAnchor(inputSource);
        if (anchor) {
            this._smoothFollow(anchor.position, anchor.rotation, dt);
        }
    }

    /**
     * Presses buttons with the index fingertips of tracked hands, other than the one holding the
     * menu. A fingertip over a button, and in front of it within {@link XrMenu#touchDistance},
     * hovers it. It presses the button when it reaches the button's surface from the front,
     * anywhere on it, and can press again once it has come back out by 1 centimeter. A hand whose
     * fingertip is within twice touchDistance of the buttons is reaching for them, and
     * {@link XrMenu#_updateRayInteraction} ignores its pointer ray.
     *
     * @param {XrInputSource|null} menuSource - The input source holding the menu, if any.
     * @private
     */
    _updatePokes(menuSource) {
        this._touchedButton = null;
        this._touchedDepth = Infinity;

        // a menu that is hiding takes no input
        if (!this._menuContainer || !this._menuVisible || this._currentOpacity <= 0) {
            this._pokes.clear();
            return;
        }

        const camera = this._cameraEntity?.getPosition();
        const nearDistance = 2 * this.touchDistance;

        for (const source of this._inputSources) {
            if (source === menuSource || !isHand(source) || !source.hand.tracking) continue;

            let poke = this._pokes.get(source);
            if (!poke) {
                poke = { armed: false, near: false };
                this._pokes.set(source, poke);
            }

            const tip = source.hand.getJointById('index-finger-tip');
            if (!tip) {
                poke.armed = false;
                poke.near = false;
                continue;
            }
            const position = tip.getPosition();
            const radius = tip.radius ?? 0;

            // The button the fingertip is over, if any, and how far the skin of the fingertip is
            // in front of the buttons' surface (negative once it has gone through it)
            let target = null;
            let targetOff = POKE_EDGE;
            let depth = 0;
            let nearest = Infinity;

            for (const button of this._buttons) {
                // @ts-ignore - menuData is a custom property attached in _createButton
                if (button.menuData?.isLabel || !button.element) continue;

                // The button's rectangle, from its world corners (BL, BR, TR, TL). Syncing its
                // transform first brings them to where the menu is now.
                button.getWorldTransform();
                const corners = button.element.worldCorners;
                const bl = corners[0];
                tmpVec3A.sub2(corners[1], bl);
                tmpVec3B.sub2(corners[3], bl);
                const width = tmpVec3A.length();
                const height = tmpVec3B.length();
                if (width === 0 || height === 0) continue;
                tmpVec3A.mulScalar(1 / width);
                tmpVec3B.mulScalar(1 / height);
                tmpVec3C.cross(tmpVec3A, tmpVec3B);

                // Its front faces the camera
                tmpVec3D.sub2(position, bl);
                let d = tmpVec3D.dot(tmpVec3C);
                if (camera && camera.dot(tmpVec3C) < bl.dot(tmpVec3C)) d = -d;
                d -= radius;

                // How far outside the rectangle the fingertip is, in its plane
                const x = tmpVec3D.dot(tmpVec3A);
                const y = tmpVec3D.dot(tmpVec3B);
                const dx = Math.max(0, -x, x - width);
                const dy = Math.max(0, -y, y - height);
                const off = Math.sqrt(dx * dx + dy * dy);

                const front = Math.max(0, d);
                nearest = Math.min(nearest, Math.sqrt(off * off + front * front));

                if (off <= targetOff && Math.abs(d) <= this.touchDistance) {
                    target = button;
                    targetOff = off;
                    depth = d;
                }
            }

            poke.near = nearest < nearDistance;

            if (!target) {
                poke.armed = false;
                continue;
            }

            if (depth > POKE_RELEASE) {
                // In front of the button: the next time it reaches the surface, it presses
                poke.armed = true;
            } else if (depth <= 0 && poke.armed) {
                poke.armed = false;
                this._onButtonClick(target);
            }

            // Hover the button of the fingertip nearest the surface
            if (depth < this._touchedDepth) {
                this._touchedDepth = depth;
                this._touchedButton = target;
            }
        }
    }

    /**
     * Updates hand tracking mode.
     *
     * @param {XrInputSource} inputSource - The hand input source.
     * @param {number} dt - Delta time.
     * @private
     */
    _updateHandMode(inputSource, dt) {
        // Palm-up gesture shows the menu; dropping the gesture hides it
        this._setMenuVisible(this._isPalmFacingCamera(inputSource));
        this._followAnchor(inputSource, dt);
    }

    /**
     * Updates controller mode.
     *
     * @param {XrInputSource} inputSource - The controller input source.
     * @param {number} dt - Delta time.
     * @private
     */
    _updateControllerMode(inputSource, dt) {
        // Edge-detect the menu toggle button
        const gamepad = inputSource.gamepad;
        if (gamepad?.buttons?.[this.toggleButtonIndex]) {
            const pressed = gamepad.buttons[this.toggleButtonIndex].pressed;

            if (pressed && !this._toggleButtonWasPressed) {
                this._setMenuVisible(!this._menuVisible);
            }
            this._toggleButtonWasPressed = pressed;
        } else {
            // Reset toggle state if the gamepad or button is unavailable
            this._toggleButtonWasPressed = false;
        }

        this._followAnchor(inputSource, dt);
    }

    update(dt) {
        if (!this.app.xr?.active) return;

        // Animate opacity fade
        if (this._currentOpacity !== this._targetOpacity) {
            const fadeSpeed = this.fadeDuration > 0 ? 1 / this.fadeDuration : 100;
            if (this._targetOpacity > this._currentOpacity) {
                this._currentOpacity = Math.min(this._targetOpacity, this._currentOpacity + fadeSpeed * dt);
            } else {
                this._currentOpacity = Math.max(this._targetOpacity, this._currentOpacity - fadeSpeed * dt);
            }
            this._updateMenuOpacity(this._currentOpacity);

            // Disable container only when fully faded *out* (hiding). The _targetOpacity guard is
            // essential: on the first XR frame dt is ~0, so a fade-*in* leaves _currentOpacity at 0
            // for a frame; without the guard this would disable the container, and since _menuVisible
            // is already true, _setMenuVisible(true) never re-enables it — the menu stays hidden for
            // the whole session (first-session-only bug).
            if (this._currentOpacity <= 0 && this._targetOpacity <= 0 && this._menuContainer) {
                this._menuContainer.enabled = false;
            }
        }

        // Always-visible mode: pin to the camera and skip the palm-up / toggle-button gating.
        // Fingertips of either hand, and pointer rays, still pick the buttons.
        if (this.alwaysVisible) {
            if (!this._menuVisible) this._setMenuVisible(true);
            this._followCamera(dt);
            this._updatePokes(null);
            this._updateRayInteraction(null);
            return;
        }

        // Find the preferred input source
        const inputSource = this._findPreferredInput();
        if (!inputSource) return;

        // Reset controller toggle state when input source changes
        if (this._activeInputSource !== inputSource) {
            this._toggleButtonWasPressed = false;
        }
        this._activeInputSource = inputSource;

        // Determine input mode and update accordingly
        if (isHand(inputSource)) {
            this._updateHandMode(inputSource, dt);
        } else if (inputSource.grip) {
            this._updateControllerMode(inputSource, dt);
        }

        // Fingertips and pointer rays pick the buttons where the menu now is
        this._updatePokes(inputSource);
        this._updateRayInteraction(inputSource);
    }

    /**
     * Positions the menu container in front of the camera with smoothing. Used by
     * {@link alwaysVisible} mode.
     *
     * @param {number} dt - Delta time.
     * @private
     */
    _followCamera(dt) {
        const cam = this._cameraEntity;
        const container = this._menuContainer;
        if (!cam || !container) return;

        const camPos = cam.getPosition();
        const camRot = cam.getRotation();

        // Target: camPos + forward * distance + right * offset.x + up * offset.y
        tmpVec3A.copy(cam.forward).mulScalar(this.followDistance).add(camPos);
        tmpVec3B.copy(cam.right).mulScalar(this.followOffset.x);
        tmpVec3A.add(tmpVec3B);
        tmpVec3B.copy(cam.up).mulScalar(this.followOffset.y);
        tmpVec3A.add(tmpVec3B);

        // Guard against a not-yet-ready camera pose (e.g. Apple Vision Pro reports a degenerate /
        // NaN pose on its first WebXR frame after a page load). Writing a non-finite transform here
        // is fatal: the lerp/slerp below blend from the container's own value, so one NaN write
        // propagates forever and the menu stays invisible for the whole session. Defer (without
        // setting _followInitialized) until the pose is finite, so we snap the instant it's valid.
        const poseValid =
            Number.isFinite(tmpVec3A.x) && Number.isFinite(tmpVec3A.y) && Number.isFinite(tmpVec3A.z) &&
            Number.isFinite(camRot.x) && Number.isFinite(camRot.y) && Number.isFinite(camRot.z) && Number.isFinite(camRot.w);
        if (!poseValid) {
            return;
        }

        // Snap on the first frame so the menu doesn't fly in from the world origin
        if (!this._followInitialized) {
            this._snapFollow(tmpVec3A, camRot);
            this._followInitialized = true;
            return;
        }

        this._smoothFollow(tmpVec3A, camRot, dt);
    }

    /**
     * Picks interactive buttons by raycasting each tracked-pointer XR input source against the
     * menu's plane and bounds. Drives hover visuals via {@link XrMenu#_setHovered}, and edge-detects
     * the gamepad trigger (button 0) to fire {@link _onButtonClick}. Self-contained — does not
     * depend on ElementInput's XR support. A button a fingertip hovers
     * ({@link XrMenu#_updatePokes}) is hovered rather than the one a ray is on.
     *
     * @param {XrInputSource|null} menuSource - The input source holding the menu, if any.
     * @private
     */
    _updateRayInteraction(menuSource) {
        // a menu that is hiding takes no input
        if (!this._menuContainer || !this._menuVisible || this._currentOpacity <= 0) return;

        let bestButton = null;
        let bestDist = Infinity;
        let pickingSource = null;

        for (const source of this._inputSources) {
            if (source.targetRayMode !== XRTARGETRAY_POINTER) continue;
            // the menu moves with the source holding it, and a hand reaching for the buttons pokes
            // them: neither points at them
            if (source === menuSource || this._pokes.get(source)?.near) continue;
            const origin = source.getOrigin();
            const direction = source.getDirection();
            if (!origin || !direction) continue;

            for (const button of this._buttons) {
                // @ts-ignore - menuData is a custom property attached in _createButton
                if (button.menuData?.isLabel) continue;
                if (!button.element) continue;

                // Use the element's actual world corners (BL, BR, TR, TL). This accounts for
                // the screen's internal Y-flip on world-space screens and any anchor/pivot
                // offset between the entity origin and the visual rectangle. Syncing its
                // transform first brings them to where the menu is now.
                button.getWorldTransform();
                const corners = button.element.worldCorners;
                const bl = corners[0];
                const br = corners[1];
                const tl = corners[3];

                // Width vector (BL -> BR) and height vector (BL -> TL), not normalized.
                tmpVec3A.sub2(br, bl);              // width vec
                tmpVec3B.sub2(tl, bl);              // height vec
                tmpVec3C.cross(tmpVec3A, tmpVec3B); // plane normal (length = w * h)

                const denom = tmpVec3C.dot(direction);
                if (Math.abs(denom) < 1e-6) continue; // ray parallel to plane

                tmpVec3D.sub2(bl, origin);
                const t = tmpVec3D.dot(tmpVec3C) / denom;
                if (t < 0 || t > bestDist) continue;

                // Hit point relative to BL
                tmpVec3D.copy(direction).mulScalar(t).add(origin).sub(bl);

                // Project onto the (un-normalized) width and height vectors.
                // For a point inside the rectangle:
                //   u = hit . widthVec   ∈ [0, widthVec.lengthSq]
                //   v = hit . heightVec  ∈ [0, heightVec.lengthSq]
                const u = tmpVec3D.dot(tmpVec3A);
                const v = tmpVec3D.dot(tmpVec3B);
                const widthSq = tmpVec3A.lengthSq();
                const heightSq = tmpVec3B.lengthSq();

                if (u >= 0 && u <= widthSq && v >= 0 && v <= heightSq) {
                    bestButton = button;
                    bestDist = t;
                    pickingSource = source;
                }
            }
        }

        // Hover transition: the button a fingertip is on, otherwise the nearest a ray is on
        this._setHovered(this._touchedButton ?? bestButton);

        // The button a fingertip hovers lightens as the fingertip nears it
        if (this._touchedButton) this._applyButtonVisual(this._touchedButton);

        // Edge-detect trigger pull per source; fire click only for the source currently pointing.
        for (const source of this._inputSources) {
            if (source.targetRayMode !== XRTARGETRAY_POINTER) continue;
            const triggerNow = !!source.gamepad?.buttons?.[0]?.pressed;
            const triggerPrev = this._triggerWasPressed.get(source) ?? false;
            if (source === pickingSource && bestButton && triggerNow && !triggerPrev) {
                this._onButtonClick(bestButton);

                // the select of this press is the menu's, should it start after the click
                this._triggerClicks.add(source);
            }
            if (!triggerNow) this._triggerClicks.delete(source);
            this._triggerWasPressed.set(source, triggerNow);
        }
    }
}

export { XrMenu };
