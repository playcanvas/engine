import { expect } from 'chai';
import sinon from 'sinon';

import { Debug } from '../../../src/core/debug.js';
import { Quat } from '../../../src/core/math/quat.js';
import { Vec3 } from '../../../src/core/math/vec3.js';
import { BoundingBox } from '../../../src/core/shape/bounding-box.js';
import { BoundingSphere } from '../../../src/core/shape/bounding-sphere.js';
import { Entity } from '../../../src/framework/entity.js';
import { FEATURE_LEGACY_LIGHT_DIRECTION } from '../../../src/framework/features/constants.js';
import { featureAll } from '../../../src/framework/features/feature-all.js';
import { featureLegacyLightDirection } from '../../../src/framework/features/feature-legacy-light-direction.js';
import { featureLegacy } from '../../../src/framework/features/feature-legacy.js';
import { LIGHTSHAPE_RECT } from '../../../src/scene/constants.js';
import { hasFeature } from '../../../src/scene/features/constants.js';
import { LightsBuffer } from '../../../src/scene/lighting/lights-buffer.js';
import { StandardMaterial } from '../../../src/scene/materials/standard-material.js';
import { LightCamera } from '../../../src/scene/renderer/light-camera.js';
import { createApp } from '../../app.mjs';
import { jsdomSetup, jsdomTeardown } from '../../jsdom.mjs';
import { useLegacyMaterials } from '../../legacy-materials.mjs';
import { useLegacySky } from '../../legacy-sky.mjs';
import { useLegacyTexture } from '../../legacy-texture.mjs';

// the rotations of engine V2 lights, and the rotation that keeps their lighting without the feature
const rotations = [[45, 30, 0], [-60, 20, 10], [0, 0, 0], [90, 0, 0], [12, -135, 70]];
const converted = euler => new Quat().setFromEulerAngles(...euler).mul(new Quat().setFromEulerAngles(-90, 0, 0));

const expectVec3 = (actual, expected, message) => {
    expect(actual.x, `${message} x`).to.be.closeTo(expected.x, 1e-5);
    expect(actual.y, `${message} y`).to.be.closeTo(expected.y, 1e-5);
    expect(actual.z, `${message} z`).to.be.closeTo(expected.z, 1e-5);
};

const expectArray = (actual, expected, message) => {
    expect(actual.length, message).to.equal(expected.length);
    for (let i = 0; i < actual.length; i++) {
        expect(actual[i], `${message} [${i}]`).to.be.closeTo(expected[i], 1e-5);
    }
};

