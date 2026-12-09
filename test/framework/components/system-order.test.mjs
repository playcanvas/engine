import { expect } from 'chai';
import sinon from 'sinon';

import { AppBase } from '../../../src/framework/app-base.js';
import { AppOptions } from '../../../src/framework/app-options.js';
import { AnimComponentSystem } from '../../../src/framework/components/anim/system.js';
import { AudioListenerComponentSystem } from '../../../src/framework/components/audio-listener/system.js';
import { ButtonComponentSystem } from '../../../src/framework/components/button/system.js';
import { CameraComponent } from '../../../src/framework/components/camera/component.js';
import { CameraComponentSystem } from '../../../src/framework/components/camera/system.js';
import { CollisionComponent } from '../../../src/framework/components/collision/component.js';
import { CollisionComponentSystem } from '../../../src/framework/components/collision/system.js';
import { ElementComponentSystem } from '../../../src/framework/components/element/system.js';
import { GSplatComponentSystem } from '../../../src/framework/components/gsplat/system.js';
import { JointComponentSystem } from '../../../src/framework/components/joint/system.js';
import { LayoutChildComponentSystem } from '../../../src/framework/components/layout-child/system.js';
import { LayoutGroupComponentSystem } from '../../../src/framework/components/layout-group/system.js';
import { LightComponentSystem } from '../../../src/framework/components/light/system.js';
import { ModelComponentSystem } from '../../../src/framework/components/model/system.js';
import { ParticleSystemComponentSystem } from '../../../src/framework/components/particle-system/system.js';
import { RenderComponent } from '../../../src/framework/components/render/component.js';
import { RenderComponentSystem } from '../../../src/framework/components/render/system.js';
import { RigidBodyComponent } from '../../../src/framework/components/rigid-body/component.js';
import { RigidBodyComponentSystem } from '../../../src/framework/components/rigid-body/system.js';
import { ScreenComponentSystem } from '../../../src/framework/components/screen/system.js';
import { ScriptComponent } from '../../../src/framework/components/script/component.js';
import { ScriptComponentSystem } from '../../../src/framework/components/script/system.js';
import { ScrollViewComponentSystem } from '../../../src/framework/components/scroll-view/system.js';
import { ScrollbarComponentSystem } from '../../../src/framework/components/scrollbar/system.js';
import { SoundComponentSystem } from '../../../src/framework/components/sound/system.js';
import { SpriteComponentSystem } from '../../../src/framework/components/sprite/system.js';
import { ComponentSystem } from '../../../src/framework/components/system.js';
import { ZoneComponentSystem } from '../../../src/framework/components/zone/system.js';
import { Entity } from '../../../src/framework/entity.js';
import { featureAnim } from '../../../src/framework/features/feature-anim.js';
import { featureLights } from '../../../src/framework/features/feature-lights.js';
import { featureParticles } from '../../../src/framework/features/feature-particles.js';
import { featurePhysics } from '../../../src/framework/features/feature-physics.js';
import { featureRender } from '../../../src/framework/features/feature-render.js';
import { featureScripts } from '../../../src/framework/features/feature-scripts.js';
import { featureSound } from '../../../src/framework/features/feature-sound.js';
import { featureSprites } from '../../../src/framework/features/feature-sprites.js';
import { NullPhysicsWorld } from '../../../src/framework/physics/null/null-physics-world.js';
import { Script } from '../../../src/framework/script/script.js';
import { createApp } from '../../app.mjs';
import { createGraphicsDevice } from '../../device.mjs';
import { jsdomSetup, jsdomTeardown } from '../../jsdom.mjs';

// every component system of the engine, in the order they handle the per-frame events: the order
// the application used to list them in
const engineOrder = [
    RigidBodyComponentSystem,
    CollisionComponentSystem,
    JointComponentSystem,
    AnimComponentSystem,
    ModelComponentSystem,
    RenderComponentSystem,
    CameraComponentSystem,
    LightComponentSystem,
    ScriptComponentSystem,
    SoundComponentSystem,
    AudioListenerComponentSystem,
    ParticleSystemComponentSystem,
    ScreenComponentSystem,
    ElementComponentSystem,
    ButtonComponentSystem,
    ScrollViewComponentSystem,
    ScrollbarComponentSystem,
    SpriteComponentSystem,
    LayoutGroupComponentSystem,
    LayoutChildComponentSystem,
    ZoneComponentSystem,
    GSplatComponentSystem
];

