import { expect } from 'chai';
import { replace, restore } from 'sinon';

import { createFrame } from './fake-webxr.mjs';
import { EventHandler } from '../../../src/core/event-handler.js';
import { platform } from '../../../src/core/platform.js';
import { XrMeshDetection } from '../../../src/framework/xr/xr-mesh-detection.js';
import { jsdomSetup, jsdomTeardown } from '../../jsdom.mjs';

describe('XrMeshDetection', function () {

    beforeEach(function () {
        jsdomSetup();

        // mesh detection is only supported in a browser that implements it
        replace(platform, 'browser', true);
    });

    afterEach(function () {
        restore();
        jsdomTeardown();
    });

    describe('#supported', function () {

        it('is true when frames have detected meshes, without a global XRMesh', function () {
            // like Quest Browser, which doesn't expose XRMesh
            window.XRFrame = class {
                get detectedMeshes() {
                    return new Set();
                }
            };

            const meshDetection = new XrMeshDetection(new EventHandler());
            expect(meshDetection.supported).to.be.true;
        });

        it('is false when frames have no detected meshes', function () {
            window.XRFrame = class {};

            const meshDetection = new XrMeshDetection(new EventHandler());
            expect(meshDetection.supported).to.be.false;
        });

        it('is false without WebXR', function () {
            const meshDetection = new XrMeshDetection(new EventHandler());
            expect(meshDetection.supported).to.be.false;
        });

    });

    describe('#meshes', function () {

        it('holds the meshes of the frame once a session enables mesh detection', function () {
            window.XRFrame = class {
                get detectedMeshes() {
                    return new Set();
                }
            };

            const manager = new EventHandler();
            const meshDetection = new XrMeshDetection(manager);

            manager.session = { enabledFeatures: ['mesh-detection'] };
            manager.fire('start');
            expect(meshDetection.available).to.be.true;

            const xrMesh = {
                meshSpace: {},
                vertices: new Float32Array(9),
                indices: new Uint32Array([0, 1, 2]),
                lastChangedTime: 1,
                semanticLabel: 'table'
            };
            const frame = createFrame({ x: 1, y: 2, z: 3 });
            frame.detectedMeshes = new Set([xrMesh]);

            let added = null;
            meshDetection.on('add', (mesh) => {
                added = mesh;
            });
            meshDetection.update(frame);

            expect(meshDetection.meshes).to.have.lengthOf(1);
            expect(added).to.equal(meshDetection.meshes[0]);
            expect(added.label).to.equal('table');
            expect(added.getPosition().x).to.equal(1);

            manager.fire('end');
            expect(meshDetection.available).to.be.false;
            expect(meshDetection.meshes).to.have.lengthOf(0);
        });

    });

});
