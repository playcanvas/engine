import {
    BLEND_NORMAL,
    CULLFACE_NONE,
    Color,
    Entity,
    Mat4,
    Mesh,
    MeshInstance,
    PlaneGeometry,
    PRIMITIVE_TRIANGLES,
    Script,
    SEMANTIC_POSITION,
    SEMANTIC_TEXCOORD0,
    ShaderMaterial,
    Vec2,
    Vec3,
    now
} from 'playcanvas';

/** @import { XrInputSource } from 'playcanvas' */

// Gravitational acceleration (m/s^2) used for the ballistic teleport arc
const ARC_GRAVITY = 9.81;

const tmpVec2A = new Vec2();
const tmpVec2B = new Vec2();
const tmpVec3A = new Vec3();
const tmpSegDir = new Vec3();
const tmpToCam = new Vec3();
const tmpSide = new Vec3();
const tmpAimOrigin = new Vec3();
const tmpAimDir = new Vec3();
const tmpAimPoint = new Vec3();
const tmpPalm = new Vec3();
const tmpToHead = new Vec3();
const tmpHead = new Vec3();
const tmpHeadLocal = new Vec3();
const tmpFeet = new Vec3();
const tmpFeetTo = new Vec3();
const tmpFeetToWorld = new Vec3();
const tmpRayStart = new Vec3();
const tmpRayEnd = new Vec3();
const tmpHit = new Vec3();
const tmpSegmentStart = new Vec3();
const tmpMat4 = new Mat4();

// How close in meters smooth movement takes the head to a wall, and the feet to a railing or a step
// too high to climb, so that the near plane of the camera doesn't cut into them. A teleport lands no
// closer to them, nor to a drop
const WALL_CLEARANCE = 0.2;

// How far in meters below the feet smooth movement looks for ground to step down onto. Ground any
// further down counts as none
const MAX_DROP = 100;

// Time constant in seconds over which the rig eases to the height of the ground it follows, rather
// than jump a step at a time
const STEP_EASE = 0.1;

// How far in meters the head moves on foot before the feet are looked at again
const FOOT_PROBE_DISTANCE = 0.002;

// How far in meters the head leans out at most from where the feet stand. Further out over a drop,
// the user has stepped off the edge on foot rather than leaned out over it
const LEAN_DISTANCE = 0.5;

// How far in meters the head goes from the feet before the user is taken to have walked on foot
// through whatever held them back, such as a railing or a wall, rather than leaned out over it
const WALK_THROUGH_DISTANCE = 1;

// How far in meters a teleport looks back along the arc across the ground for somewhere to stand:
// first just back from where castRay stopped it, to be in front of a wall it came down against, and
// then a step at a time, at most so many times, when there's no room there, such as on top of a
// railing
const LANDING_NUDGE = 0.02;
const LANDING_STEP = 0.1;
const LANDING_STEPS = 5;

// How far in meters above the arc a teleport looks down from for the ground, as a raycast can miss a
// surface it starts very close to, such as the ground just back from where the arc came down
const LANDING_LOOK_FROM = 0.3;

// How far in meters before its start castRay tests each segment of the teleport arc from, over the
// end of the segment before, as a raycast can miss a surface it starts very close to, such as a wall
// just past where a segment starts, and the arc would go on through it
const SEGMENT_OVERLAP = 0.1;

// Eight ways around somewhere a teleport could land, as the cosine and sine of each one's angle
// from the way the arc goes, to look for walls and drops along
const AROUND = [
    1, 0, Math.SQRT1_2, Math.SQRT1_2, 0, 1, -Math.SQRT1_2, Math.SQRT1_2,
    -1, 0, -Math.SQRT1_2, -Math.SQRT1_2, 0, -1, Math.SQRT1_2, -Math.SQRT1_2
];

// Milliseconds after the session regains focus during which a select that starts belongs to the
// system UI being closed rather than the app. On Meta Quest these were seen up to 0.6 s after
// focus returned, with the palm in any direction
const FOCUS_SELECT_MS = 1000;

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

const arcVertexGLSL = /* glsl */ `
    attribute vec3 vertex_position;
    attribute vec2 aUv0;

    uniform mat4 matrix_model;
    uniform mat4 matrix_viewProjection;

    varying vec2 uv0;

    void main(void) {
        gl_Position = matrix_viewProjection * matrix_model * vec4(vertex_position, 1.0);
        uv0 = aUv0;
    }
`;

const arcFragmentGLSL = /* glsl */ `
    uniform vec4 uColor;

    varying vec2 uv0;

    void main(void) {
        float edge = 1.0 - abs(uv0.y * 2.0 - 1.0);
        edge *= edge;
        float ends = smoothstep(0.0, 0.1, uv0.x) * (1.0 - smoothstep(0.9, 1.0, uv0.x));
        gl_FragColor = vec4(uColor.rgb, uColor.a * edge * ends);
    }
`;

const arcVertexWGSL = /* wgsl */ `
    attribute vertex_position: vec3f;
    attribute aUv0: vec2f;

    uniform matrix_model: mat4x4f;
    uniform matrix_viewProjection: mat4x4f;

    varying uv0: vec2f;

    @vertex
    fn vertexMain(input: VertexInput) -> VertexOutput {
        var output: VertexOutput;
        output.position = uniform.matrix_viewProjection * uniform.matrix_model * vec4f(input.vertex_position, 1.0);
        output.uv0 = input.aUv0;
        return output;
    }
`;

const arcFragmentWGSL = /* wgsl */ `
    uniform uColor: vec4f;

    varying uv0: vec2f;

    @fragment
    fn fragmentMain(input: FragmentInput) -> FragmentOutput {
        var output: FragmentOutput;
        let edgeBase = 1.0 - abs(input.uv0.y * 2.0 - 1.0);
        let edge = edgeBase * edgeBase;
        let ends = smoothstep(0.0, 0.1, input.uv0.x) * (1.0 - smoothstep(0.9, 1.0, input.uv0.x));
        output.color = vec4f(uniform.uColor.rgb, uniform.uColor.a * edge * ends);
        return output;
    }
`;

const ringFragmentGLSL = /* glsl */ `
    uniform vec4 uColor;

    varying vec2 uv0;

    void main(void) {
        float d = length(uv0 * 2.0 - 1.0);
        float ring = smoothstep(0.55, 0.75, d) * (1.0 - smoothstep(0.85, 1.0, d));
        float fill = (1.0 - smoothstep(0.0, 0.85, d)) * 0.15;
        gl_FragColor = vec4(uColor.rgb, uColor.a * (ring + fill));
    }
`;

const ringFragmentWGSL = /* wgsl */ `
    uniform uColor: vec4f;

    varying uv0: vec2f;

    @fragment
    fn fragmentMain(input: FragmentInput) -> FragmentOutput {
        var output: FragmentOutput;
        let d = length(input.uv0 * 2.0 - 1.0);
        let ring = smoothstep(0.55, 0.75, d) * (1.0 - smoothstep(0.85, 1.0, d));
        let fill = (1.0 - smoothstep(0.0, 0.85, d)) * 0.15;
        output.color = vec4f(uniform.uColor.rgb, uniform.uColor.a * (ring + fill));
        return output;
    }
`;