describe('Legacy light direction feature', function () {
    let app;

    // an application with every feature, and with the legacy light direction when asked
    const createAppWith = (legacy) => {
        app?.destroy();
        app = createApp({ appOptions: { features: legacy ? [featureAll, featureLegacyLightDirection] : [featureAll] } });
    };

    // a light entity of the type, with the rotation and scale, added to the scene
    const addLight = (type, rotation, scale = Vec3.ONE) => {
        const entity = new Entity('light', app);
        entity.addComponent('light', { type, range: 10, outerConeAngle: 30, shape: LIGHTSHAPE_RECT });
        entity.setPosition(1, 2, 3);
        entity.setRotation(rotation);
        entity.setLocalScale(scale);
        app.root.addChild(entity);
        return entity;
    };

    // the values computed from the orientation of a light
    const lightValues = (entity) => {
        const light = entity.light.light;
        const sphere = new BoundingSphere();
        light.getBoundingSphere(sphere);
        const box = new BoundingBox();
        light.getBoundingBox(box);
        const frame = light._getFrameRotation(new Quat());
        LightCamera.evalSpotCookieMatrix(light);
        return {
            direction: entity.light.direction.clone(),
            frameForward: frame.transformVector(Vec3.FORWARD),
            frameUp: frame.transformVector(Vec3.UP),
            sphereCenter: sphere.center.clone(),
            sphereRadius: sphere.radius,
            boxCenter: box.center.clone(),
            boxHalfExtents: box.halfExtents.clone(),
            areaSizes: Array.from(LightsBuffer.prototype.getLightAreaSizes(light)),
            cookieMatrix: Array.from(light.cookieMatrix.data)
        };
    };

    beforeEach(function () {
        jsdomSetup();
    });

    afterEach(function () {
        sinon.restore();
        app?.destroy();
        app = null;
        jsdomTeardown();
    });

    it('is not included in featureAll', function () {
        createAppWith(false);
        expect(hasFeature(app.graphicsDevice, FEATURE_LEGACY_LIGHT_DIRECTION)).to.equal(false);
        expect(app.scene._lightFrame).to.equal(null);
    });

    describe('featureLegacy', function () {

        // featureLegacy also brings the gloss API, the sky API and the texture API, which install
        // globally, restored after these tests
        useLegacyMaterials();
        useLegacySky();
        useLegacyTexture();

        it('brings it', function () {
            app?.destroy();
            app = createApp({ appOptions: { features: [featureAll, featureLegacy] } });
            expect(hasFeature(app.graphicsDevice, FEATURE_LEGACY_LIGHT_DIRECTION)).to.equal(true);
            expect(app.scene._lightFrame).to.be.an.instanceof(Quat);
        });
    });

    it('sets the light frame of the scene, and reports the deprecation', function () {
        const deprecated = sinon.spy(Debug, 'deprecated');
        createAppWith(true);
        expect(hasFeature(app.graphicsDevice, FEATURE_LEGACY_LIGHT_DIRECTION)).to.equal(true);
        expect(app.scene._lightFrame).to.be.an.instanceof(Quat);
        expect(deprecated.calledWithMatch(/featureLegacyLightDirection/)).to.equal(true);
    });

    for (const type of ['directional', 'spot']) {
        it(`a ${type} light shines along the negative z-axis of its entity`, function () {
            createAppWith(false);
            const entity = addLight(type, new Quat());
            expectVec3(entity.light.direction, Vec3.FORWARD, 'direction');

            entity.lookAt(1, 1, 2);
            expectVec3(entity.light.direction, new Vec3(0, -1, -1).normalize(), 'direction after lookAt');
            expectVec3(entity.light.direction, entity.forward, 'forward');
        });

        it(`a ${type} light shines along the negative y-axis of its entity with the feature`, function () {
            createAppWith(true);
            const entity = addLight(type, new Quat());
            expectVec3(entity.light.direction, Vec3.DOWN, 'direction');
        });
    }

    it('lights shadows, cookies and area shapes the same way after converting a V2 rotation', function () {
        for (const euler of rotations) {
            createAppWith(true);
            const legacy = lightValues(addLight('spot', new Quat().setFromEulerAngles(...euler), new Vec3(2, 3, 4)));

            // the conversion turns the light by -90 degrees around its x-axis, and swaps the y and
            // z of its scale
            createAppWith(false);
            const current = lightValues(addLight('spot', converted(euler), new Vec3(2, 4, 3)));

            const message = `rotation ${euler}`;
            expectVec3(current.direction, legacy.direction, `${message} direction`);
            expectVec3(current.frameForward, legacy.frameForward, `${message} shadow camera forward`);
            expectVec3(current.frameUp, legacy.frameUp, `${message} shadow camera up`);
            expectVec3(current.sphereCenter, legacy.sphereCenter, `${message} bounding sphere center`);
            expect(current.sphereRadius, `${message} bounding sphere radius`).to.be.closeTo(legacy.sphereRadius, 1e-5);
            expectVec3(current.boxCenter, legacy.boxCenter, `${message} bounding box center`);
            expectVec3(current.boxHalfExtents, legacy.boxHalfExtents, `${message} bounding box extents`);
            expectArray(current.areaSizes, legacy.areaSizes, `${message} area sizes`);
            expectArray(current.cookieMatrix, legacy.cookieMatrix, `${message} cookie matrix`);
        }
    });

    it('keeps the frame of the light in its clone', function () {
        createAppWith(true);
        const entity = addLight('spot', new Quat());
        const clone = entity.clone();
        expect(clone.light.light._frame).to.equal(app.scene._lightFrame);
        expectVec3(clone.light.direction, Vec3.DOWN, 'direction');
    });

    it('aims a light with the rotation of its frame', function () {
        for (const legacy of [false, true]) {
            createAppWith(legacy);
            const entity = addLight('directional', new Quat());
            const rotation = new Quat().setFromEulerAngles(-30, 60, 0);
            entity.light.light._setFrameRotation(rotation);
            expectVec3(entity.light.direction, rotation.transformVector(Vec3.FORWARD), `legacy ${legacy}`);
        }
    });

    describe('upward light warning', function () {

        // renders a lit box with a directional light of the rotation, and returns whether the
        // upward light warning was reported
        const renderWarns = (legacy, euler) => {
            createAppWith(legacy);
            const camera = new Entity('camera', app);
            camera.addComponent('camera');
            camera.setPosition(0, 0, 5);
            app.root.addChild(camera);
            const box = new Entity('box', app);
            box.addComponent('render', { type: 'box', material: new StandardMaterial() });
            app.root.addChild(box);
            addLight('directional', new Quat().setFromEulerAngles(...euler));

            const warn = sinon.spy(Debug, 'warnOnce');
            app.render();
            const warned = warn.calledWithMatch(/shines upward/);
            warn.restore();
            return warned;
        };

        it('warns about a directional light shining upward, without the feature', function () {
            expect(renderWarns(false, [45, 30, 0])).to.equal(true);
        });

        it('does not warn about a light shining downward', function () {
            expect(renderWarns(false, [-45, 30, 0])).to.equal(false);
        });

        it('does not warn with the feature', function () {
            expect(renderWarns(true, [135, 30, 0])).to.equal(false);
        });
    });
});
