import { expect } from 'chai';

import { LIGHTTYPE_DIRECTIONAL, LIGHTTYPE_OMNI, LIGHTTYPE_SPOT } from '../../../src/scene/constants.js';
import { Light } from '../../../src/scene/light.js';
import { LightList } from '../../../src/scene/lighting/light-list.js';
import { createGraphicsDevice } from '../../device.mjs';

describe('LightList', function () {

    let device;
    let lights;

    const createLight = (type) => {
        const light = new Light(device, false);
        light.type = type;
        light.enabled = true;
        lights.push(light);
        return light;
    };

    const createList = (types, clustered = false) => {
        const list = new LightList();
        list.update(types.map(createLight), clustered);
        return list;
    };

    beforeEach(function () {
        device = createGraphicsDevice({ width: 1, height: 1 });
        lights = [];
    });

    afterEach(function () {
        lights.forEach(light => light.destroy());
        device.destroy();
    });

    describe('#hash', function () {

        // the light type is in the high bits of a light key, which a hash of the keys mixed into
        // its high bits only, so two spot lights and two omni lights hashed the same - and the
        // shaders of one layout were drawn with the view uniform buffer of the other
        it('differs for layouts that differ only in the types of their lights', function () {
            const spots = createList([LIGHTTYPE_DIRECTIONAL, LIGHTTYPE_DIRECTIONAL, LIGHTTYPE_SPOT, LIGHTTYPE_SPOT]);
            const omnis = createList([LIGHTTYPE_DIRECTIONAL, LIGHTTYPE_DIRECTIONAL, LIGHTTYPE_OMNI, LIGHTTYPE_OMNI]);

            expect(spots.key).to.not.equal(omnis.key);
            expect(spots.hash).to.not.equal(omnis.hash);
        });

        it('is the same for the same layout', function () {
            const a = createList([LIGHTTYPE_DIRECTIONAL, LIGHTTYPE_SPOT]);
            const b = createList([LIGHTTYPE_SPOT, LIGHTTYPE_DIRECTIONAL]);

            expect(a.key).to.equal(b.key);
            expect(a.hash).to.equal(b.hash);
        });

        it('is the same for a list without lights, whether updated or not', function () {
            const updated = createList([]);
            const clustered = createList([LIGHTTYPE_OMNI], true);

            expect(updated.key).to.equal('');
            expect(clustered.key).to.equal('');
            expect(updated.hash).to.equal(new LightList().hash);
            expect(clustered.hash).to.equal(new LightList().hash);
        });

        it('follows the layout when the lights change', function () {
            const list = createList([LIGHTTYPE_DIRECTIONAL, LIGHTTYPE_SPOT]);
            const hash = list.hash;

            lights[1].type = LIGHTTYPE_OMNI;
            list.update(lights, false);
            expect(list.hash).to.not.equal(hash);

            lights[1].type = LIGHTTYPE_SPOT;
            list.update(lights, false);
            expect(list.hash).to.equal(hash);
        });
    });
});
