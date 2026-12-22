import { expect } from 'chai';

import { Vec2 } from '../../../src/core/math/vec2.js';
import { Vec4 } from '../../../src/core/math/vec4.js';
import { Entity } from '../../../src/framework/entity.js';
import { Texture } from '../../../src/platform/graphics/texture.js';
import { LayerComposition } from '../../../src/scene/composition/layer-composition.js';
import { LAYERID_WORLD } from '../../../src/scene/constants.js';
import { GraphNode } from '../../../src/scene/graph-node.js';
import { GSplatPlacement } from '../../../src/scene/gsplat-unified/gsplat-placement.js';
import { Layer } from '../../../src/scene/layer.js';
import { StandardMaterial } from '../../../src/scene/materials/standard-material.js';
import { MeshInstance } from '../../../src/scene/mesh-instance.js';
import { Mesh } from '../../../src/scene/mesh.js';
import { Sprite } from '../../../src/scene/sprite.js';
import { TextureAtlas } from '../../../src/scene/texture-atlas.js';
import { createApp } from '../../app.mjs';
import { jsdomSetup, jsdomTeardown } from '../../jsdom.mjs';

/**
 * Components that follow the scene's layer composition while they are enabled, through their
 * LayerMembership. When the composition is replaced, the subscriptions have to move to the new one,
 * otherwise onDisable is left holding event handles for the previous composition and can no longer
 * unsubscribe.
 *
 * Note the particlesystem component follows the same pattern, but its onEnable early-outs on the
 * null graphics device (disableParticleSystem), so it cannot be covered here.
 */
const LAYER_SUBSCRIBERS = ['render', 'model', 'gsplat', 'sprite', 'element', 'camera', 'light'];

// a layer that the components below list, but that is not in the default composition
const LAYERID_LATER = 1000;

const createMeshInstance = (app) => {
    return new MeshInstance(new Mesh(app.graphicsDevice), new StandardMaterial(), new GraphNode());
};

/**
 * Adds a component with something to render to an entity, and returns a function that tells whether
 * a layer has it.
 */
const LAYER_MEMBERS = {
    render: (app, entity, layers) => {
        entity.addComponent('render', { type: 'box', layers });
        return layer => layer.meshInstances.includes(entity.render.meshInstances[0]);
    },
    model: (app, entity, layers) => {
        entity.addComponent('model', { type: 'box', layers });
        return layer => layer.meshInstances.includes(entity.model.meshInstances[0]);
    },
    gsplat: (app, entity, layers) => {
        entity.addComponent('gsplat', { castShadows: true, layers });
        const placement = new GSplatPlacement(null, entity);
        entity.gsplat._placement = placement;
        entity.gsplat.addToLayers();
        return (layer) => {
            const isMember = layer.gsplatPlacements.includes(placement);
            expect(layer.gsplatShadowCasters.includes(placement)).to.equal(isMember);
            return isMember;
        };
    },
    'gsplat (not unified)': (app, entity, layers) => {
        entity.addComponent('gsplat', { unified: false, layers });
        const meshInstance = createMeshInstance(app);
        entity.gsplat.instance = { meshInstance, destroy: () => {} };
        return layer => layer.meshInstances.includes(meshInstance);
    },
    sprite: (app, entity, layers) => {
        const atlas = new TextureAtlas();
        atlas.frames = {
            0: { rect: new Vec4(0, 0, 4, 4), pivot: new Vec2(0.5, 0.5), border: new Vec4() }
        };
        atlas.texture = new Texture(app.graphicsDevice, { width: 4, height: 4 });
        entity.addComponent('sprite', { layers });
        entity.sprite.sprite = new Sprite(app.graphicsDevice, { atlas, frameKeys: ['0'] });
        return layer => layer.meshInstances.includes(entity.sprite._meshInstance);
    },
    element: (app, entity, layers) => {
        entity.addComponent('element', { type: 'image', layers });
        const meshInstance = entity.element._renderable.meshInstances[0];
        return layer => layer.meshInstances.includes(meshInstance);
    },
    particlesystem: (app, entity, layers) => {
        // the null graphics device cannot create an emitter, so stand in for it
        app.graphicsDevice.disableParticleSystem = false;
        entity.enabled = false;
        entity.addComponent('particlesystem', { layers });
        const meshInstance = createMeshInstance(app);
        entity.particlesystem.emitter = { meshInstance, colorMap: {}, destroy: () => {} };
        entity.enabled = true;
        return layer => layer.meshInstances.includes(meshInstance);
    },
    camera: (app, entity, layers) => {
        entity.addComponent('camera', { layers });
        return layer => layer.cameras.includes(entity.camera);
    },
    light: (app, entity, layers) => {
        entity.addComponent('light', { type: 'omni', layers });
        const light = entity.light.light;
        return (layer) => {
            const isMember = layer.hasLight(light);
            expect(light.layers.has(layer)).to.equal(isMember);
            return isMember;
        };
    }
};