/**
 * Handles VR navigation with support for teleportation, smooth locomotion, snap or smooth
 * turning, and snap vertical movement. All methods can be enabled simultaneously, allowing
 * users to choose their preferred navigation method on the fly.
 *
 * Teleportation: Point and teleport using trigger/pinch gestures. The aim is visualized as a
 * ballistic arc rendered as a glowing ribbon, landing on a flat navigation plane at
 * {@link XrNavigation#groundHeight}. Apps with physics or custom picking can override ground
 * detection by assigning {@link XrNavigation#castRay}, and teleports then land only where the user
 * could stand, such as in front of a wall they aim at. Selects that belong to the system do not
 * teleport: a hand pinch made with the palm facing the head, which is how the system menu is
 * opened on Meta Quest, and a select that starts within a second of the session regaining focus
 * from the system UI. Nor does a select that clicks a menu: one that `XrMenu` reports with its
 * `'xr:menu:select'` app event, as it starts on one of its buttons.
 * Smooth Locomotion: Use the left thumbstick to move, faster the further it is pushed. With
 *   {@link XrNavigation#castRay}, movement follows the ground (see {@link XrNavigation#followGround})
 * Turning: Right thumbstick X-axis — snap turn (default) or continuous smooth turn, selected
 *   via {@link XrNavigation#turnMode}
 * Snap Vertical: Push the right thumbstick up or down, more than sideways, to snap up/down (right
 *   grip for larger jumps)
 *
 * This script should be attached to a parent entity of the camera entity used for the XR
 * session. The entity hierarchy should be: XrNavigationEntity > CameraEntity for proper
 * locomotion handling. Use it in conjunction with the `XrControllers` script.
 * @category XR
 */
class XrNavigation extends Script {
    static scriptName = 'xrNavigation';

    /**
     * Enable teleportation navigation using trigger/pinch gestures.
     * @attribute
     */
    enableTeleport = true;

    /**
     * Enable smooth locomotion using thumbsticks.
     * @attribute
     */
    enableMove = true;

    /**
     * Speed of smooth locomotion movement in meters per second, with the left thumbstick pushed
     * all the way. A smaller push moves more slowly.
     * @attribute
     * @range [0.1, 10]
     * @enabledif {enableMove}
     */
    movementSpeed = 1.5;

    /**
     * Whether the rig follows the ground that {@link XrNavigation#castRay} finds under the feet,
     * easing to its height rather than jump. The feet are taken to be under the head, except while
     * the head leans out over something they couldn't walk onto from where they stand, such as a
     * railing, a table or a drop, when they stay behind, only moving with it along the way. Smooth
     * locomotion climbs steps as high as {@link XrNavigation#maxStepHeight}, goes up and down
     * slopes, and walks off edges onto whatever lies below. It stops a little short of a higher
     * step, a railing or a wall, and keeps its height where castRay finds no ground. Walking about
     * on foot, the rig follows the ground up and down a step at a time, and down a drop once the
     * head is further out over it than a lean, half a meter. A meter past anything else, the feet
     * catch up with the head at the same height. Without castRay, the rig keeps its height.
     * @attribute
     */
    followGround = true;

    /**
     * Height in meters of the highest step that the rig climbs when it follows the ground. A
     * higher one stops smooth locomotion.
     * @attribute
     * @range [0, 1]
     * @precision 0.05
     * @enabledif {followGround}
     */
    maxStepHeight = 0.3;

    /**
     * Selects the right-thumbstick turn behavior. One of:
     * - `'snap'`: discrete rotation of {@link XrNavigation#rotateSpeed} degrees per gesture
     *   (default; existing behavior).
     * - `'smooth'`: continuous rotation at {@link XrNavigation#smoothTurnSpeed} degrees/second
     *   while the thumbstick is past {@link XrNavigation#smoothTurnThreshold}.
     * - `'none'`: thumbstick X is ignored.
     * @attribute
     * @enabledif {enableMove}
     */
    turnMode = 'snap';

    /**
     * Angle in degrees for each snap turn. Used when {@link XrNavigation#turnMode} is `'snap'`.
     * @attribute
     * @range [15, 180]
     * @enabledif {enableMove}
     */
    rotateSpeed = 45;

    /**
     * Thumbstick deadzone threshold for movement. Past it, the speed rises from 0 to
     * {@link XrNavigation#movementSpeed} as the thumbstick is pushed further.
     * @attribute
     * @range [0, 0.5]
     * @precision 0.01
     * @enabledif {enableMove}
     */
    movementThreshold = 0.1;

    /**
     * Thumbstick threshold to trigger snap turning.
     * @attribute
     * @range [0.1, 1]
     * @precision 0.01
     * @enabledif {enableMove}
     */
    rotateThreshold = 0.5;

    /**
     * Thumbstick threshold to reset snap turn state.
     * @attribute
     * @range [0.05, 0.5]
     * @precision 0.01
     * @enabledif {enableMove}
     */
    rotateResetThreshold = 0.25;

    /**
     * Rotation speed in degrees per second when {@link XrNavigation#turnMode} is `'smooth'`.
     * @attribute
     * @range [30, 360]
     * @enabledif {enableMove}
     */
    smoothTurnSpeed = 90;

    /**
     * Deadzone for the right-thumbstick X-axis when {@link XrNavigation#turnMode} is `'smooth'`.
     * Below this magnitude the stick is treated as centered.
     * @attribute
     * @range [0, 0.5]
     * @precision 0.01
     * @enabledif {enableMove}
     */
    smoothTurnThreshold = 0.15;

    /**
     * Maximum distance for teleportation in meters.
     * @attribute
     * @range [1, 50]
     * @enabledif {enableTeleport}
     */
    maxTeleportDistance = 10;

    /**
     * Height in meters of the flat navigation plane used for teleport ground detection.
     * @attribute
     * @enabledif {enableTeleport}
     */
    groundHeight = 0;

    /**
     * Initial speed of the ballistic teleport arc in meters per second. Higher values increase
     * the teleport reach.
     * @attribute
     * @range [2, 20]
     * @precision 0.1
     * @enabledif {enableTeleport}
     */
    teleportArcSpeed = 8;

    /**
     * Width in meters of the teleport arc ribbon.
     * @attribute
     * @range [0.01, 0.3]
     * @precision 0.01
     * @enabledif {enableTeleport}
     */
    arcWidth = 0.05;

    /**
     * Number of segments used to tessellate the teleport arc. Read once when the script
     * initializes; runtime changes have no effect.
     * @attribute
     * @range [8, 64]
     * @enabledif {enableTeleport}
     */
    arcSegments = 32;

    /**
     * Radius of the teleport target indicator ring.
     * @attribute
     * @range [0.1, 2]
     * @precision 0.1
     * @enabledif {enableTeleport}
     */
    teleportIndicatorRadius = 0.2;

    /**
     * Color for valid teleportation areas. Defaults to a soft cyan-white in the same family as
     * the `XrMenu` hover color, so pointer feedback reads as one visual system.
     * @attribute
     * @enabledif {enableTeleport}
     */
    validTeleportColor = new Color(0.5, 0.8, 0.95);

    /**
     * Color for invalid teleportation areas.
     * @attribute
     * @enabledif {enableTeleport}
     */
    invalidTeleportColor = new Color(0.9, 0.4, 0.35);

    /**
     * Enable snap vertical movement using right thumbstick Y (controllers only).
     * @attribute
     */
    enableSnapVertical = true;

    /**
     * Height in meters for each vertical snap.
     * @attribute
     * @range [0.1, 2]
     * @precision 0.1
     * @enabledif {enableSnapVertical}
     */
    snapVerticalHeight = 0.5;

    /**
     * Height in meters for each vertical snap when holding right grip (boost).
     * @attribute
     * @range [0.5, 10]
     * @precision 0.5
     * @enabledif {enableSnapVertical}
     */
    snapVerticalBoostHeight = 2.0;

    /**
     * Thumbstick Y threshold to trigger vertical snap.
     * @attribute
     * @range [0.1, 1]
     * @precision 0.01
     * @enabledif {enableSnapVertical}
     */
    snapVerticalThreshold = 0.5;

    /**
     * Thumbstick Y threshold to reset vertical snap state.
     * @attribute
     * @range [0.05, 0.5]
     * @precision 0.01
     * @enabledif {enableSnapVertical}
     */
    snapVerticalResetThreshold = 0.25;

