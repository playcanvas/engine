import { expect } from 'chai';

import { Tags } from '../../src/core/tags.js';

describe('Tags', function () {
    for (const name of ['constructor', 'toString', 'hasOwnProperty', '__proto__']) {
        it(`supports ${name} throughout the tag lifecycle`, function () {
            const tags = new Tags();
            tags.add('ordinary');
            expect(tags.has(name)).to.equal(false);
            expect(tags.remove(name)).to.equal(false);
            expect(tags.list()).to.deep.equal(['ordinary']);

            expect(tags.add(name)).to.equal(true);
            expect(tags.add(name)).to.equal(false);
            expect(tags.has(name)).to.equal(true);
            expect(tags.has(['ordinary', name])).to.equal(true);
            expect(tags.remove(name)).to.equal(true);
            expect(tags.has(name)).to.equal(false);
            expect(tags.list()).to.deep.equal(['ordinary']);

            tags.clear();
            expect(tags.add(name)).to.equal(true);
            expect(tags.list()).to.deep.equal([name]);
            tags.clear();
            expect(tags.size).to.equal(0);
        });
    }
});
