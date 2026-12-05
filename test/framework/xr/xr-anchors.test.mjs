import { expect } from 'chai';
import { replace, restore } from 'sinon';

import { EventHandler } from '../../../src/core/event-handler.js';
import { Quat } from '../../../src/core/math/quat.js';
import { Vec3 } from '../../../src/core/math/vec3.js';
import { platform } from '../../../src/core/platform.js';
import { XrAnchors } from '../../../src/framework/xr/xr-anchors.js';
import { jsdomSetup, jsdomTeardown } from '../../jsdom.mjs';

/**
 * Creates a stand-in for an XRAnchor.
 *
 * @returns {object} The anchor.
 */
const createXrAnchor = () => ({
    anchorSpace: {},
    deleted: 0,
    delete() {
        this.deleted++;
    }
});

/**
 * Creates a stand-in for an XRFrame, which tracks the given anchors, all at the same pose.
 *
 * @param {object[]} trackedAnchors - The XRAnchors that the frame tracks.
 * @returns {object} The frame.
 */
const createFrame = (trackedAnchors = []) => ({
    trackedAnchors: new Set(trackedAnchors),
    getPose: () => ({
        transform: {
            position: { x: 1, y: 2, z: 3 },
            orientation: { x: 0, y: 0, z: 0, w: 1 }
        }
    })
});

/**
 * Creates a promise and the function that resolves it, to resolve it when a test chooses.
 *
 * @returns {{ promise: Promise<object>, resolve: Function }} The promise and its resolve function.
 */
const deferred = () => {
    let resolve;
    const promise = new Promise((r) => {
        resolve = r;
    });
    return { promise, resolve };
};

/**
 * Lets the callbacks of resolved promises run.
 *
 * @returns {Promise<void>} Resolves once they have run.
 */
const flush = () => new Promise((resolve) => {
    setTimeout(resolve);
});