    /**
     * Optional custom ground detection, for teleportation and smooth locomotion. When set, it
     * fully replaces the flat plane at {@link XrNavigation#groundHeight}. The teleport arc is
     * tested segment by segment against this callback, each from 0.1 meters before its start, as
     * a raycast can miss a surface it starts very close to, and stops at the first hit. A teleport
     * lands only where the user could stand: on the ground at or below the hit, with nothing
     * higher than {@link XrNavigation#maxStepHeight}, such as a wall, and no drop deeper than
     * that within 0.2 meters, and nothing over them lower than the head. Nearer a wall, it lands
     * 0.2 meters from it, and nearer the edge of a drop, 0.2 meters further from it. With no room
     * to stand there, it lands on the nearest ground back along the arc where there is, up to half
     * a meter back, such as in front of a railing, and otherwise not at all.
     * With {@link XrNavigation#followGround}, it also casts straight down, and ahead in the
     * direction smooth locomotion moves, to keep to the ground and out of walls.
     * The callback receives the world-space start and end of a segment and returns the hit point,
     * or null if the segment hits nothing. It should report what users stand on and walk into, and
     * not what they carry. Not a script attribute (functions are not serializable) — assign it
     * from code, e.g. wrap `rigidbody.raycastFirst` or a custom picker.
     *
     * @type {((start: Vec3, end: Vec3) => Vec3 | null) | null}
     */
    castRay = null;

    /** @type {Set<XrInputSource>} */
    _inputSources = new Set();

    /** @type {Map<XrInputSource, boolean>} */
    _activePointers = new Map();

    /** @type {Map<XrInputSource, { handleSelectStart: Function, handleSelectEnd: Function }>} */
    _inputHandlers = new Map();

    // Hysteresis state for snap turning
    _rotateSnap = { last: 0 };

    // Hysteresis state for snap vertical movement
    _verticalSnap = { last: 0 };

    // Camera reference for movement calculations
    /** @type {import('playcanvas').Entity | null} */
    _cameraEntity = null;

    // Arc visualization state (created in initialize/lazily per input source)

    /** @type {ShaderMaterial | null} */
    _arcMaterial = null;

    /** @type {ShaderMaterial | null} */
    _ringMaterial = null;

    /** @type {Mesh | null} */
    _ringMesh = null;

    /** @type {Map<XrInputSource, { entity: Entity, meshInstance: MeshInstance, mesh: Mesh, positions: Float32Array, colorParam: Float32Array, ringEntity: Entity }>} */
    _arcVisuals = new Map();

    /** @type {Map<XrInputSource, { point: Vec3, valid: boolean }>} */
    _arcHits = new Map();

    /** @type {Vec3[]} */
    _arcPoints = [];

    // Y of the ground surface the rig currently stands on (groundHeight or last castRay hit)
    _currentGroundY = 0;

    // How far the rig has still to rise, or fall when negative, to the height of the ground it
    // follows
    _climb = 0;

    // Where the feet are, in the space of the rig, so that they move and turn with it. They follow
    // the head on foot, unless something they couldn't walk onto lies between them
    _feet = new Vec3();

    // Whether the feet have been placed under the head since the rig was put somewhere new
    _feetKnown = false;

    // Where the head was, in the space of the rig, when the feet were last looked at
    _lastHead = new Vec3();

    // Time the session was last seen without focus, such as behind the system menu
    _unfocusedTime = -Infinity;

    /**
     * Height in meters of the floor the rig currently stands on: {@link XrNavigation#groundHeight}
     * at first and again once a session ends, then each teleport's landing point and the ground
     * the rig follows. Both keep the rig's height above it, so a snap vertical offset carries over
     * to the new floor. Set it when the application places the rig on another floor itself, such
     * as on a collision mesh when a session starts.
     *
     * @type {number}
     */
    set currentGroundHeight(value) {
        this._currentGroundY = value;
        this._climb = 0;
        this._feetKnown = false;
    }

    get currentGroundHeight() {
        return this._currentGroundY;
    }

    initialize() {
        if (!this.app.xr) {
            console.error('XrNavigation script requires XR to be enabled on the application');
            return;
        }

        if (!this.enableTeleport && !this.enableMove && !this.enableSnapVertical) {
            console.warn('XrNavigation: All navigation methods are disabled. Navigation will not work.');
        }

        // Pre-allocate arc sample points (arcSegments is read once at initialization)
        for (let i = 0; i <= this.arcSegments; i++) {
            this._arcPoints.push(new Vec3());
        }

        this._currentGroundY = this.groundHeight;

        this._arcMaterial = new ShaderMaterial({
            uniqueName: 'xr-navigation-arc',
            vertexGLSL: arcVertexGLSL,
            fragmentGLSL: arcFragmentGLSL,
            vertexWGSL: arcVertexWGSL,
            fragmentWGSL: arcFragmentWGSL,
            attributes: {
                vertex_position: SEMANTIC_POSITION,
                aUv0: SEMANTIC_TEXCOORD0
            }
        });
        this._arcMaterial.blendType = BLEND_NORMAL;
        this._arcMaterial.cull = CULLFACE_NONE;
        this._arcMaterial.depthWrite = false;
        this._arcMaterial.update();

        this._ringMaterial = new ShaderMaterial({
            uniqueName: 'xr-navigation-ring',
            vertexGLSL: arcVertexGLSL,
            fragmentGLSL: ringFragmentGLSL,
            vertexWGSL: arcVertexWGSL,
            fragmentWGSL: ringFragmentWGSL,
            attributes: {
                vertex_position: SEMANTIC_POSITION,
                aUv0: SEMANTIC_TEXCOORD0
            }
        });
        this._ringMaterial.blendType = BLEND_NORMAL;
        this._ringMaterial.cull = CULLFACE_NONE;
        this._ringMaterial.depthWrite = false;
        this._ringMaterial.update();

        // Unit quad in XZ, shared by all ring mesh instances. Hold an extra reference so
        // destroying a ring MeshInstance (input sources are transient on some platforms -
        // e.g. one per pinch on Apple Vision Pro) cannot drop the refcount to zero and
        // destroy the shared mesh
        this._ringMesh = Mesh.fromGeometry(this.app.graphicsDevice, new PlaneGeometry());
        this._ringMesh.incRefCount();

        const onXrEnd = () => {
            this._destroyAllArcVisuals();

            // the next session starts as the first did, as XrSession puts the rig back at the end
            // of each
            this._currentGroundY = this.groundHeight;
            this._climb = 0;
            this._feetKnown = false;
        };
        this.app.xr.on('end', onXrEnd);

        // Find camera entity - should be a descendant of this entity
        this._cameraEntity = this.entity.findComponent('camera')?.entity ?? null;
        if (!this._cameraEntity) {
            console.error('XrNavigation: No camera entity found. Movement calculations may not work correctly.');
        }

        const onInputAdd = (inputSource) => {
            const handleSelectStart = () => {
                // a select that belongs to the system neither aims nor teleports
                if (this._isSystemSelect(inputSource)) return;

                this._activePointers.set(inputSource, true);
                // Invalidate any hit cached from a previous aim session, so a select that
                // starts and ends before the next update cannot teleport to a stale target.
                // tryTeleport recomputes when no cached hit exists; otherwise it commits the
                // last visualized hit, which is immune to the ray flicking on pinch release
                this._arcHits.delete(inputSource);
            };

            const handleSelectEnd = () => {
                // only a select whose start was accepted teleports
                if (!this._activePointers.get(inputSource)) return;

                this._activePointers.set(inputSource, false);
                // Only teleport when teleportation is enabled. Otherwise a select/pinch gesture
                // (e.g. used to click a UI element) would still snap the rig to the floor point
                // under the ray.
                if (this.enableTeleport) {
                    this.tryTeleport(inputSource);
                }
            };

            // Attach the handlers
            inputSource.on('selectstart', handleSelectStart);
            inputSource.on('selectend', handleSelectEnd);

            // Store the handlers in the map
            this._inputHandlers.set(inputSource, { handleSelectStart, handleSelectEnd });
            this._inputSources.add(inputSource);
        };
        this.app.xr.input.on('add', onInputAdd);

        const onInputRemove = (inputSource) => {
            const handlers = this._inputHandlers.get(inputSource);
            if (handlers) {
                inputSource.off('selectstart', handlers.handleSelectStart);
                inputSource.off('selectend', handlers.handleSelectEnd);
                this._inputHandlers.delete(inputSource);
            }
            this._activePointers.delete(inputSource);
            this._inputSources.delete(inputSource);
            this._destroyArcVisual(inputSource);
        };
        this.app.xr.input.on('remove', onInputRemove);

        // a select that clicks a menu neither aims nor teleports. The menu reports it as it starts,
        // after the select handler above has run.
        const onMenuSelect = (inputSource) => {
            if (this._activePointers.get(inputSource)) {
                this._activePointers.set(inputSource, false);
            }
        };
        this.app.on('xr:menu:select', onMenuSelect);

        this.once('destroy', () => {
            this.app.off('xr:menu:select', onMenuSelect);
            this.app.xr.off('end', onXrEnd);
            this.app.xr.input.off('add', onInputAdd);
            this.app.xr.input.off('remove', onInputRemove);

            // Detach per-source select handlers
            for (const [inputSource, handlers] of this._inputHandlers) {
                inputSource.off('selectstart', handlers.handleSelectStart);
                inputSource.off('selectend', handlers.handleSelectEnd);
            }
            this._inputHandlers.clear();
            this._activePointers.clear();
            this._inputSources.clear();

            this._destroyAllArcVisuals();
            if (this._arcMaterial) {
                this._arcMaterial.destroy();
                this._arcMaterial = null;
            }
            if (this._ringMaterial) {
                this._ringMaterial.destroy();
                this._ringMaterial = null;
            }
            if (this._ringMesh) {
                this._ringMesh.destroy();
                this._ringMesh = null;
            }
        });
    }