describe('Component system order', function () {

    let app;

    beforeEach(function () {
        jsdomSetup();
    });

    afterEach(function () {
        sinon.restore();
        app?.destroy();
        app = null;
        jsdomTeardown();
    });

    // an application with only the given options, rather than everything the test app registers
    const createMinimalApp = (options) => {
        const canvas = document.createElement('canvas');
        const appOptions = new AppOptions();
        appOptions.graphicsDevice = createGraphicsDevice(canvas);
        Object.assign(appOptions, options);

        const minimal = new AppBase(canvas);
        minimal.init(appOptions);
        return minimal;
    };

    const systemTypes = () => app.systems.list.map(system => system.constructor);

    it('gives every engine system a distinct order, in the order they used to be listed', function () {
        const orders = engineOrder.map(system => system.order);
        expect(orders).to.deep.equal([...orders].sort((a, b) => a - b));
        expect(new Set(orders).size).to.equal(orders.length);
    });

    it('creates the listed systems in their order, whatever order they are listed in', function () {
        // the systems installed by features, which assert when listed
        const featureSystems = [
            AnimComponentSystem, LightComponentSystem, ParticleSystemComponentSystem, GSplatComponentSystem,
            ScreenComponentSystem, ElementComponentSystem, ButtonComponentSystem, ScrollViewComponentSystem,
            ScrollbarComponentSystem, LayoutGroupComponentSystem, LayoutChildComponentSystem,
            RigidBodyComponentSystem, CollisionComponentSystem, JointComponentSystem,
            SoundComponentSystem, AudioListenerComponentSystem, ScriptComponentSystem, ModelComponentSystem,
            SpriteComponentSystem, RenderComponentSystem, ZoneComponentSystem
        ];
        const created = engineOrder.filter(system => !featureSystems.includes(system));
        // the core camera system is created without being listed
        const listed = created.filter(system => system !== CameraComponentSystem);
        app = createMinimalApp({ componentSystems: [...listed].reverse() });

        expect(systemTypes()).to.deep.equal(created);
    });

    it('creates the core camera system when no systems are listed', function () {
        app = createMinimalApp({});

        expect(systemTypes()).to.deep.equal([CameraComponentSystem]);
        expect(app.systems.camera).to.be.an.instanceof(CameraComponentSystem);
    });

    it('creates a core system that is also listed once', function () {
        app = createMinimalApp({
            features: [featureScripts],
            componentSystems: [CameraComponentSystem]
        });

        expect(systemTypes()).to.deep.equal([CameraComponentSystem, ScriptComponentSystem]);
    });

    it('creates the systems of features in their order among the listed systems', function () {
        app = createMinimalApp({
            features: [featureParticles, featureAnim, featurePhysics, featureSound, featureScripts]
        });

        expect(systemTypes()).to.deep.equal([
            RigidBodyComponentSystem,
            CollisionComponentSystem,
            JointComponentSystem,
            AnimComponentSystem,
            CameraComponentSystem,
            ScriptComponentSystem,
            SoundComponentSystem,
            AudioListenerComponentSystem,
            ParticleSystemComponentSystem
        ]);
    });

    it('creates the systems of the test application in the engine order', function () {
        app = createApp();

        expect(systemTypes()).to.deep.equal(engineOrder);
    });

    it('creates a system installed by a feature and also listed once', function () {
        app = createMinimalApp({
            features: [featureParticles, featureScripts],
            componentSystems: [ParticleSystemComponentSystem]
        });

        expect(systemTypes()).to.deep.equal([CameraComponentSystem, ScriptComponentSystem, ParticleSystemComponentSystem]);
    });

    describe('custom systems', function () {

        class FirstComponentSystem extends ComponentSystem {
            constructor(app) {
                super(app);
                this.id = 'first';
            }
        }

        class SecondComponentSystem extends ComponentSystem {
            constructor(app) {
                super(app);
                this.id = 'second';
            }
        }

        class EarlyComponentSystem extends ComponentSystem {
            static order = ScriptComponentSystem.order - 50;

            constructor(app) {
                super(app);
                this.id = 'early';
            }
        }

        it('run after the script system by default, in the order they are listed', function () {
            app = createMinimalApp({
                features: [featureParticles, featureScripts],
                componentSystems: [SecondComponentSystem, FirstComponentSystem]
            });

            expect(systemTypes()).to.deep.equal([
                CameraComponentSystem,
                ScriptComponentSystem,
                SecondComponentSystem,
                FirstComponentSystem,
                ParticleSystemComponentSystem
            ]);
        });

        it('run in the order they set', function () {
            app = createMinimalApp({
                features: [featureLights, featureScripts],
                componentSystems: [EarlyComponentSystem]
            });

            expect(systemTypes()).to.deep.equal([
                CameraComponentSystem,
                LightComponentSystem,
                EarlyComponentSystem,
                ScriptComponentSystem
            ]);
        });
    });

    describe('entity components', function () {

        // the order in which the components of an entity are enabled or disabled
        let calls;

        const record = (ComponentType, name) => {
            const onEnable = ComponentType.prototype.onEnable;
            const onDisable = ComponentType.prototype.onDisable;
            sinon.stub(ComponentType.prototype, 'onEnable').callsFake(function () {
                calls.push(`enable ${name}`);
                return onEnable.call(this);
            });
            sinon.stub(ComponentType.prototype, 'onDisable').callsFake(function () {
                calls.push(`disable ${name}`);
                return onDisable.call(this);
            });
        };

        beforeEach(function () {
            calls = [];
        });

        it('are enabled and disabled in the order of their systems, whatever order they are added in', function () {
            record(RenderComponent, 'render');
            record(CameraComponent, 'camera');
            record(ScriptComponent, 'script');
            app = createMinimalApp({
                features: [featureScripts, featureRender]
            });

            const entity = new Entity('Entity', app);
            entity.addComponent('script');
            entity.addComponent('camera');
            entity.addComponent('render', { type: 'box' });

            app.root.addChild(entity);
            entity.enabled = false;

            expect(calls).to.deep.equal([
                'enable render', 'enable camera', 'enable script',
                'disable render', 'disable camera', 'disable script'
            ]);
        });

        it('enable a rigid body before its collision', function () {
            record(RigidBodyComponent, 'rigidbody');
            record(CollisionComponent, 'collision');
            app = createMinimalApp({
                features: [featurePhysics],
                physicsWorld: new NullPhysicsWorld()
            });

            const entity = new Entity('Body', app);
            entity.addComponent('collision', { type: 'box' });
            entity.addComponent('rigidbody', { type: 'dynamic' });
            calls = [];

            app.root.addChild(entity);

            expect(calls).to.deep.equal(['enable rigidbody', 'enable collision']);
        });
    });

    describe('frame phases', function () {

        // the order in which the systems handle the phases of a frame
        let calls;

        class CustomComponentSystem extends ComponentSystem {
            static order = ScriptComponentSystem.order - 50;

            constructor(app) {
                super(app);
                this.id = 'custom';
                app.systems.on('update', () => calls.push('custom update'));
            }
        }

        beforeEach(function () {
            calls = [];
            // stubbed before the systems subscribe to the phases, in their constructors
            sinon.stub(ScriptComponentSystem.prototype, '_onUpdate').callsFake(() => calls.push('script update'));
            sinon.stub(ScriptComponentSystem.prototype, '_onPostUpdate').callsFake(() => calls.push('script postUpdate'));
            sinon.stub(AnimComponentSystem.prototype, 'onAnimationUpdate').callsFake(() => calls.push('anim'));
            sinon.stub(RigidBodyComponentSystem.prototype, 'step').callsFake(() => calls.push('physics'));
        });

        const options = physicsWorld => ({
            features: [featureAnim, featurePhysics, featureScripts],
            componentSystems: [CustomComponentSystem],
            physicsWorld
        });

        const expected = ['custom update', 'script update', 'physics', 'anim', 'script postUpdate'];

        it('steps physics after the update of scripts and before animations', function () {
            app = createMinimalApp(options(new NullPhysicsWorld()));
            app.update(1 / 60);

            expect(calls).to.deep.equal(expected);
        });

        it('steps physics in the same place when the backend is installed after the application', function () {
            app = createMinimalApp(options());
            app.update(1 / 60);
            expect(calls).to.not.include('physics');

            calls = [];
            app.systems.rigidbody.setPhysicsWorld(new NullPhysicsWorld());
            app.update(1 / 60);

            expect(calls).to.deep.equal(expected);
        });

        it('steps physics after every update handler, also those subscribed after the backend', function () {
            app = createMinimalApp(options(new NullPhysicsWorld()));

            // such as a system added at runtime
            app.systems.on('update', () => calls.push('late update'));
            app.update(1 / 60);

            expect(calls).to.deep.equal(['custom update', 'script update', 'late update', 'physics', 'anim', 'script postUpdate']);
        });

        it('runs every system in its phase, relative to the scripts', function () {
            sinon.stub(JointComponentSystem.prototype, 'onPhysicsUpdate').callsFake(() => calls.push('joint breaks'));
            sinon.stub(SpriteComponentSystem.prototype, 'onUpdate').callsFake(() => calls.push('sprite'));
            sinon.stub(SoundComponentSystem.prototype, 'onUpdate').callsFake(() => calls.push('sound'));
            sinon.stub(AudioListenerComponentSystem.prototype, 'onUpdate').callsFake(() => calls.push('audio listener'));
            sinon.stub(ParticleSystemComponentSystem.prototype, 'onUpdate').callsFake(() => calls.push('particles'));

            app = createMinimalApp({
                features: [featureAnim, featureParticles, featurePhysics, featureSound, featureScripts, featureSprites],
                componentSystems: [CustomComponentSystem],
                physicsWorld: new NullPhysicsWorld()
            });
            app.update(1 / 60);

            expect(calls).to.deep.equal([
                'custom update', 'script update',
                'physics', 'joint breaks',
                'anim', 'sprite',
                'script postUpdate', 'sound', 'audio listener', 'particles'
            ]);
        });

        it('does not step physics in the tools', function () {
            app = createMinimalApp(options(new NullPhysicsWorld()));
            app._inTools = true;
            app.update(1 / 60);

            expect(calls).to.deep.equal(['anim', 'script postUpdate']);
        });
    });

    // sound, the audio listener and particles use the transform of their entity, so they run after
    // the postUpdate of scripts, which can move it, for example with IK on animated bones
    it('updates sound, the audio listener and particles with the transforms scripts set in postUpdate', function () {
        const positions = {};
        let entity = null;
        const record = (System, name) => {
            sinon.stub(System.prototype, 'onUpdate').callsFake(() => {
                positions[name] = entity.getPosition().x;
            });
        };
        record(SoundComponentSystem, 'sound');
        record(AudioListenerComponentSystem, 'audiolistener');
        record(ParticleSystemComponentSystem, 'particlesystem');

        app = createMinimalApp({
            features: [featureParticles, featureSound, featureScripts]
        });

        class LateMover extends Script {
            static scriptName = 'lateMover';

            update() {
                this.entity.setPosition(5, 0, 0);
            }

            postUpdate() {
                this.entity.setPosition(10, 0, 0);
            }
        }

        entity = new Entity('Moved', app);
        app.root.addChild(entity);
        entity.addComponent('script');
        entity.script.create(LateMover);

        app.start();
        app.update(1 / 60);

        expect(positions).to.deep.equal({ sound: 10, audiolistener: 10, particlesystem: 10 });
    });

    // particles are emitted from the transform of their entity, so they must be simulated after the
    // scripts which move it, in the same frame, also when a feature installs their system
    it('updates particle systems after scripts, with the transforms scripts set in the frame', function () {
        // the null device creates no emitters, so the update of the particle system records the
        // position of the entity it would emit from
        const positions = [];
        let entity = null;
        sinon.stub(ParticleSystemComponentSystem.prototype, 'onUpdate').callsFake(() => {
            positions.push(entity.getPosition().x);
        });

        app = createMinimalApp({
            features: [featureParticles, featureScripts]
        });

        class Mover extends Script {
            static scriptName = 'mover';

            update() {
                this.entity.setPosition(10, 0, 0);
            }
        }

        entity = new Entity('Emitter', app);
        app.root.addChild(entity);
        entity.addComponent('script');
        entity.script.create(Mover);
        entity.addComponent('particlesystem');

        app.start();
        app.update(1 / 60);

        expect(positions).to.deep.equal([10]);
    });
});
