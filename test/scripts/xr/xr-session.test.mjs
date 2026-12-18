import { readFileSync } from 'node:fs';

import { expect } from 'chai';

import { EventHandler } from '../../../src/core/event-handler.js';
import { Entity } from '../../../src/framework/entity.js';
import { createApp } from '../../app.mjs';
import { jsdomSetup, jsdomTeardown } from '../../jsdom.mjs';

// the script imports the engine as 'playcanvas', so load it against the engine's source
const engineUrl = new URL('../../../src/index.js', import.meta.url);
const source = readFileSync(new URL('../../../scripts/esm/xr/xr-session.mjs', import.meta.url), 'utf8')
.replaceAll('from \'playcanvas\'', `from '${engineUrl}'`);
const { XrSession } = await import(`data:text/javascript,${encodeURIComponent(source)}`);

/**
 * Gets the heading of an entity: the angle in degrees about +Y of the way it faces across the
 * ground, 0 when it faces -Z.
 *
 * @param {Entity} entity - The entity.
 * @returns {number} The heading, from -180 to 180 degrees.
 */
const heading = (entity) => {
    const forward = entity.forward;
    return Math.atan2(-forward.x, -forward.z) * 180 / Math.PI;
};

/**
 * Expects an entity to face a way across the ground.
 *
 * @param {Entity} entity - The entity.
 * @param {number} yaw - The heading in degrees.
 */
const expectHeading = (entity, yaw) => {
    // the difference, from -180 to 180 degrees
    const difference = ((heading(entity) - yaw) % 360 + 540) % 360 - 180;
    expect(difference).to.be.closeTo(0, 1e-3);
};