    /**
     * Computes the world-space aim ray for an input source, writing it into tmpAimOrigin and
     * tmpAimDir. The arc launches from the handheld grip position when the input source has
     * one, because the target ray origin sits at the head for gaze/pinch-style input (e.g.
     * Apple Vision Pro transient pointers). The direction is then re-aimed from the grip
     * toward the point the target ray indicates - using the raw target ray direction from the
     * hand would offset the trajectory by the hand-to-head parallax, making the landing depend
     * on where the hand happened to be when the pinch registered. For tracked-pointer
     * controllers the grip and ray origin coincide, so this reduces to the target ray itself.
     *
     * @param {XrInputSource} inputSource - The aiming input source.
     * @private
     */
    _getAimRay(inputSource) {
        // Copy immediately: getOrigin()/getDirection()/getPosition() return references to the
        // input source's internal vectors, which the engine reuses as scratch space on
        // subsequent calls
        tmpAimDir.copy(inputSource.getDirection());
        tmpAimOrigin.copy(inputSource.getOrigin());

        const grip = inputSource.grip ? inputSource.getPosition() : null;
        if (!grip) return;

        // Aim point: where the target ray meets the navigation plane, or a far point along
        // the ray when it never descends to it. When castRay replaces plane detection, the
        // plane is meaningless for aiming, so always use the far point
        let t = this.maxTeleportDistance;
        if (!this.castRay && tmpAimDir.y < -0.001) {
            const tPlane = (tmpAimOrigin.y - this.groundHeight) / -tmpAimDir.y;
            if (tPlane > 0 && tPlane < this.maxTeleportDistance * 2) {
                t = tPlane;
            }
        }
        tmpAimPoint.copy(tmpAimDir).mulScalar(t).add(tmpAimOrigin);

        tmpAimOrigin.copy(grip);
        tmpAimDir.sub2(tmpAimPoint, tmpAimOrigin).normalize();
    }

    /**
     * Computes the ballistic teleport arc for the given aim ray, filling {@link _arcPoints}
     * with world-space samples and writing the landing result into rec. The landing point is
     * the arc's intersection with the plane at {@link XrNavigation#groundHeight}, or, when
     * {@link XrNavigation#castRay} is assigned, where the user could stand at or below its first
     * segment hit, or back along the arc from it.
     *
     * @param {Vec3} origin - World-space start of the aim ray.
     * @param {Vec3} direction - Normalized aim direction.
     * @param {{ point: Vec3, valid: boolean }} rec - Receives the landing point and validity.
     * @private
     */
    _computeArcHit(origin, direction, rec) {
        const segments = this._arcPoints.length - 1;
        const g = ARC_GRAVITY;
        const vx = direction.x * this.teleportArcSpeed;
        const vy = direction.y * this.teleportArcSpeed;
        const vz = direction.z * this.teleportArcSpeed;

        rec.valid = false;

        let tFlight;
        let planeHit = false;
        if (this.castRay) {
            // castRay replaces plane detection, so the sampling window must not stop at the
            // plane (hits below groundHeight would be unreachable). Fly until the arc reaches
            // the deepest point that could still pass the distance check - that check measures
            // from the rig position, which sits below the aim origin (the grip), so descend
            // maxTeleportDistance below the rig, not below the origin
            const fallDepth = this.maxTeleportDistance +
                Math.max(0, origin.y - this.entity.getPosition().y);
            tFlight = (vy + Math.sqrt(vy * vy + 2 * g * fallDepth)) / g;
        } else {
            // Closed-form flight time to the navigation plane: larger root of
            // origin.y + vy*t - 0.5*g*t^2 = groundHeight
            const disc = vy * vy + 2 * g * (origin.y - this.groundHeight);
            tFlight = disc >= 0 ? (vy + Math.sqrt(disc)) / g : 0;
            planeHit = tFlight > 0.001;
            if (!planeHit) {
                // Origin below the plane aiming down - draw a plausible full arc instead
                tFlight = (2 * this.teleportArcSpeed) / g;
            }
        }

        this._sampleArc(origin, vx, vy, vz, tFlight);

        if (this.castRay) {
            // Custom ground detection: the first segment hit stops the arc, which is sampled again
            // to end there, so the ribbon keeps all its segments and fades out at the hit. It lands
            // where the user could stand, at or below the hit, or back along the arc
            for (let i = 0; i < segments; i++) {
                const start = this._arcPoints[i];
                const end = this._arcPoints[i + 1];
                const length = start.distance(end);

                // test from a little before the start, on the segment's line, over the end of the
                // segment before, which is clear
                const back = i > 0 ? Math.min(SEGMENT_OVERLAP, length) : 0;
                tmpSegmentStart.lerp(start, end, length > 1e-6 ? -back / length : 0);
                const hit = this.castRay(tmpSegmentStart, end);
                if (hit) {
                    // the hit's flight time, from where it lies along the segment, before its
                    // start for a hit over the end of the segment before
                    const along = length > 1e-6 ?
                        Math.min((tmpSegmentStart.distance(hit) - back) / length, 1) : 0;
                    const stop = (tFlight * (i + along)) / segments;
                    tmpHit.copy(hit);
                    this._sampleArc(origin, vx, vy, vz, stop);
                    this._arcPoints[segments].copy(tmpHit);
                    rec.valid = this._findLanding(origin, vx, vy, vz, stop, tmpHit, rec.point) &&
                        this.isValidTeleportDistance(rec.point);
                    return;
                }
            }
        } else if (planeHit) {
            rec.point.copy(this._arcPoints[segments]);
            rec.point.y = this.groundHeight;
            rec.valid = this.isValidTeleportDistance(rec.point);
        }
    }

    /**
     * Fills {@link _arcPoints} with the ballistic arc's positions at even steps over its first
     * duration seconds.
     *
     * @param {Vec3} origin - World-space launch position.
     * @param {number} vx - Launch velocity X.
     * @param {number} vy - Launch velocity Y.
     * @param {number} vz - Launch velocity Z.
     * @param {number} duration - Flight time in seconds covered by the samples.
     * @private
     */
    _sampleArc(origin, vx, vy, vz, duration) {
        const segments = this._arcPoints.length - 1;
        for (let i = 0; i <= segments; i++) {
            const t = (duration * i) / segments;
            this._arcPoints[i].set(
                origin.x + vx * t,
                origin.y + vy * t - 0.5 * ARC_GRAVITY * t * t,
                origin.z + vz * t
            );
        }
    }

