import { expect } from 'chai';
import sinon from 'sinon';

import { Debug } from '../../../src/core/debug.js';
import { CollisionComponentSystem } from '../../../src/framework/components/collision/system.js';
import { JointComponentSystem } from '../../../src/framework/components/joint/system.js';
import { RigidBodyComponentSystem } from '../../../src/framework/components/rigid-body/system.js';
import { Entity } from '../../../src/framework/entity.js';
import { FEATURE_PHYSICS, FEATURE_PHYSICS_AMMO } from '../../../src/framework/features/constants.js';
import { featurePhysicsAmmo } from '../../../src/framework/features/feature-physics-ammo.js';
import { featurePhysics } from '../../../src/framework/features/feature-physics.js';
import { AmmoPhysicsWorld } from '../../../src/framework/physics/ammo/ammo-physics-world.js';
import { NullPhysicsWorld } from '../../../src/framework/physics/null/null-physics-world.js';
import { hasFeature } from '../../../src/scene/features/constants.js';
import { hasAmmo, loadAmmo } from '../../ammo.mjs';
import { createApp } from '../../app.mjs';
import { jsdomSetup, jsdomTeardown } from '../../jsdom.mjs';

describe('Physics features', function () {

    let app;

    // an application with the given features and options only
    const recreateApp = (appOptions) => {
        app.destroy();
        app = createApp({ appOptions: { features: [], ...appOptions } });
    };

    // the messages of the failed asserts
    const failedAsserts = assert => assert.getCalls().filter(call => !call.args[0]).map(call => call.args[1]);

    // adds a dynamic box body to the scene
    const addBody = () => {
        const entity = new Entity('Body');
        entity.addComponent('collision', { type: 'box' });
        entity.addComponent('rigidbody', { type: 'dynamic' });
        app.root.addChild(entity);
        return entity;
    };

    beforeEach(function () {
        jsdomSetup();
        app = createApp();
    });

    afterEach(function () {
        sinon.restore();
        app.destroy();
        jsdomTeardown();
    });

    it('featurePhysics brings the physics component systems', function () {
        recreateApp({ features: [featurePhysics] });

        expect(hasFeature(app.graphicsDevice, FEATURE_PHYSICS)).to.equal(true);
        expect(app.systems.collision).to.be.an.instanceof(CollisionComponentSystem);
        expect(app.systems.rigidbody).to.be.an.instanceof(RigidBodyComponentSystem);
        expect(app.systems.joint).to.be.an.instanceof(JointComponentSystem);
    });

    it('featurePhysics simulates with the physics world of the application', function () {
        const world = new NullPhysicsWorld();
        recreateApp({ features: [featurePhysics], physicsWorld: world });

        expect(app.systems.rigidbody.physicsWorld).to.equal(world);
    });

    it('featurePhysics does not create the Ammo backend, even when Ammo.js is loaded', function () {
        recreateApp({ features: [featurePhysics] });

        // any use of this stub by the Ammo backend would throw
        globalThis.Ammo = {};
        try {
            expect(() => app.start()).to.not.throw();
            expect(app.systems.rigidbody.physicsWorld).to.equal(null);
        } finally {
            delete globalThis.Ammo;
        }
    });

    it('featurePhysicsAmmo brings the physics component systems', function () {
        recreateApp({ features: [featurePhysicsAmmo] });

        expect(hasFeature(app.graphicsDevice, FEATURE_PHYSICS)).to.equal(true);
        expect(hasFeature(app.graphicsDevice, FEATURE_PHYSICS_AMMO)).to.equal(true);
        expect(app.systems.rigidbody).to.be.an.instanceof(RigidBodyComponentSystem);
    });

    it('featurePhysicsAmmo creates no backend when Ammo.js is not loaded', function () {
        recreateApp({ features: [featurePhysicsAmmo] });
        app.start();

        expect(app.systems.rigidbody.physicsWorld).to.equal(null);
    });

    it('featurePhysicsAmmo creates the Ammo backend once the libraries have loaded', async function () {
        this.timeout(20000);
        if (!hasAmmo()) {
            this.skip();
        }

        globalThis.Ammo = await loadAmmo();
        try {
            recreateApp({ features: [featurePhysicsAmmo] });
            expect(app.systems.rigidbody.physicsWorld).to.equal(null);

            app.start();

            expect(app.systems.rigidbody.physicsWorld).to.be.an.instanceof(AmmoPhysicsWorld);
        } finally {
            app.destroy();
            app = createApp();
            delete globalThis.Ammo;
        }
    });

    it('warns once a body is added without a backend after the libraries have loaded', function () {
        recreateApp({ features: [featurePhysicsAmmo] });
        const warn = sinon.stub(Debug, 'warnOnce');

        addBody();
        expect(warn.calledWithMatch('no physics backend is installed')).to.equal(false);

        app.start();
        addBody();
        expect(warn.calledWithMatch('no physics backend is installed')).to.equal(true);
    });

    it('names the features when a physics component is added without them', function () {
        recreateApp({});
        const error = sinon.stub(Debug, 'error');

        new Entity('Body').addComponent('rigidbody');

        expect(error.calledWithMatch('Add featurePhysicsAmmo or featurePhysics to AppOptions#features')).to.equal(true);
    });

    it('asserts when a physics component system is listed instead of a feature', function () {
        app.destroy();
        const assert = sinon.stub(Debug, 'assert');

        app = createApp({ appOptions: { features: [], componentSystems: [CollisionComponentSystem] } });

        expect(failedAsserts(assert)).to.include('The collision component system is installed by featurePhysics or featurePhysicsAmmo. Add one to AppOptions#features instead of listing the system in AppOptions#componentSystems.');
    });

    it('asserts when a physics world is given without a physics feature', function () {
        app.destroy();
        const assert = sinon.stub(Debug, 'assert');

        app = createApp({ appOptions: { features: [], physicsWorld: new NullPhysicsWorld() } });

        expect(failedAsserts(assert)).to.include('AppOptions#physicsWorld needs featurePhysics or featurePhysicsAmmo, listed in AppOptions#features.');
    });
});