/**
 * Creates a composition with new layers that have the IDs of those in another composition.
 * @param {LayerComposition} composition - The composition to recreate.
 * @returns {LayerComposition} The new composition.
 */
const recreateComposition = (composition) => {
    const layers = new Map();
    const newComposition = new LayerComposition();
    composition.layerList.forEach((layer, i) => {
        if (!layers.has(layer.id)) {
            layers.set(layer.id, new Layer({ id: layer.id, name: layer.name }));
        }
        if (composition.subLayerList[i]) {
            newComposition.pushTransparent(layers.get(layer.id));
        } else {
            newComposition.pushOpaque(layers.get(layer.id));
        }
    });
    return newComposition;
};

describe('Component layer composition changes', function () {
    let app;

    beforeEach(function () {
        jsdomSetup();
        app = createApp();
    });

    afterEach(function () {
        app?.destroy();
        app = null;
        jsdomTeardown();
    });

    LAYER_SUBSCRIBERS.forEach((type) => {
        describe(`${type} component`, function () {

            it('unsubscribes from the new composition when disabled', function () {
                const e = new Entity();
                app.root.addChild(e);
                e.addComponent(type);

                const oldComposition = app.scene.layers;
                const newComposition = new LayerComposition();
                app.scene.layers = newComposition;

                // the old composition is no longer of interest, the new one is
                expect(oldComposition.hasEvent('add')).to.equal(false);
                expect(oldComposition.hasEvent('remove')).to.equal(false);
                expect(newComposition.hasEvent('add')).to.equal(true);
                expect(newComposition.hasEvent('remove')).to.equal(true);

                e[type].enabled = false;

                expect(newComposition.hasEvent('add')).to.equal(false);
                expect(newComposition.hasEvent('remove')).to.equal(false);
            });

            it('unsubscribes from the new composition when the entity is destroyed', function () {
                const e = new Entity();
                app.root.addChild(e);
                e.addComponent(type);

                const newComposition = new LayerComposition();
                app.scene.layers = newComposition;

                e.destroy();

                expect(newComposition.hasEvent('add')).to.equal(false);
                expect(newComposition.hasEvent('remove')).to.equal(false);
            });

            it('unsubscribes from the latest composition after repeated reassignment', function () {
                const e = new Entity();
                app.root.addChild(e);
                e.addComponent(type);

                const compositions = [new LayerComposition(), new LayerComposition(), new LayerComposition()];
                compositions.forEach((composition) => {
                    app.scene.layers = composition;
                });

                e[type].enabled = false;

                compositions.forEach((composition) => {
                    expect(composition.hasEvent('add')).to.equal(false);
                    expect(composition.hasEvent('remove')).to.equal(false);
                });
            });

        });
    });

    Object.entries(LAYER_MEMBERS).forEach(([name, addMember]) => {
        describe(`${name} in layers`, function () {
            let entity, component, isIn;

            const getWorld = () => app.scene.layers.getLayerById(LAYERID_WORLD);

            beforeEach(function () {
                entity = new Entity();
                app.root.addChild(entity);
                isIn = addMember(app, entity, [LAYERID_WORLD, LAYERID_LATER]);
                component = entity[name.split(' ')[0]];

                expect(isIn(getWorld())).to.equal(true);
            });

            it('joins the layers of a new composition', function () {
                for (let i = 0; i < 2; i++) {
                    app.scene.layers = recreateComposition(app.scene.layers);
                    expect(isIn(getWorld())).to.equal(true);
                }

                component.enabled = false;
                expect(isIn(getWorld())).to.equal(false);
            });

            it('joins the layers of a new composition when enabled after it was set', function () {
                component.enabled = false;
                app.scene.layers = recreateComposition(app.scene.layers);
                expect(isIn(getWorld())).to.equal(false);

                component.enabled = true;
                expect(isIn(getWorld())).to.equal(true);
            });

            it('joins a layer added to the composition later', function () {
                const layer = new Layer({ id: LAYERID_LATER });
                const otherLayer = new Layer({ id: LAYERID_LATER + 1 });
                app.scene.layers.push(layer);
                app.scene.layers.push(otherLayer);

                expect(isIn(layer)).to.equal(true);
                expect(isIn(otherLayer)).to.equal(false);
            });

            it('joins a layer added to a new composition later', function () {
                app.scene.layers = recreateComposition(app.scene.layers);

                const layer = new Layer({ id: LAYERID_LATER });
                app.scene.layers.push(layer);

                expect(isIn(layer)).to.equal(true);
            });

            it('does not join a layer added while disabled, until enabled', function () {
                component.enabled = false;

                const layer = new Layer({ id: LAYERID_LATER });
                app.scene.layers.push(layer);
                expect(isIn(layer)).to.equal(false);

                component.enabled = true;
                expect(isIn(layer)).to.equal(true);
            });

            it('leaves a layer removed from the composition, and joins it again when it is back', function () {
                const world = getWorld();

                app.scene.layers.remove(world);
                expect(isIn(world)).to.equal(false);

                app.scene.layers.push(world);
                expect(isIn(world)).to.equal(true);
            });

            it('moves to the layers it is given', function () {
                const layer = new Layer({ id: LAYERID_LATER });
                app.scene.layers.push(layer);

                component.layers = [LAYERID_LATER];

                expect(isIn(getWorld())).to.equal(false);
                expect(isIn(layer)).to.equal(true);
            });
        });
    });

    describe('components with nothing to render', function () {

        const changeLayers = () => {
            app.scene.layers = recreateComposition(app.scene.layers);

            const world = app.scene.layers.getLayerById(LAYERID_WORLD);
            app.scene.layers.remove(world);
            app.scene.layers.push(world);
        };

        ['render', 'model', 'gsplat', 'sprite', 'element'].forEach((type) => {
            it(`does not throw for a ${type} component`, function () {
                const e = new Entity();
                app.root.addChild(e);
                e.addComponent(type, { layers: [LAYERID_WORLD] });

                expect(changeLayers).to.not.throw();
            });
        });
    });

    // the Editor overrides these to choose the layers of each mesh instance of its gizmos
    [['render', 'addToLayers'], ['model', 'addModelToLayers']].forEach(([type, method]) => {
        it(`calls an overridden ${method} of a ${type} component for a new composition`, function () {
            const e = new Entity();
            app.root.addChild(e);
            e.addComponent(type, { type: 'box' });

            let calls = 0;
            e[type][method] = () => {
                calls++;
            };
            app.scene.layers = recreateComposition(app.scene.layers);

            expect(calls).to.equal(1);
            const world = app.scene.layers.getLayerById(LAYERID_WORLD);
            expect(world.meshInstances.length).to.equal(0);
        });
    });
});