    /**
     * Finds where a teleport lands for an arc that {@link XrNavigation#castRay} stopped: where it
     * came down on the ground, if the user could stand there or near it, or else on the nearest
     * ground back along the arc where they could, up to LANDING_STEP * LANDING_STEPS meters back,
     * such as in front of a wall or a railing.
     *
     * @param {Vec3} origin - World-space launch position of the arc.
     * @param {number} vx - Launch velocity X.
     * @param {number} vy - Launch velocity Y.
     * @param {number} vz - Launch velocity Z.
     * @param {number} stop - The flight time in seconds to where the arc stopped.
     * @param {Vec3} hit - Where the arc stopped.
     * @param {Vec3} out - Receives the landing point.
     * @returns {boolean} Whether there is somewhere to land.
     * @private
     */
    _findLanding(origin, vx, vy, vz, stop, hit, out) {
        // the way the arc goes across the ground, to look back along and around
        const across = Math.sqrt(vx * vx + vz * vz);
        const dirX = across > 1e-6 ? vx / across : 0;
        const dirZ = across > 1e-6 ? vz / across : -1;

        // coming down, the arc may have stopped on the ground. Going up, it hit a wall or the
        // underside of something, and lands back from it
        const falling = vy - ARC_GRAVITY * stop < 0;

        for (let i = falling ? 0 : 1; i <= LANDING_STEPS; i++) {
            // just back first, then a step at a time, but no further back than where the arc
            // starts. Thrown straight up or down, it has no way back across the ground, and looks
            // down from there
            const t = across > 1e-6 ? stop - (i === 0 ? LANDING_NUDGE : i * LANDING_STEP) / across : -1;
            if (t < 0 && i > 0) break;
            const at = Math.max(t, 0);
            const x = origin.x + vx * at;
            const z = origin.z + vz * at;

            // look down from above the arc, which is clear of everything up to where it stopped, so
            // ground above it is the top of something it passed under. Just back from where it came
            // down, only ground within 2 centimeters of where it stopped is where it came down:
            // anything lower is in front of a wall or the edge of something
            const arcY = origin.y + vy * at - 0.5 * ARC_GRAVITY * at * at;
            const ground = this._groundBelow(x, z, arcY + LANDING_LOOK_FROM);
            if (ground === null || ground > arcY || (i === 0 && Math.abs(ground - hit.y) > 0.02)) continue;
            if (this._standAt(x, z, ground, dirX, dirZ, out)) return true;
        }
        return false;
    }

    /**
     * Whether the user could stand on the ground somewhere: with nothing higher than a step, such
     * as a wall, and no drop deeper than a step within WALL_CLEARANCE all around, and nothing over
     * them lower than the head. Nearer than that to a wall, or to the edge of a drop, it moves out
     * of reach of it, at most twice, as out of a corner, onto ground no more than a step higher or
     * lower, to stand there instead.
     *
     * @param {number} x - The world X.
     * @param {number} z - The world Z.
     * @param {number} ground - The height of the ground there.
     * @param {number} dirX - X of the way across the ground to look around from.
     * @param {number} dirZ - Z of the way across the ground to look around from.
     * @param {Vec3} out - Receives where the user would stand.
     * @returns {boolean} True if they could stand there, or near it.
     * @private
     */
    _standAt(x, z, ground, dirX, dirZ, out) {
        const step = this.maxStepHeight;
        const headHeight = this._cameraEntity ? this._cameraEntity.getPosition().y - this._currentGroundY : 0;

        // look around, and move away from a wall or the edge of a drop nearby, at most twice, as out
        // of a corner
        for (let moves = 0; ; moves++) {
            const knee = ground + step + 0.01;
            let awayX = 0;
            let awayZ = 0;
            let push = WALL_CLEARANCE + 0.01;

            // the nearest thing higher than a step within reach of the feet all around
            let nearest = Infinity;
            for (let i = 0; i < AROUND.length; i += 2) {
                const ux = dirX * AROUND[i] - dirZ * AROUND[i + 1];
                const uz = dirX * AROUND[i + 1] + dirZ * AROUND[i];
                tmpRayStart.set(x, knee, z);
                tmpRayEnd.set(x + ux * WALL_CLEARANCE, knee, z + uz * WALL_CLEARANCE);
                const hit = this.castRay(tmpRayStart, tmpRayEnd);
                if (hit) {
                    if (moves === 2) return false;
                    const near = (hit.x - x) * ux + (hit.z - z) * uz;
                    if (near < nearest) {
                        nearest = near;
                        awayX = -ux;
                        awayZ = -uz;
                    }
                }
            }

            if (nearest !== Infinity) {
                // away from it, out of its reach
                push -= nearest;
            } else {
                // nothing over them lower than the head, looking up from the ground, as a raycast
                // that starts inside something, such as under a sofa, can miss it
                if (headHeight > 0.01) {
                    tmpRayStart.set(x, ground + 0.01, z);
                    tmpRayEnd.set(x, ground + headHeight, z);
                    if (this.castRay(tmpRayStart, tmpRayEnd)) return false;
                }

                // ground all around, no more than a step lower, or else away from the edge of the
                // drop. With drops all around, as on top of a railing, there's nowhere to go
                let edges = 0;
                for (let i = 0; i < AROUND.length; i += 2) {
                    const ux = dirX * AROUND[i] - dirZ * AROUND[i + 1];
                    const uz = dirX * AROUND[i + 1] + dirZ * AROUND[i];
                    tmpRayStart.set(x + ux * WALL_CLEARANCE, knee, z + uz * WALL_CLEARANCE);
                    tmpRayEnd.set(tmpRayStart.x, ground - step - 0.01, tmpRayStart.z);
                    if (!this.castRay(tmpRayStart, tmpRayEnd)) {
                        if (moves === 2) return false;
                        awayX -= ux;
                        awayZ -= uz;
                        edges++;
                    }
                }
                if (edges === 0) {
                    out.set(x, ground, z);
                    return true;
                }
                const length = Math.sqrt(awayX * awayX + awayZ * awayZ);
                if (length < 0.5) return false;
                awayX /= length;
                awayZ /= length;
            }

            // move, with nothing in the way, onto ground no more than a step higher or lower
            const toX = x + awayX * push;
            const toZ = z + awayZ * push;
            tmpRayStart.set(x, knee, z);
            tmpRayEnd.set(toX, knee, toZ);
            if (this.castRay(tmpRayStart, tmpRayEnd)) return false;
            const there = this._groundBelow(toX, toZ, knee);
            if (there === null || Math.abs(there - ground) > step) return false;
            x = toX;
            z = toZ;
            ground = there;
        }
    }

    /**
     * Returns the cached arc-hit record for an input source, creating it on first use.
     *
     * @param {XrInputSource} inputSource - The aiming input source.
     * @returns {{ point: Vec3, valid: boolean }} The hit record.
     * @private
     */
    _getOrCreateHit(inputSource) {
        let rec = this._arcHits.get(inputSource);
        if (!rec) {
            rec = { point: new Vec3(), valid: false };
            this._arcHits.set(inputSource, rec);
        }
        return rec;
    }

    tryTeleport(inputSource) {
        let rec = this._arcHits.get(inputSource);
        if (!rec) {
            rec = this._getOrCreateHit(inputSource);
            this._getAimRay(inputSource);
            this._computeArcHit(tmpAimOrigin, tmpAimDir, rec);
        }
        if (!rec.valid) return;

        const target = tmpVec3A.copy(rec.point);

        // finish easing to the ground being followed, so that the rig keeps its height above it
        if (this._climb !== 0) {
            this.entity.translate(0, this._climb, 0);
            this._climb = 0;
        }

        const rigPos = this.entity.getPosition();

        // Adjust for the camera's world-space XZ offset from the rig origin so the user's
        // head (not the rig origin) ends up at the target - correct under rig yaw, unlike
        // the raw local offset, which would misplace teleports after any snap/smooth turn
        if (this._cameraEntity) {
            const cameraPos = this._cameraEntity.getPosition();
            target.x -= cameraPos.x - rigPos.x;
            target.z -= cameraPos.z - rigPos.z;
        }

        // Preserve the rig's height offset above the ground it currently stands on, so castRay
        // hits on elevated surfaces step the rig up/down while snap vertical offsets carry over
        target.y = rigPos.y + (rec.point.y - this._currentGroundY);
        this._currentGroundY = rec.point.y;
        this.entity.setPosition(target);

        // the feet land under the head
        this._feetKnown = false;
    }

