import { expect } from 'chai';
import sinon from 'sinon';

import { Debug } from '../../../src/core/debug.js';
import { StandardMaterial } from '../../../src/scene/materials/standard-material.js';

describe('Material', function () {

    describe('#depthBias', function () {

        afterEach(function () {
            sinon.restore();
        });

        it('stores the value, also a fraction', function () {
            sinon.stub(Debug, 'warnOnce');
            const material = new StandardMaterial();
            material.depthBias = -0.5;
            expect(material.depthBias).to.equal(-0.5);
            material.depthBias = -2;
            expect(material.depthBias).to.equal(-2);
        });

        it('warns about a fraction, which has little effect on WebGL and is dropped on WebGPU', function () {
            const warn = sinon.stub(Debug, 'warnOnce');
            const material = new StandardMaterial();
            material.depthBias = -0.1;
            expect(warn.calledOnce).to.equal(true);
            expect(warn.firstCall.args[0]).to.contain('whole number');
        });

        it('does not warn about a whole number', function () {
            const warn = sinon.stub(Debug, 'warnOnce');
            const material = new StandardMaterial();
            material.depthBias = -1;
            material.depthBias = 0;
            material.slopeDepthBias = -0.5;
            expect(warn.called).to.equal(false);
        });

    });

});
