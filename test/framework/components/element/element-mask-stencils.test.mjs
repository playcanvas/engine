import { readFileSync } from 'node:fs';

import { expect } from 'chai';

import { Entity } from '../../../../src/framework/entity.js';
import { Font } from '../../../../src/framework/font/font.js';
import {
    FUNC_ALWAYS, FUNC_EQUAL,
    STENCILOP_DECREMENT, STENCILOP_INCREMENT, STENCILOP_KEEP, STENCILOP_REPLACE
} from '../../../../src/platform/graphics/constants.js';
import { Texture } from '../../../../src/platform/graphics/texture.js';
import { createApp } from '../../../app.mjs';
import { jsdomSetup, jsdomTeardown } from '../../../jsdom.mjs';

const fontData = JSON.parse(readFileSync(new URL('../../../assets/fonts/roboto-regular.json', import.meta.url), 'utf8'));

const FUNCS = { [FUNC_ALWAYS]: 'ALWAYS', [FUNC_EQUAL]: 'EQUAL' };
const OPS = {
    [STENCILOP_KEEP]: 'KEEP',
    [STENCILOP_REPLACE]: 'REPLACE',
    [STENCILOP_INCREMENT]: 'INCREMENT',
    [STENCILOP_DECREMENT]: 'DECREMENT'
};