    update(dt) {
        // frames keep running while the system menu covers the session, so this stays current
        if (this.app.xr?.active && this.app.xr.visibilityState !== 'visible') {
            this._unfocusedTime = now();
        }

        // Keep track of the feet as the user moves about on foot
        if (this.followGround && this.castRay && this._cameraEntity && this.app.xr?.active) {
            this._trackFeet();
        }

        // Left thumbstick drives movement; right drives turning and vertical snaps
        for (const inputSource of this._inputSources) {
            if (!this._hasThumbsticks(inputSource)) continue;

            if (inputSource.handedness === 'left') {
                if (this.enableMove && this._cameraEntity) {
                    this._handleMovement(inputSource, dt);
                }
            } else if (inputSource.handedness === 'right') {
                if (this.enableMove && this._cameraEntity) {
                    if (this.turnMode === 'smooth') {
                        this._handleSmoothTurning(inputSource, dt);
                    } else if (this.turnMode === 'snap') {
                        this._handleSnapTurning(inputSource);
                    }
                    // 'none' → thumbstick X is ignored
                }
                if (this.enableSnapVertical) {
                    this._handleSnapVertical(inputSource);
                }
            }
        }

        // Handle teleportation
        if (this.enableTeleport) {
            this._handleTeleportation();
        }

        // Ease to the height of the ground the rig follows
        if (this._climb !== 0) {
            const rise = Math.abs(this._climb) < 0.001 ? this._climb : this._climb * (1 - Math.exp(-dt / STEP_EASE));
            this.entity.translate(0, rise, 0);
            this._climb -= rise;
        }
    }

    /**
     * Keeps track of the feet as the user moves about on foot. They follow the head, and the rig
     * follows the ground under it, up or down a step no higher than
     * {@link XrNavigation#maxStepHeight} at a time, such as along a slope. Where the head leans out
     * over something higher, such as a railing or a table, or over a drop, the feet stay behind,
     * only moving with it along the way, until the head is too far from them for a lean.
     *
     * @private
     */
    _trackFeet() {
        const head = this._cameraEntity.getPosition();
        const local = tmpMat4.copy(this.entity.getWorldTransform()).invert().transformPoint(head, tmpHeadLocal);

        // put somewhere new, the feet are under the head
        if (!this._feetKnown) {
            this._feet.copy(local);
            this._lastHead.copy(local);
            this._feetKnown = true;
            return;
        }

        // nothing changes until the head moves
        const moveX = local.x - this._lastHead.x;
        const moveZ = local.z - this._lastHead.z;
        if (Math.abs(moveX) + Math.abs(moveZ) < FOOT_PROBE_DISTANCE) return;
        this._lastHead.copy(local);

        const feet = this._feetPosition();
        const away = Math.sqrt((head.x - feet.x) ** 2 + (head.z - feet.z) ** 2);
        const step = this.maxStepHeight;

        // the feet walk to the head, up or down a step, or down a drop once the head is further
        // out over it than a lean
        const here = this._groundOnFoot(feet, head.x, head.z, head.y);
        if (here !== null) {
            const rise = here - this._currentGroundY;
            if (rise <= step && (rise >= -step || away > LEAN_DISTANCE)) {
                this._placeFeet(local, here);
                return;
            }
        }

        // further than a lean, the head has walked through whatever holds the feet back, such as
        // a railing or a wall: they catch up, at the same height
        if (away > WALK_THROUGH_DISTANCE) {
            this._feet.copy(local);
            return;
        }

        // held back, the feet move as the head does across the way it leans out, such as along a
        // railing or an edge, but not toward it
        const leanX = local.x - this._feet.x;
        const leanZ = local.z - this._feet.z;
        const lean = leanX * leanX + leanZ * leanZ;
        if (lean < 1e-8) return;
        const along = (moveX * leanX + moveZ * leanZ) / lean;
        const to = tmpFeetTo.set(this._feet.x + moveX - along * leanX, this._feet.y, this._feet.z + moveZ - along * leanZ);
        const toWorld = this.entity.getWorldTransform().transformPoint(to, tmpFeetToWorld);
        const there = this._groundOnFoot(feet, toWorld.x, toWorld.z, head.y);
        if (there !== null && Math.abs(there - this._currentGroundY) <= step) {
            this._placeFeet(to, there);
        }
    }

    /**
     * Finds the ground where the feet could walk to on foot, with nothing higher than a step on
     * the way.
     *
     * @param {Vec3} feet - The world position of the feet.
     * @param {number} x - The world X to walk to.
     * @param {number} z - The world Z to walk to.
     * @param {number} top - The world height of the head, to look down for the ground from.
     * @returns {number|null} The height of the ground there, or null where something is in the
     * way or there is no ground.
     * @private
     */
    _groundOnFoot(feet, x, z, top) {
        const knee = this._currentGroundY + this.maxStepHeight + 0.01;
        tmpRayStart.set(feet.x, knee, feet.z);
        tmpRayEnd.set(x, knee, z);
        if (this.castRay(tmpRayStart, tmpRayEnd)) return null;
        return this._groundBelow(x, z, Math.max(top, knee));
    }

    /**
     * Places the feet on the ground somewhere new, for the rig to ease to its height.
     *
     * @param {Vec3} local - Where the feet are, in the space of the rig.
     * @param {number} ground - The height of the ground there.
     * @private
     */
    _placeFeet(local, ground) {
        this._feet.copy(local);
        this._climb += ground - this._currentGroundY;
        this._currentGroundY = ground;
    }

    /**
     * The world position of the feet, or of the head until they've been placed under it.
     *
     * @returns {Vec3} The position, which is only valid until the next call.
     * @private
     */
    _feetPosition() {
        if (!this._feetKnown) return tmpFeet.copy(this._cameraEntity.getPosition());
        return this.entity.getWorldTransform().transformPoint(this._feet, tmpFeet);
    }

    /**
     * Whether a select belongs to the system rather than the app. Browsers report selects made
     * with the system UI, so such a select would otherwise aim and teleport: the pinch that opens
     * the Meta Quest system menu, made with the palm facing the head, is reported before the
     * session loses focus, and selects made while closing it are reported as, or shortly after,
     * the session regains focus.
     *
     * @param {XrInputSource} inputSource - The input source starting the select.
     * @returns {boolean} True if the select belongs to the system.
     * @private
     */
    _isSystemSelect(inputSource) {
        if (this.app.xr.visibilityState !== 'visible' || now() - this._unfocusedTime < FOCUS_SELECT_MS) {
            return true;
        }

        // the -Y axis of the wrist joint points out of the palm. Only a bare hand opens the system
        // menu this way; a controller held naturally often faces its palm to the head
        const hand = isHand(inputSource) ? inputSource.hand : null;
        const wrist = hand?.tracking ? hand.wrist : null;
        if (wrist && this._cameraEntity) {
            wrist.getRotation().transformVector(tmpPalm.set(0, -1, 0), tmpPalm);
            tmpToHead.sub2(this._cameraEntity.getPosition(), wrist.getPosition()).normalize();
            if (tmpPalm.dot(tmpToHead) > 0) return true;
        }

        return false;
    }

    /**
     * Whether an input source has a gamepad with thumbstick axes (axes[2]/[3]). Hand-tracking
     * sources (e.g. Apple Vision Pro) report a gamepad with no axes, which would read as NaN.
     *
     * @param {XrInputSource} inputSource - The input source to check.
     * @returns {boolean} True when thumbstick axes can be read.
     * @private
     */
    _hasThumbsticks(inputSource) {
        return !!inputSource.gamepad && inputSource.gamepad.axes.length >= 4;
    }

