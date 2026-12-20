import { expect } from 'chai';

import {
    isNodeVisible, isNodeVisibleInHierarchy, setNodeVisible
} from '../../../../src/framework/anim/binder/node-visibility.js';
import { Entity } from '../../../../src/framework/entity.js';
import { GraphNode } from '../../../../src/scene/graph-node.js';
import { createApp } from '../../../app.mjs';
import { jsdomSetup, jsdomTeardown } from '../../../jsdom.mjs';

describe('node visibility', function () {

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

    // root > parent > child, each entity with a render component, the child also with a camera
    const createHierarchy = () => {
        const root = new Entity('root', app);
        const parent = new Entity('parent', app);
        const child = new Entity('child', app);
        root.addChild(parent);
        parent.addChild(child);
        [root, parent, child].forEach(entity => entity.addComponent('render', { type: 'box' }));
        child.addComponent('camera');
        app.root.addChild(root);
        return { root, parent, child };
    };

    it('nodes are visible by default', function () {
        const { child } = createHierarchy();

        expect(isNodeVisible(child)).to.equal(true);
        expect(isNodeVisibleInHierarchy(child)).to.equal(true);
    });

    it('hides the render components of the node and its descendants, not the entities', function () {
        const { root, parent, child } = createHierarchy();

        setNodeVisible(parent, false);

        expect(isNodeVisible(parent)).to.equal(false);
        expect(isNodeVisible(child)).to.equal(true);
        expect(isNodeVisibleInHierarchy(child)).to.equal(false);

        expect(root.render.enabled).to.equal(true);
        expect(parent.render.enabled).to.equal(false);
        expect(child.render.enabled).to.equal(false);

        expect(parent.enabled).to.equal(true);
        expect(child.enabled).to.equal(true);
        expect(child.camera.enabled).to.equal(true);
    });

    it('shows the descendants again, except those hidden themselves', function () {
        const { parent, child } = createHierarchy();
        const grandchild = new Entity('grandchild', app);
        grandchild.addComponent('render', { type: 'box' });
        child.addChild(grandchild);

        setNodeVisible(child, false);
        setNodeVisible(parent, false);
        setNodeVisible(parent, true);

        expect(parent.render.enabled).to.equal(true);
        expect(child.render.enabled).to.equal(false);
        expect(grandchild.render.enabled).to.equal(false);

        setNodeVisible(child, true);

        expect(child.render.enabled).to.equal(true);
        expect(grandchild.render.enabled).to.equal(true);
    });

    it('a node shown below a hidden ancestor stays hidden', function () {
        const { root, child } = createHierarchy();

        setNodeVisible(child, false);
        setNodeVisible(root, false);
        setNodeVisible(child, true);

        expect(child.render.enabled).to.equal(false);

        setNodeVisible(root, true);

        expect(child.render.enabled).to.equal(true);
    });

    it('keeps components disabled for other reasons disabled when shown', function () {
        const { parent, child } = createHierarchy();
        child.render.enabled = false;
        const light = new Entity('light', app);
        light.addComponent('light', { enabled: false });
        parent.addChild(light);

        setNodeVisible(parent, false);
        setNodeVisible(parent, true);

        expect(parent.render.enabled).to.equal(true);
        expect(child.render.enabled).to.equal(false);
        expect(light.light.enabled).to.equal(false);
    });

    it('hides and shows lights and gsplat components', function () {
        const { parent } = createHierarchy();
        parent.addComponent('light');
        parent.addComponent('gsplat');

        setNodeVisible(parent, false);

        expect(parent.light.enabled).to.equal(false);
        expect(parent.gsplat.enabled).to.equal(false);

        setNodeVisible(parent, true);

        expect(parent.light.enabled).to.equal(true);
        expect(parent.gsplat.enabled).to.equal(true);
    });

    it('does nothing when the flag does not change', function () {
        const { parent } = createHierarchy();

        setNodeVisible(parent, true);
        parent.render.enabled = false;
        setNodeVisible(parent, true);
        expect(parent.render.enabled).to.equal(false);

        parent.render.enabled = true;
        setNodeVisible(parent, false);
        parent.render.enabled = true;
        setNodeVisible(parent, false);
        expect(parent.render.enabled).to.equal(true);
    });

    it('supports graph nodes without components', function () {
        const node = new GraphNode('node');
        const entity = new Entity('entity', app);
        entity.addComponent('render', { type: 'box' });
        node.addChild(entity);

        setNodeVisible(node, false);
        expect(entity.render.enabled).to.equal(false);

        setNodeVisible(node, true);
        expect(entity.render.enabled).to.equal(true);
    });
});