describe('XrAnchors', function () {

    let manager;
    let anchors;
    let added;

    beforeEach(function () {
        jsdomSetup();
        replace(platform, 'browser', true);

        // the parts of the WebXR API that XrAnchors checks for and uses
        window.XRAnchor = class {};
        global.XRRigidTransform = class {
            constructor(position, orientation) {
                this.position = position;
                this.orientation = orientation;
            }
        };
        global.XRHitTestResult = class {
            constructor(createAnchor) {
                this.createAnchor = createAnchor;
            }
        };
        window.XRHitTestResult = global.XRHitTestResult;

        manager = new EventHandler();
        manager.active = true;
        manager._referenceSpace = {};
        manager.session = { enabledFeatures: ['anchors'] };

        anchors = new XrAnchors(manager);
        anchors._persistence = true;
        manager.fire('start');

        added = [];
        anchors.on('add', anchor => added.push(anchor));
    });

    afterEach(function () {
        restore();
        delete global.XRRigidTransform;
        delete global.XRHitTestResult;
        jsdomTeardown();
    });

    /**
     * Creates an anchor from a hit test result, whose createAnchor resolves when the test chooses.
     *
     * @returns {{ xrAnchor: object, resolve: Function, result: { err: Error|null, anchor: object|null, calls: number } }}
     * The XRAnchor, the function that resolves its creation, and what the callback was passed.
     */
    const createFromHitTest = () => {
        const xrAnchor = createXrAnchor();
        const creation = deferred();
        const result = { err: null, anchor: null, calls: 0 };
        anchors.create(new XRHitTestResult(() => creation.promise), (err, anchor) => {
            result.err = err;
            result.anchor = anchor;
            result.calls++;
        });
        return { xrAnchor, resolve: () => creation.resolve(xrAnchor), result };
    };

    describe('#create', function () {

        it('adds an anchor from a hit test result once, with its pose, when it is tracked first', async function () {
            const { xrAnchor, resolve, result } = createFromHitTest();

            // the browser can track the anchor before the callbacks of its promise run
            anchors.update(createFrame([xrAnchor]));
            resolve();
            await flush();
            anchors.update(createFrame([xrAnchor]));

            expect(anchors.list).to.have.lengthOf(1);
            expect(added).to.deep.equal(anchors.list);
            expect(result.calls).to.equal(1);
            expect(result.err).to.equal(null);
            expect(result.anchor).to.equal(anchors.list[0]);
            expect(result.anchor.getPosition().equals(new Vec3(1, 2, 3))).to.equal(true);
        });

        it('adds an anchor from a hit test result once, with its pose, when its promise resolves first', async function () {
            const { xrAnchor, resolve, result } = createFromHitTest();

            resolve();
            await flush();
            expect(result.calls).to.equal(0);

            anchors.update(createFrame([xrAnchor]));
            anchors.update(createFrame([xrAnchor]));

            expect(anchors.list).to.have.lengthOf(1);
            expect(added).to.deep.equal(anchors.list);
            expect(result.calls).to.equal(1);
            expect(result.anchor).to.equal(anchors.list[0]);
            expect(result.anchor.getPosition().equals(new Vec3(1, 2, 3))).to.equal(true);
        });

        it('calls the callback of an anchor created from a position and rotation', async function () {
            const xrAnchor = createXrAnchor();
            const creation = deferred();
            const result = { anchor: null, calls: 0 };

            anchors.create(new Vec3(1, 2, 3), new Quat(), (err, anchor) => {
                result.anchor = anchor;
                result.calls++;
            });

            // the frame creates the anchor, which the next frame tracks before its promise resolves
            const frame = createFrame();
            frame.createAnchor = () => creation.promise;
            anchors.update(frame);
            anchors.update(createFrame([xrAnchor]));
            creation.resolve(xrAnchor);
            await flush();

            expect(anchors.list).to.have.lengthOf(1);
            expect(result.calls).to.equal(1);
            expect(result.anchor).to.equal(anchors.list[0]);
            expect(result.anchor.getPosition().equals(new Vec3(1, 2, 3))).to.equal(true);
        });

        it('calls the callback with an error when the session ends before the anchor is tracked', async function () {
            const { xrAnchor, resolve, result } = createFromHitTest();

            resolve();
            await flush();
            manager.fire('end');

            expect(result.calls).to.equal(1);
            expect(result.err).to.be.an('error');
            expect(result.anchor).to.equal(null);
            expect(xrAnchor.deleted).to.equal(0);
        });

        it('deletes an anchor whose promise resolves after the session ends', async function () {
            const { xrAnchor, resolve, result } = createFromHitTest();

            manager.fire('end');
            resolve();
            await flush();

            expect(result.calls).to.equal(1);
            expect(result.err).to.be.an('error');
            expect(xrAnchor.deleted).to.equal(1);
        });

    });

    describe('#restore', function () {

        it('adds a restored anchor once, with its UUID, when it is tracked first', async function () {
            const xrAnchor = createXrAnchor();
            const restoring = deferred();
            manager.session.restorePersistentAnchor = () => restoring.promise;
            const result = { anchor: null, calls: 0 };

            anchors.restore('uuid-1', (err, anchor) => {
                result.anchor = anchor;
                result.calls++;
            });
            anchors.update(createFrame([xrAnchor]));
            restoring.resolve(xrAnchor);
            await flush();

            expect(anchors.list).to.have.lengthOf(1);
            expect(added).to.deep.equal(anchors.list);
            expect(result.calls).to.equal(1);
            expect(result.anchor).to.equal(anchors.list[0]);
            expect(result.anchor.uuid).to.equal('uuid-1');
            expect(result.anchor.persistent).to.equal(true);
        });

        it('adds a restored anchor once, with its UUID, when its promise resolves first', async function () {
            const xrAnchor = createXrAnchor();
            manager.session.restorePersistentAnchor = () => Promise.resolve(xrAnchor);
            const result = { anchor: null, calls: 0 };

            anchors.restore('uuid-1', (err, anchor) => {
                result.anchor = anchor;
                result.calls++;
            });
            await flush();
            anchors.update(createFrame([xrAnchor]));

            expect(anchors.list).to.have.lengthOf(1);
            expect(added).to.deep.equal(anchors.list);
            expect(result.calls).to.equal(1);
            expect(result.anchor.uuid).to.equal('uuid-1');
        });

    });

    describe('#update', function () {

        it('deletes each XRAnchor once when the session ends', async function () {
            const { xrAnchor, resolve } = createFromHitTest();

            anchors.update(createFrame([xrAnchor]));
            resolve();
            await flush();
            manager.fire('end');

            expect(xrAnchor.deleted).to.equal(1);
            expect(anchors.list).to.have.lengthOf(0);
        });

    });

});