    /**
     * Edge-detects a snap gesture on a thumbstick axis with hysteresis, so one deflection
     * fires exactly once: fires when the axis crosses `threshold` from neutral, and re-arms
     * only once it returns within `resetThreshold`.
     *
     * @param {{ last: number }} state - Persistent hysteresis state for this axis.
     * @param {number} value - Current axis value.
     * @param {number} threshold - Deflection magnitude that fires the snap.
     * @param {number} resetThreshold - Magnitude the axis must return within to re-arm.
     * @returns {number} The snap direction (-1 or 1), or 0 when nothing fired.
     * @private
     */
    _snapTrigger(state, value, threshold, resetThreshold) {
        if (state.last > 0 && value < resetThreshold) {
            state.last = 0;
        } else if (state.last < 0 && value > -resetThreshold) {
            state.last = 0;
        }

        if (state.last === 0 && Math.abs(value) > threshold) {
            state.last = Math.sign(value);
            return state.last;
        }
        return 0;
    }

    /**
     * Yaw-rotates the rig around the camera, so the view pivots in place rather than orbiting
     * the rig origin. The camera's world position is held, which a scaled rig keeps too, where the
     * camera's local position is scaled.
     *
     * @param {number} degrees - The rotation angle in degrees.
     * @private
     */
    _rotateRigAroundCamera(degrees) {
        // the feet stay where they are, rather than swing around the head, over whatever it leans
        // out over
        const feet = this._feetKnown ? this._feetPosition() : null;

        tmpVec3A.copy(this._cameraEntity.getPosition());
        this.entity.rotateLocal(0, degrees, 0);
        this.entity.translate(tmpVec3A.sub(this._cameraEntity.getPosition()));

        if (feet) {
            tmpMat4.copy(this.entity.getWorldTransform()).invert().transformPoint(feet, this._feet);
        }
    }

    /**
     * Smooth locomotion: translates the rig in the camera-relative direction of the left
     * thumbstick, at up to {@link XrNavigation#movementSpeed} as the thumbstick is pushed further,
     * over the ground when it follows it.
     *
     * @param {XrInputSource} inputSource - The left-hand input source.
     * @param {number} dt - Frame delta time in seconds.
     * @private
     */
    _handleMovement(inputSource, dt) {
        // Get thumbstick input (axes[2] = X, axes[3] = Y)
        tmpVec2A.set(inputSource.gamepad.axes[2], inputSource.gamepad.axes[3]);

        // Check if input exceeds deadzone
        const length = tmpVec2A.length();
        if (length <= this.movementThreshold) return;

        // the speed rises from 0 at the deadzone to movementSpeed with the thumbstick pushed all
        // the way
        const range = 1 - this.movementThreshold;
        const amount = range > 0 ? Math.min((length - this.movementThreshold) / range, 1) : 1;

        tmpVec2A.mulScalar(1 / length);

        // Calculate camera-relative movement direction
        const forward = this._cameraEntity.forward;
        tmpVec2B.x = forward.x;
        tmpVec2B.y = forward.z;
        tmpVec2B.normalize();

        // Calculate rotation angle based on camera yaw
        const rad = Math.atan2(tmpVec2B.x, tmpVec2B.y) - Math.PI / 2;

        // Apply rotation to movement vector
        const t = tmpVec2A.x * Math.sin(rad) - tmpVec2A.y * Math.cos(rad);
        tmpVec2A.y = tmpVec2A.y * Math.sin(rad) + tmpVec2A.x * Math.cos(rad);
        tmpVec2A.x = t;

        // Scale by movement speed and delta time
        tmpVec2A.mulScalar(this.movementSpeed * amount * dt);

        // Apply movement to camera parent (this entity)
        if (this.followGround && this.castRay) {
            this._walk(tmpVec2A.x, tmpVec2A.y);
        } else {
            this.entity.translate(tmpVec2A.x, 0, tmpVec2A.y);
        }
    }

    /**
     * Moves the rig by a horizontal step over the ground that {@link XrNavigation#castRay}
     * finds under the feet: the step climbs to ground up to {@link XrNavigation#maxStepHeight}
     * higher, drops to ground any lower, and keeps its height where there is no ground. It stops a
     * little short of a higher step, a railing or a wall.
     *
     * @param {number} dx - The step along world X in meters.
     * @param {number} dz - The step along world Z in meters.
     * @private
     */
    _walk(dx, dz) {
        const distance = Math.sqrt(dx * dx + dz * dz);
        if (distance < 1e-9) return;

        const head = tmpHead.copy(this._cameraEntity.getPosition());
        const feet = this._feetPosition();
        const ground = this._currentGroundY;
        const reach = ground + this.maxStepHeight;

        // just above the highest step
        const knee = reach + 0.01;

        // anything ahead of the feet, along the way and a little beyond it, higher than a step,
        // however thin, such as a railing. That's less than the depth of a stair, so the next step
        // up a stair, beyond the one ahead, doesn't stop it
        const ahead = (distance + WALL_CLEARANCE) / distance;
        tmpRayStart.set(feet.x, knee, feet.z);
        tmpRayEnd.set(feet.x + dx * ahead, knee, feet.z + dz * ahead);
        if (this.castRay(tmpRayStart, tmpRayEnd)) return;

        // anything ahead of the head, such as a wall or a beam
        tmpRayEnd.set(head.x + dx * ahead, head.y, head.z + dz * ahead);
        if (this.castRay(head, tmpRayEnd)) return;

        // ground where the feet step, no higher than a step up: anything higher, up to the head,
        // is in the way. The cast starts at the height of the head, so that a ceiling above it
        // isn't ground, but no lower than the knee, for a head lower down
        const there = this._groundBelow(feet.x + dx, feet.z + dz, Math.max(head.y, knee));
        if (there !== null && there > reach) return;

        this.entity.translate(dx, 0, dz);

        // with no ground found, such as where the floor has no collider, keep the height, as
        // without castRay
        if (there !== null) {
            this._climb += there - ground;
            this._currentGroundY = there;
        }
    }

    /**
     * Finds the ground below a point with {@link XrNavigation#castRay}, looking down from a height
     * to MAX_DROP meters below the feet.
     *
     * @param {number} x - The world X of the point.
     * @param {number} z - The world Z of the point.
     * @param {number} top - The world height to look down from.
     * @returns {number|null} The height of the ground, or null where there is none.
     * @private
     */
    _groundBelow(x, z, top) {
        tmpRayStart.set(x, top, z);
        tmpRayEnd.set(x, this._currentGroundY - MAX_DROP, z);
        const hit = this.castRay(tmpRayStart, tmpRayEnd);
        return hit ? hit.y : null;
    }

    /**
     * Discrete turn of {@link XrNavigation#rotateSpeed} degrees per right-thumbstick gesture,
     * with hysteresis so one deflection fires exactly once.
     *
     * @param {XrInputSource} inputSource - The right-hand input source.
     * @private
     */
    _handleSnapTurning(inputSource) {
        // Get rotation input from right thumbstick X-axis
        const rotate = -inputSource.gamepad.axes[2];

        const dir = this._snapTrigger(this._rotateSnap, rotate, this.rotateThreshold, this.rotateResetThreshold);
        if (dir) {
            this._rotateRigAroundCamera(dir * this.rotateSpeed);
        }
    }

    /**
     * Continuous turn at {@link XrNavigation#smoothTurnSpeed} degrees per second while the
     * right thumbstick X-axis is held past {@link XrNavigation#smoothTurnThreshold}.
     *
     * @param {XrInputSource} inputSource - The right-hand input source.
     * @param {number} dt - Frame delta time in seconds.
     * @private
     */
    _handleSmoothTurning(inputSource, dt) {
        const turn = -inputSource.gamepad.axes[2];
        if (Math.abs(turn) <= this.smoothTurnThreshold) return;

        this._rotateRigAroundCamera(turn * this.smoothTurnSpeed * dt);
    }