describe('ElementComponent mask stencils', function () {
    let app;
    let screen;

    beforeEach(function () {
        jsdomSetup();
        app = createApp();

        screen = new Entity('screen');
        screen.addComponent('screen', { screenSpace: true });
        app.root.addChild(screen);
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

    const createElement = (name, parent, data) => {
        const e = new Entity(name);
        const defaults = data.type === 'text' ? { font: createFont(), text: 'abc' } : { width: 10, height: 10 };
        e.addComponent('element', Object.assign(defaults, data));
        parent.addChild(e);
        return e;
    };

    const createMask = (name, parent) => createElement(name, parent, { type: 'image', mask: true });

    // masks are updated once before the next frame is rendered
    const updateMasks = () => app.fire('prerender');

    const describeStencil = (meshInstance) => {
        const describe = s => (s ? `${FUNCS[s.func]} ${s.ref} ${OPS[s.zpass]}` : 'none');
        const front = describe(meshInstance.stencilFront);
        expect(describe(meshInstance.stencilBack)).to.equal(front);
        return front;
    };

    // the stencil state of each mesh instance an element renders with, except a mask's unmask
    const stencilOf = (entity) => {
        const unmask = entity.element._image?._renderable.unmaskMeshInstance;
        return entity.element._renderable.meshInstances.filter(mi => mi !== unmask).map(describeStencil);
    };

    // the stencil state of the mesh instance that clears a mask after its children are rendered
    const unmaskStencilOf = (entity) => {
        const unmask = entity.element._image._renderable.unmaskMeshInstance;
        return unmask ? describeStencil(unmask) : null;
    };

    it('writes the stencil with a mask, and tests it with its children', function () {
        const mask = createMask('mask', screen);
        const image = createElement('image', mask, { type: 'image' });
        const text = createElement('text', mask, { type: 'text' });
        updateMasks();

        expect(stencilOf(mask)).to.deep.equal(['ALWAYS 1 REPLACE']);
        expect(unmaskStencilOf(mask)).to.equal('EQUAL 1 DECREMENT');
        expect(stencilOf(image)).to.deep.equal(['EQUAL 1 KEEP']);
        expect(stencilOf(text)).to.deep.equal(['EQUAL 1 KEEP']);

        expect(mask.element.maskedBy).to.equal(null);
        expect(image.element.maskedBy).to.equal(mask);
        expect(text.element.maskedBy).to.equal(mask);
    });

    it('masks descendants that are deeper in the hierarchy', function () {
        const mask = createMask('mask', screen);
        const group = createElement('group', mask, { type: 'group' });
        const image = createElement('image', group, { type: 'image' });
        updateMasks();

        expect(stencilOf(image)).to.deep.equal(['EQUAL 1 KEEP']);
        expect(group.element.maskedBy).to.equal(mask);
        expect(image.element.maskedBy).to.equal(mask);
    });

    it('does not set the stencil of elements outside masks', function () {
        createMask('mask', screen);
        const image = createElement('image', screen, { type: 'image' });
        const text = createElement('text', screen, { type: 'text' });
        updateMasks();

        expect(stencilOf(image)).to.deep.equal(['none']);
        expect(stencilOf(text)).to.deep.equal(['none']);
        expect(image.element.maskedBy).to.equal(null);
    });

    it('increments the stencil with a mask inside a mask', function () {
        const outer = createMask('outer', screen);
        const inner = createMask('inner', outer);
        const image = createElement('image', inner, { type: 'image' });
        const sibling = createElement('sibling', outer, { type: 'image' });
        updateMasks();

        expect(stencilOf(outer)).to.deep.equal(['ALWAYS 1 REPLACE']);
        expect(unmaskStencilOf(outer)).to.equal('EQUAL 1 DECREMENT');
        expect(stencilOf(inner)).to.deep.equal(['EQUAL 1 INCREMENT']);
        expect(unmaskStencilOf(inner)).to.equal('EQUAL 2 DECREMENT');
        expect(stencilOf(image)).to.deep.equal(['EQUAL 2 KEEP']);
        expect(stencilOf(sibling)).to.deep.equal(['EQUAL 1 KEEP']);

        expect(inner.element.maskedBy).to.equal(outer);
        expect(image.element.maskedBy).to.equal(inner);
        expect(sibling.element.maskedBy).to.equal(outer);
    });

    it('uses the same stencil values for sibling masks', function () {
        const first = createMask('first', screen);
        const second = createMask('second', screen);
        const a = createElement('a', first, { type: 'image' });
        const b = createElement('b', second, { type: 'image' });

        const outer = createMask('outer', screen);
        const innerA = createMask('innerA', outer);
        const innerB = createMask('innerB', outer);
        const c = createElement('c', innerB, { type: 'image' });
        updateMasks();

        expect(stencilOf(first)).to.deep.equal(['ALWAYS 1 REPLACE']);
        expect(stencilOf(second)).to.deep.equal(['ALWAYS 1 REPLACE']);
        expect(stencilOf(a)).to.deep.equal(['EQUAL 1 KEEP']);
        expect(stencilOf(b)).to.deep.equal(['EQUAL 1 KEEP']);

        expect(stencilOf(innerA)).to.deep.equal(['EQUAL 1 INCREMENT']);
        expect(stencilOf(innerB)).to.deep.equal(['EQUAL 1 INCREMENT']);
        expect(unmaskStencilOf(innerB)).to.equal('EQUAL 2 DECREMENT');
        expect(stencilOf(c)).to.deep.equal(['EQUAL 2 KEEP']);
    });

    it('starts masking when an element becomes a mask', function () {
        const parent = createElement('parent', screen, { type: 'image' });
        const image = createElement('image', parent, { type: 'image' });
        updateMasks();
        expect(stencilOf(image)).to.deep.equal(['none']);
        expect(unmaskStencilOf(parent)).to.equal(null);

        parent.element.mask = true;
        updateMasks();
        expect(stencilOf(parent)).to.deep.equal(['ALWAYS 1 REPLACE']);
        expect(unmaskStencilOf(parent)).to.equal('EQUAL 1 DECREMENT');
        expect(stencilOf(image)).to.deep.equal(['EQUAL 1 KEEP']);
        expect(image.element.maskedBy).to.equal(parent);
    });

    it('stops masking when a mask is turned off', function () {
        const mask = createMask('mask', screen);
        const image = createElement('image', mask, { type: 'image' });
        updateMasks();

        mask.element.mask = false;
        updateMasks();
        expect(stencilOf(mask)).to.deep.equal(['none']);
        expect(unmaskStencilOf(mask)).to.equal(null);
        expect(stencilOf(image)).to.deep.equal(['none']);
        expect(image.element.maskedBy).to.equal(null);
    });

    it('stops masking an element moved out of a mask', function () {
        const mask = createMask('mask', screen);
        const image = createElement('image', mask, { type: 'image' });
        updateMasks();

        image.reparent(screen);
        updateMasks();
        expect(stencilOf(image)).to.deep.equal(['none']);
        expect(image.element.maskedBy).to.equal(null);
    });

    it('masks an element moved into a mask', function () {
        const mask = createMask('mask', screen);
        const image = createElement('image', screen, { type: 'image' });
        updateMasks();

        image.reparent(mask);
        updateMasks();
        expect(stencilOf(image)).to.deep.equal(['EQUAL 1 KEEP']);
        expect(image.element.maskedBy).to.equal(mask);
    });

    it('masks a mask moved into another mask', function () {
        const outer = createMask('outer', screen);
        const inner = createMask('inner', screen);
        const image = createElement('image', inner, { type: 'image' });
        updateMasks();
        expect(stencilOf(inner)).to.deep.equal(['ALWAYS 1 REPLACE']);

        inner.reparent(outer);
        updateMasks();
        expect(stencilOf(inner)).to.deep.equal(['EQUAL 1 INCREMENT']);
        expect(unmaskStencilOf(inner)).to.equal('EQUAL 2 DECREMENT');
        expect(stencilOf(image)).to.deep.equal(['EQUAL 2 KEEP']);
    });

    it('keeps the stencil of text whose mesh instances are rebuilt', function () {
        const mask = createMask('mask', screen);
        const text = createElement('text', mask, { type: 'text', font: createFont(2), text: 'ab' });
        updateMasks();
        expect(stencilOf(text)).to.deep.equal(['EQUAL 1 KEEP']);

        // more glyphs on the first page, and the first glyphs on the second page
        text.element.text = 'abcdxy';
        expect(stencilOf(text)).to.deep.equal(['EQUAL 1 KEEP', 'EQUAL 1 KEEP']);
    });

    it('masks the new image or text of a masked element whose type changes', function () {
        const mask = createMask('mask', screen);
        const image = createElement('image', mask, { type: 'image' });
        const text = createElement('text', mask, { type: 'text' });
        updateMasks();

        image.element.type = 'text';
        image.element.font = text.element.font;
        image.element.text = 'xyz';
        text.element.type = 'image';
        updateMasks();

        expect(stencilOf(image)).to.deep.equal(['EQUAL 1 KEEP']);
        expect(stencilOf(text)).to.deep.equal(['EQUAL 1 KEEP']);
    });

    it('stops masking when a mask stops being an image', function () {
        const mask = createMask('mask', screen);
        const image = createElement('image', mask, { type: 'image' });
        updateMasks();

        mask.element.type = 'group';
        updateMasks();

        expect(stencilOf(image)).to.deep.equal(['none']);
        expect(image.element.maskedBy).to.equal(null);
    });

    it('sets the stencil of a mask before it is batched', function () {
        const group = app.batcher.addGroup('ui', true, 100);
        const mask = createElement('mask', screen, { type: 'image', mask: true, batchGroupId: group.id });
        const image = createElement('image', mask, { type: 'image', batchGroupId: group.id });

        // batched before the masks are updated for the next frame
        app.batcher.generate();

        expect(stencilOf(mask)).to.deep.equal(['ALWAYS 1 REPLACE']);
        expect(unmaskStencilOf(mask)).to.equal('EQUAL 1 DECREMENT');
        expect(stencilOf(image)).to.deep.equal(['EQUAL 1 KEEP']);
    });
});
