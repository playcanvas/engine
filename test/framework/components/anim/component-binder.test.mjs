import { expect } from 'chai';

import { Color } from '../../../../src/core/math/color.js';
import { Quat } from '../../../../src/core/math/quat.js';
import { Vec2 } from '../../../../src/core/math/vec2.js';
import { Vec3 } from '../../../../src/core/math/vec3.js';
import { Vec4 } from '../../../../src/core/math/vec4.js';
import { AnimComponentBinder } from '../../../../src/framework/components/anim/component-binder.js';
import { GraphNode } from '../../../../src/scene/graph-node.js';

describe('AnimComponentBinder', function () {
    describe('#resolve', function () {
        const bind = (value) => {
            const entity = new GraphNode('root');
            entity.value = value;
            entity.getValue = () => entity.value;
            entity.setValue = (v) => {
                entity.value = v;
            };

            const binder = new AnimComponentBinder({ entity }, entity, 'layer', null, 0);
            return binder.resolve({ entityPath: ['root'], component: 'entity', propertyPath: ['value'] });
        };

        it('captures only the three initial components of a Vec3', function () {
            const position = new Vec3(1, 2, 3);
            const target = bind(position);
            position.set(4, 5, 6);

            expect(target.get()).to.deep.equal([1, 2, 3]);
        });

        it('captures the numeric components of other properties with getters and setters', function () {
            expect(bind(new Vec2(1, 2)).get()).to.deep.equal([1, 2]);
            expect(bind(new Vec4(1, 2, 3, 4)).get()).to.deep.equal([1, 2, 3, 4]);
            expect(bind(new Quat(0, 0, 0, 1)).get()).to.deep.equal([0, 0, 0, 1]);
            expect(bind(new Color(1, 0, 0, 0.5)).get()).to.deep.equal([1, 0, 0, 0.5]);
            expect(bind(2).get()).to.deep.equal([2]);
            expect(bind(false).get()).to.deep.equal([0]);
        });
    });
});