    /**
     * Snap vertical movement on right thumbstick Y, with hysteresis so one deflection fires
     * exactly once. Hold right grip for the larger {@link XrNavigation#snapVerticalBoostHeight}.
     *
     * @param {XrInputSource} inputSource - The right-hand input source.
     * @private
     */
    _handleSnapVertical(inputSource) {
        // Get vertical input from right thumbstick Y axis (negative = up on stick). A push more
        // sideways than up or down turns, so it's held to the threshold: it doesn't snap up or
        // down by accident, nor re-arm a snap, wobbling across the diagonal
        const axes = inputSource.gamepad.axes;
        let vertical = -axes[3];
        if (Math.abs(axes[3]) <= Math.abs(axes[2])) {
            vertical = Math.max(-this.snapVerticalThreshold, Math.min(vertical, this.snapVerticalThreshold));
        }

        const dir = this._snapTrigger(this._verticalSnap, vertical, this.snapVerticalThreshold, this.snapVerticalResetThreshold);
        if (dir) {
            // Check if right grip is held for boost (positive = up, negative = down)
            const boost = inputSource.gamepad.buttons[1]?.pressed;
            this.entity.translate(0, dir * (boost ? this.snapVerticalBoostHeight : this.snapVerticalHeight), 0);
        }
    }

    /** @private */
    _handleTeleportation() {
        for (const inputSource of this._inputSources) {
            // Only show the teleport arc while trigger/select is pressed
            if (!this._activePointers.get(inputSource)) {
                const visual = this._arcVisuals.get(inputSource);
                if (visual) {
                    visual.entity.enabled = false;
                    visual.ringEntity.enabled = false;
                }
                continue;
            }

            const rec = this._getOrCreateHit(inputSource);
            this._getAimRay(inputSource);
            this._computeArcHit(tmpAimOrigin, tmpAimDir, rec);

            const visual = this._getArcVisual(inputSource);
            visual.entity.enabled = true;
            this._updateArcVisual(visual, rec.valid);

            visual.ringEntity.enabled = rec.valid;
            if (rec.valid) {
                // Slightly above ground to avoid z-fighting
                visual.ringEntity.setPosition(rec.point.x, rec.point.y + 0.01, rec.point.z);
                const diameter = this.teleportIndicatorRadius * 2;
                visual.ringEntity.setLocalScale(diameter, 1, diameter);
            }
        }
    }

    /**
     * Returns the arc ribbon visual for an input source, creating it on first use.
     *
     * @param {XrInputSource} inputSource - The aiming input source.
     * @returns {{ entity: Entity, meshInstance: MeshInstance, mesh: Mesh, positions: Float32Array, colorParam: Float32Array }} The visual.
     * @private
     */
    _getArcVisual(inputSource) {
        let visual = this._arcVisuals.get(inputSource);
        if (visual) return visual;

        const segments = this._arcPoints.length - 1;
        const vertexCount = (segments + 1) * 2;

        // Positions change per frame; UVs (x along the arc, y across the ribbon) and the
        // quad-strip index list are static
        const positions = new Float32Array(vertexCount * 3);
        const uvs = new Float32Array(vertexCount * 2);
        const indices = new Uint16Array(segments * 6);

        for (let i = 0; i <= segments; i++) {
            const u = i / segments;
            uvs[i * 4 + 0] = u;
            uvs[i * 4 + 1] = 0;
            uvs[i * 4 + 2] = u;
            uvs[i * 4 + 3] = 1;
        }
        for (let i = 0; i < segments; i++) {
            const v = i * 2;
            indices[i * 6 + 0] = v;
            indices[i * 6 + 1] = v + 1;
            indices[i * 6 + 2] = v + 2;
            indices[i * 6 + 3] = v + 1;
            indices[i * 6 + 4] = v + 3;
            indices[i * 6 + 5] = v + 2;
        }

        const mesh = new Mesh(this.app.graphicsDevice);
        mesh.clear(true, false);
        mesh.setPositions(positions);
        mesh.setUvs(0, uvs);
        mesh.setIndices(indices);
        mesh.update(PRIMITIVE_TRIANGLES);

        const meshInstance = new MeshInstance(mesh, this._arcMaterial);
        meshInstance.pick = false;

        const entity = new Entity('XrNavigationArc');
        entity.addComponent('render', { castShadows: false });
        entity.render.meshInstances = [meshInstance];
        this.app.root.addChild(entity);

        const colorParam = new Float32Array(4);

        // Target indicator: a flat quad whose shader draws a soft glowing ring. Shares the
        // arc's color parameter array - it is only visible on valid (green) landings anyway
        const ringMeshInstance = new MeshInstance(this._ringMesh, this._ringMaterial);
        ringMeshInstance.pick = false;
        ringMeshInstance.setParameter('uColor', colorParam);

        const ringEntity = new Entity('XrNavigationRing');
        ringEntity.addComponent('render', { castShadows: false });
        ringEntity.render.meshInstances = [ringMeshInstance];
        ringEntity.enabled = false;
        this.app.root.addChild(ringEntity);

        visual = { entity, meshInstance, mesh, positions, colorParam, ringEntity };
        this._arcVisuals.set(inputSource, visual);
        return visual;
    }

    /**
     * Rebuilds the ribbon vertices from the current {@link _arcPoints} samples and applies the
     * valid/invalid color. Each arc point becomes a vertex pair offset sideways, with the
     * ribbon billboarded toward the camera.
     *
     * @param {{ entity: Entity, meshInstance: MeshInstance, mesh: Mesh, positions: Float32Array, colorParam: Float32Array }} visual - The arc visual.
     * @param {boolean} valid - Whether the current landing point is a valid teleport target.
     * @private
     */
    _updateArcVisual(visual, valid) {
        const points = this._arcPoints;
        const segments = points.length - 1;
        const positions = visual.positions;
        const camPos = this._cameraEntity ? this._cameraEntity.getPosition() : this.entity.getPosition();
        const halfWidth = this.arcWidth * 0.5;

        for (let i = 0; i <= segments; i++) {
            const point = points[i];

            // Segment direction (backward difference at the last point)
            if (i < segments) {
                tmpSegDir.sub2(points[i + 1], point);
            } else {
                tmpSegDir.sub2(point, points[i - 1]);
            }

            tmpToCam.sub2(camPos, point);
            tmpSide.cross(tmpSegDir, tmpToCam);
            const len = tmpSide.length();
            if (len > 1e-6) {
                tmpSide.mulScalar(halfWidth / len);
            } else {
                // Degenerate (collapsed samples past a castRay hit) - direction is irrelevant
                tmpSide.set(halfWidth, 0, 0);
            }

            const base = i * 6;
            positions[base + 0] = point.x - tmpSide.x;
            positions[base + 1] = point.y - tmpSide.y;
            positions[base + 2] = point.z - tmpSide.z;
            positions[base + 3] = point.x + tmpSide.x;
            positions[base + 4] = point.y + tmpSide.y;
            positions[base + 5] = point.z + tmpSide.z;
        }

        visual.mesh.setPositions(positions);
        visual.mesh.update(PRIMITIVE_TRIANGLES);

        // Read the color attributes directly so runtime changes take effect
        const color = valid ? this.validTeleportColor : this.invalidTeleportColor;
        visual.colorParam[0] = color.r;
        visual.colorParam[1] = color.g;
        visual.colorParam[2] = color.b;
        visual.colorParam[3] = color.a;
        visual.meshInstance.setParameter('uColor', visual.colorParam);
    }

    /**
     * Destroys the arc visual associated with an input source, if any.
     *
     * @param {XrInputSource} inputSource - The input source.
     * @private
     */
    _destroyArcVisual(inputSource) {
        const visual = this._arcVisuals.get(inputSource);
        if (!visual) return;

        visual.entity.destroy();
        visual.ringEntity.destroy();
        this._arcVisuals.delete(inputSource);
        this._arcHits.delete(inputSource);
    }

    /** @private */
    _destroyAllArcVisuals() {
        for (const inputSource of this._arcVisuals.keys()) {
            this._destroyArcVisual(inputSource);
        }
    }

    isValidTeleportDistance(hitPoint) {
        const distance = hitPoint.distance(this.entity.getPosition());
        return distance <= this.maxTeleportDistance;
    }
}

export { XrNavigation };
