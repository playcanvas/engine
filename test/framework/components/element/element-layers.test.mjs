import { readFileSync } from 'node:fs';

import { expect } from 'chai';

import { Entity } from '../../../../src/framework/entity.js';
import { Font } from '../../../../src/framework/font/font.js';
import { Texture } from '../../../../src/platform/graphics/texture.js';
import { LayerComposition } from '../../../../src/scene/composition/layer-composition.js';
import { LAYERID_UI, LAYERID_WORLD } from '../../../../src/scene/constants.js';
import { Layer } from '../../../../src/scene/layer.js';
import { createApp } from '../../../app.mjs';
import { jsdomSetup, jsdomTeardown } from '../../../jsdom.mjs';

const fontData = JSON.parse(readFileSync(new URL('../../../assets/fonts/roboto-regular.json', import.meta.url), 'utf8'));

describe('ElementComponent layers', function () {
    let app;
    let uiLayer;
    let worldLayer;

    beforeEach(function () {
        jsdomSetup();
        app = createApp();
        uiLayer = app.scene.layers.getLayerById(LAYERID_UI);
        worldLayer = app.scene.layers.getLayerById(LAYERID_WORLD);
    });

    afterEach(function () {
        app?.destroy();
        app = null;
        jsdomTeardown();
    });

    // Creates a bitmap font from the test font data. With two pages, the glyphs from 'n' to 'z'
    // move to the second page.
    const createFont = (pages = 1) => {
        const data = structuredClone(fontData);
        if (pages === 2) {
            data.info.maps.push({ width: 1024, height: 512 });
            for (const key in data.chars) {
                if (key >= 'n' && key <= 'z') {
                    data.chars[key].map = 1;
                }
            }
        }

        const textures = [];
        for (let i = 0; i < pages; i++) {
            textures.push(new Texture(app.graphicsDevice, { width: 4, height: 4 }));
        }
        return new Font(textures, data);
    };

    const createElement = (type, options = {}) => {
        const e = new Entity();
        const data = type === 'text' ? { font: createFont(), text: 'abc' } : { width: 10, height: 10 };
        e.addComponent('element', Object.assign({ type }, data, options));
        app.root.addChild(e);
        return e;
    };

    // the mesh instances of an element are attached to a node that is a child of its entity
    const meshInstancesIn = (layer, entity) => {
        return layer.meshInstances.filter(mi => mi.node?.parent === entity);
    };

    ['image', 'text'].forEach((type) => {

        describe(`${type} element`, function () {

            it('adds its mesh instances to its layers', function () {
                const e = createElement(type);
                expect(meshInstancesIn(uiLayer, e)).to.have.lengthOf(1);
                expect(meshInstancesIn(worldLayer, e)).to.have.lengthOf(0);
            });

            it('removes its mesh instances when the entity is disabled and adds them back when enabled', function () {
                const e = createElement(type);
                e.enabled = false;
                expect(meshInstancesIn(uiLayer, e)).to.have.lengthOf(0);

                e.enabled = true;
                expect(meshInstancesIn(uiLayer, e)).to.have.lengthOf(1);
            });

            it('removes its mesh instances when the component is disabled and adds them back when enabled', function () {
                const e = createElement(type);
                e.element.enabled = false;
                expect(meshInstancesIn(uiLayer, e)).to.have.lengthOf(0);

                e.element.enabled = true;
                expect(meshInstancesIn(uiLayer, e)).to.have.lengthOf(1);
            });

            it('does not add its mesh instances when created disabled', function () {
                const e = createElement(type, { enabled: false });
                expect(meshInstancesIn(uiLayer, e)).to.have.lengthOf(0);
            });

            it('moves its mesh instances when the layers change', function () {
                const e = createElement(type);
                e.element.layers = [LAYERID_WORLD];
                expect(meshInstancesIn(uiLayer, e)).to.have.lengthOf(0);
                expect(meshInstancesIn(worldLayer, e)).to.have.lengthOf(1);
            });

            it('adds its mesh instances to new layers only once enabled', function () {
                const e = createElement(type);
                e.element.enabled = false;
                e.element.layers = [LAYERID_WORLD];
                expect(meshInstancesIn(uiLayer, e)).to.have.lengthOf(0);
                expect(meshInstancesIn(worldLayer, e)).to.have.lengthOf(0);

                e.element.enabled = true;
                expect(meshInstancesIn(uiLayer, e)).to.have.lengthOf(0);
                expect(meshInstancesIn(worldLayer, e)).to.have.lengthOf(1);
            });

            it('adds its mesh instances to a layer added to the composition later', function () {
                const layer = new Layer({ name: 'Later' });
                const e = createElement(type, { layers: [layer.id] });
                expect(meshInstancesIn(layer, e)).to.have.lengthOf(0);

                app.scene.layers.push(layer);
                expect(meshInstancesIn(layer, e)).to.have.lengthOf(1);
            });

            it('removes its mesh instances from a layer removed from the composition', function () {
                const layer = new Layer({ name: 'Removed' });
                app.scene.layers.push(layer);
                const e = createElement(type, { layers: [layer.id] });
                expect(meshInstancesIn(layer, e)).to.have.lengthOf(1);

                app.scene.layers.remove(layer);
                expect(meshInstancesIn(layer, e)).to.have.lengthOf(0);
            });

            it('adds its mesh instances to the layers of a new composition', function () {
                const e = createElement(type);

                const composition = new LayerComposition('test');
                const layer = new Layer({ name: 'UI', id: LAYERID_UI });
                composition.push(layer);
                app.scene.layers = composition;
                expect(meshInstancesIn(layer, e)).to.have.lengthOf(1);

                // the element follows layers added to the new composition
                const later = new Layer({ name: 'Later' });
                e.element.layers = [LAYERID_UI, later.id];
                composition.push(later);
                expect(meshInstancesIn(later, e)).to.have.lengthOf(1);
            });

            it('removes its mesh instances when the component is removed', function () {
                const e = createElement(type);
                e.removeComponent('element');
                expect(meshInstancesIn(uiLayer, e)).to.have.lengthOf(0);
            });

            it('removes its mesh instances when the entity is destroyed', function () {
                const e = createElement(type);
                const before = uiLayer.meshInstances.length;
                e.destroy();
                expect(uiLayer.meshInstances.length).to.equal(before - 1);
            });

            it('removes its mesh instances from the layers when batched', function () {
                const group = app.batcher.addGroup('ui', true, 100);
                const e = createElement(type, { batchGroupId: group.id });
                app.batcher.generate();
                expect(meshInstancesIn(uiLayer, e)).to.have.lengthOf(0);
            });

            it('adds its mesh instances back when it leaves the batch group', function () {
                const group = app.batcher.addGroup('ui', true, 100);
                const e = createElement(type, { batchGroupId: group.id });
                app.batcher.generate();

                e.element.batchGroupId = -1;
                expect(meshInstancesIn(uiLayer, e)).to.have.lengthOf(1);
            });

            it('adds its mesh instances back when its batch group is removed', function () {
                const group = app.batcher.addGroup('ui', true, 100);
                const e = createElement(type, { batchGroupId: group.id });
                app.batcher.generate();

                app.batcher.removeGroup(group.id);
                expect(e.element.batchGroupId).to.equal(-1);
                expect(meshInstancesIn(uiLayer, e)).to.have.lengthOf(1);
            });

            it('keeps its mesh instances in the layers when it joins and leaves a batch group before batching', function () {
                const group = app.batcher.addGroup('ui', true, 100);
                const e = createElement(type);
                e.element.batchGroupId = group.id;
                e.element.batchGroupId = -1;
                expect(meshInstancesIn(uiLayer, e)).to.have.lengthOf(1);

                e.element.enabled = false;
                expect(meshInstancesIn(uiLayer, e)).to.have.lengthOf(0);
            });

            it('does not add its mesh instances back when the layers of a batched element change', function () {
                const group = app.batcher.addGroup('ui', true, 100);
                const e = createElement(type, { batchGroupId: group.id });
                app.batcher.generate();

                e.element.layers = [LAYERID_WORLD];
                expect(meshInstancesIn(uiLayer, e)).to.have.lengthOf(0);
                expect(meshInstancesIn(worldLayer, e)).to.have.lengthOf(0);
            });

            it('does not add its mesh instances back to a new composition when batched', function () {
                const group = app.batcher.addGroup('ui', true, 100);
                const e = createElement(type, { batchGroupId: group.id });
                app.batcher.generate();

                // setting the composition again re-adds the mesh instances of the other components
                const composition = app.scene.layers;
                app.scene.layers = composition;
                expect(meshInstancesIn(uiLayer, e)).to.have.lengthOf(0);

                // leaving the batch group afterwards adds them back once
                e.element.batchGroupId = -1;
                e.element.enabled = false;
                expect(meshInstancesIn(uiLayer, e)).to.have.lengthOf(0);
            });

            it('does not add its mesh instances back to a layer added to the composition when batched', function () {
                const group = app.batcher.addGroup('ui', true, 100);
                const layer = new Layer({ name: 'Later' });
                const e = createElement(type, { layers: [LAYERID_UI, layer.id], batchGroupId: group.id });
                app.batcher.generate();

                app.scene.layers.push(layer);
                expect(meshInstancesIn(layer, e)).to.have.lengthOf(0);
            });
        });
    });

    describe('type', function () {

        it('swaps the mesh instances in the layers when the type changes', function () {
            const e = createElement('image');
            const image = meshInstancesIn(uiLayer, e);
            expect(image).to.have.lengthOf(1);

            e.element.type = 'text';
            e.element.font = createFont();
            e.element.text = 'abc';
            const text = meshInstancesIn(uiLayer, e);
            expect(text).to.have.lengthOf(1);
            expect(text[0]).to.not.equal(image[0]);

            e.element.type = 'group';
            expect(meshInstancesIn(uiLayer, e)).to.have.lengthOf(0);

            e.element.type = 'image';
            expect(meshInstancesIn(uiLayer, e)).to.have.lengthOf(1);
        });

        it('does not add the mesh instances of a disabled element when the type changes', function () {
            const e = createElement('image');
            e.element.enabled = false;
            e.element.type = 'text';
            expect(meshInstancesIn(uiLayer, e)).to.have.lengthOf(0);
        });
    });

    describe('image mask', function () {

        it('adds and removes the unmask mesh instance', function () {
            const e = createElement('image');
            e.element.mask = true;
            expect(meshInstancesIn(uiLayer, e)).to.have.lengthOf(2);

            e.element.mask = false;
            expect(meshInstancesIn(uiLayer, e)).to.have.lengthOf(1);
        });

        it('does not add the unmask mesh instance of a disabled element', function () {
            const e = createElement('image');
            e.element.enabled = false;
            e.element.mask = true;
            expect(meshInstancesIn(uiLayer, e)).to.have.lengthOf(0);

            e.element.enabled = true;
            expect(meshInstancesIn(uiLayer, e)).to.have.lengthOf(2);
        });

        it('removes both mesh instances from the layers when batched', function () {
            const group = app.batcher.addGroup('ui', true, 100);
            const e = createElement('image', { mask: true, batchGroupId: group.id });
            app.batcher.generate();
            expect(meshInstancesIn(uiLayer, e)).to.have.lengthOf(0);
        });
    });

    describe('text', function () {

        it('replaces its mesh instance in the layers when the glyph count changes', function () {
            const e = createElement('text');
            const before = meshInstancesIn(uiLayer, e);

            e.element.text = 'abcdef';
            const after = meshInstancesIn(uiLayer, e);
            expect(after).to.have.lengthOf(1);
            expect(after[0]).to.not.equal(before[0]);
        });

        it('keeps its mesh instance in the layers when the glyph count does not change', function () {
            const e = createElement('text');
            const before = meshInstancesIn(uiLayer, e);

            e.element.text = 'xyz';
            expect(meshInstancesIn(uiLayer, e)).to.deep.equal(before);
        });

        it('adds a mesh instance for each font page with glyphs', function () {
            const e = createElement('text', { font: createFont(2), text: 'ab' });
            expect(meshInstancesIn(uiLayer, e)).to.have.lengthOf(1);

            e.element.text = 'abxy';
            expect(meshInstancesIn(uiLayer, e)).to.have.lengthOf(2);

            e.element.text = 'xy';
            expect(meshInstancesIn(uiLayer, e)).to.have.lengthOf(1);
        });

        it('does not add new mesh instances of a disabled element', function () {
            const e = createElement('text', { font: createFont(2), text: 'ab' });
            e.element.enabled = false;
            e.element.text = 'abxy';
            expect(meshInstancesIn(uiLayer, e)).to.have.lengthOf(0);

            e.element.enabled = true;
            expect(meshInstancesIn(uiLayer, e)).to.have.lengthOf(2);
        });

        it('keeps its mesh instances in the layers when the font changes to one with fewer pages', function () {
            const e = createElement('text', { font: createFont(2), text: 'ab' });
            expect(meshInstancesIn(uiLayer, e)).to.have.lengthOf(1);

            e.element.font = createFont(1);
            expect(meshInstancesIn(uiLayer, e)).to.have.lengthOf(1);
        });

        it('batches the mesh instances of every font page', function () {
            const group = app.batcher.addGroup('ui', true, 100);
            const e = createElement('text', { font: createFont(2), text: 'abxy', batchGroupId: group.id });
            app.batcher.generate();

            expect(meshInstancesIn(uiLayer, e)).to.have.lengthOf(0);
            const batched = app.batcher.getBatches(group.id).flatMap(batch => batch.origMeshInstances);
            expect(batched.filter(mi => mi.node.parent === e)).to.have.lengthOf(2);
        });
    });
});