describe('XrSession', function () {

    let app;
    let xr;
    let rig;
    let camera;
    let script;

    beforeEach(function () {
        jsdomSetup();
        app = createApp();

        // XR, with no session yet
        xr = new EventHandler();
        xr.active = false;
        xr.type = null;
        xr.camera = null;
        xr.end = () => {};
        xr.destroy = () => {};
        app.xr = xr;

        // a rig at the origin, and the camera on the desktop 1.7 meters up and 3 meters back,
        // facing -X and looking down a little
        rig = new Entity('rig');
        camera = new Entity('camera');
        camera.addComponent('camera');
        camera.setLocalPosition(2, 1.7, 3);
        camera.setLocalEulerAngles(-20, 90, 0);
        rig.addChild(camera);
        rig.addComponent('script');
        app.root.addChild(rig);
        script = rig.script.create(XrSession);
    });

    afterEach(function () {
        app.destroy();
        app = null;
        jsdomTeardown();
    });

    /**
     * Starts a session on the camera, as XrManager does once the session has its reference space.
     */
    const startSession = () => {
        xr.active = true;
        xr.type = 'immersive-vr';
        xr.camera = camera;
        xr.fire('start');
    };

    /**
     * Runs a frame of the session, with the head at a pose in the reference space, the space of the
     * rig: as XrManager does, it gives the camera the pose, then fires 'update'.
     *
     * @param {number} x - The X of the head.
     * @param {number} y - The height of the head.
     * @param {number} z - The Z of the head.
     * @param {number} [yaw] - The way the head faces, in degrees about +Y. It also looks down a
     * little, which plays no part in the way it faces.
     */
    const frame = (x, y, z, yaw = 0) => {
        camera.setLocalPosition(x, y, z);
        camera.setLocalEulerAngles(-30, yaw, 0);
        xr.fire('update', {});
    };

    const endSession = () => {
        xr.fire('end');
        xr.active = false;
        xr.type = null;
        xr.camera = null;
    };

    /**
     * Expects the head at a point in the world, facing a way.
     *
     * @param {number} x - The X.
     * @param {number} y - The height.
     * @param {number} z - The Z.
     * @param {number} yaw - The heading in degrees.
     */
    const expectHeadAt = (x, y, z, yaw) => {
        const position = camera.getPosition();
        expect(position.x).to.be.closeTo(x, 1e-5);
        expect(position.y).to.be.closeTo(y, 1e-5);
        expect(position.z).to.be.closeTo(z, 1e-5);
        expectHeading(camera, yaw);
    };

    it('starts with the head above the camera on the desktop, facing the way it did', function () {
        startSession();

        // the head is not where the reference space has its origin, and faces another way
        frame(0.21, 1.6, -1.19, 40);

        expectHeadAt(2, 1.6, 3, 90);
        expect(rig.getPosition().y).to.equal(0);
    });

    it('starts with the head where a start handler of the application puts the rig', function () {
        xr.on('start', () => {
            rig.setPosition(-1, 0.5, 4);
            rig.setEulerAngles(0, 180, 0);
        });
        startSession();
        frame(0.21, 1.6, -1.19, -30);

        // above that point, at the height of the head over the rig
        expectHeadAt(-1, 2.1, 4, 180);
        expect(rig.getPosition().y).to.be.closeTo(0.5, 1e-6);
    });

    it('starts with the head at the start point under a moved and turned parent', function () {
        const parent = new Entity('parent');
        parent.setPosition(5, 1, -5);
        parent.setEulerAngles(0, 90, 0);
        app.root.addChild(parent);
        rig.reparent(parent);
        xr.on('start', () => {
            rig.setLocalPosition(1, 0, 0);
            rig.setLocalEulerAngles(0, 45, 0);
        });
        startSession();
        frame(-0.6, 1.5, 0.8, 120);

        // 1 meter along the parent's X, which faces -Z, and turned 135 degrees in all
        expectHeadAt(5, 2.5, -6, 135);
    });

    it('moves the rig on the first frame only', function () {
        startSession();
        frame(0.21, 1.6, -1.19, 40);
        const position = rig.getPosition().clone();
        const rotation = rig.getRotation().clone();

        // walking about moves the head, not the rig
        frame(1.21, 1.6, -0.19, 100);
        expect(rig.getPosition().equals(position)).to.be.true;
        expect(rig.getRotation().equals(rotation)).to.be.true;
        expect(camera.getPosition().distance(position)).to.be.greaterThan(1);
    });

    it('starts each session with the head at the start point', function () {
        startSession();
        frame(0.21, 1.6, -1.19, 40);
        endSession();

        startSession();
        frame(-0.5, 1.7, 0.3, -60);
        expectHeadAt(2, 1.7, 3, 90);
    });

    it('leaves the rig where it starts when recenter is off', function () {
        script.recenter = false;
        startSession();
        frame(0.21, 1.6, -1.19, 40);

        // the rig is under the camera on the desktop, facing the way it did
        expect(rig.getPosition().x).to.be.closeTo(2, 1e-6);
        expect(rig.getPosition().z).to.be.closeTo(3, 1e-6);
        expectHeading(rig, 90);
    });

    it('reads recenter on the first frame, so a start handler can set it for the session', function () {
        xr.on('start', () => {
            script.recenter = false;
            rig.setPosition(0, 0, 0);
            rig.setEulerAngles(0, 0, 0);
        });
        startSession();
        frame(0.21, 1.6, -1.19, 40);

        // the head is where the reference space puts it, with the rig at the origin
        expectHeadAt(0.21, 1.6, -1.19, 40);
    });

    it('leaves the rig alone when the session poses a camera the rig does not carry', function () {
        const other = new Entity('other camera');
        other.addComponent('camera');
        app.root.addChild(other);
        startSession();
        xr.camera = other;
        frame(0.21, 1.6, -1.19, 40);

        expect(rig.getPosition().x).to.be.closeTo(2, 1e-6);
        expect(rig.getPosition().z).to.be.closeTo(3, 1e-6);
        expectHeading(rig, 90);
    });

    it('puts the rig and the camera back when the session ends', function () {
        rig.setPosition(1, 2, 3);
        rig.setEulerAngles(0, 30, 0);
        const rigPosition = rig.getPosition().clone();
        const rigRotation = rig.getRotation().clone();
        const cameraPosition = camera.getPosition().clone();
        const cameraRotation = camera.getRotation().clone();

        startSession();
        frame(0.21, 1.6, -1.19, 40);
        endSession();

        expect(rig.getPosition().equalsApprox(rigPosition, 1e-5)).to.be.true;
        expect(rig.getRotation().equalsApprox(rigRotation, 1e-5)).to.be.true;
        expect(camera.getPosition().equalsApprox(cameraPosition, 1e-5)).to.be.true;
        expect(camera.getRotation().equalsApprox(cameraRotation, 1e-5)).to.be.true;
    });

    it('stops following the session once destroyed', function () {
        startSession();
        rig.script.destroy('xrSession');
        frame(0.21, 1.6, -1.19, 40);

        // the head is where the reference space puts it, over the rig as the session placed it
        expect(rig.getPosition().x).to.be.closeTo(2, 1e-6);
        expect(rig.getPosition().z).to.be.closeTo(3, 1e-6);
    });
});
