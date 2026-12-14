import { expect } from 'chai';

import { UNIFORMTYPE_FLOAT, UNIFORMTYPE_VEC3, UNIFORMTYPE_VEC4 } from '../../../src/platform/graphics/constants.js';
import { MaterialProperty, convertColorToLinear } from '../../../src/scene/materials/material-property.js';
import { getMaterialLayout, getMaterialLayoutKey } from '../../../src/scene/materials/material-uniform-buffer-layout.js';
import { createApp } from '../../app.mjs';
import { jsdomSetup, jsdomTeardown } from '../../jsdom.mjs';

describe('MaterialUniformBufferLayout', function () {

    const noop = () => {};
    const diffuse = new MaterialProperty('diffuse', 'material_diffuse', UNIFORMTYPE_VEC3, convertColorToLinear);
    const roughness = new MaterialProperty('roughness', 'material_roughness', UNIFORMTYPE_FLOAT, noop);
    const tint = new MaterialProperty('tint', 'material_tint', UNIFORMTYPE_VEC4, noop);

    describe('getMaterialLayoutKey', function () {

        it('does not depend on the order of the properties', function () {
            expect(getMaterialLayoutKey([diffuse, roughness, tint])).to.equal(getMaterialLayoutKey([tint, diffuse, roughness]));
        });

        it('differs for a different set of properties', function () {
            expect(getMaterialLayoutKey([diffuse, roughness])).to.not.equal(getMaterialLayoutKey([diffuse, tint]));
            expect(getMaterialLayoutKey([diffuse])).to.not.equal(getMaterialLayoutKey([diffuse, roughness]));
        });

        it('includes the uniform type', function () {
            const asVec4 = new MaterialProperty('diffuse', 'material_diffuse', UNIFORMTYPE_VEC4, noop);
            expect(getMaterialLayoutKey([asVec4])).to.not.equal(getMaterialLayoutKey([diffuse]));
        });

    });

    describe('getMaterialLayout', function () {

        let app;

        beforeEach(function () {
            jsdomSetup();
            app = createApp();
        });

        afterEach(function () {
            app.destroy();
            jsdomTeardown();
        });

        it('shares one layout between the same properties in any order', function () {
            const device = app.graphicsDevice;
            const a = getMaterialLayout(device, [diffuse, roughness, tint]);
            const b = getMaterialLayout(device, [tint, roughness, diffuse]);
            expect(b).to.equal(a);
            expect(a.key).to.equal(getMaterialLayoutKey([diffuse, roughness, tint]));
        });

        it('fills the padding of each vec3 with a scalar whatever the key order', function () {
            // in key order the scalars would sit between the vec3s, padding the layout to 48 bytes
            const alpha = new MaterialProperty('alpha', 'material_alpha', UNIFORMTYPE_FLOAT, noop);
            const beta = new MaterialProperty('beta', 'material_beta', UNIFORMTYPE_VEC3, noop);
            const delta = new MaterialProperty('delta', 'material_delta', UNIFORMTYPE_VEC3, noop);
            const gamma = new MaterialProperty('gamma', 'material_gamma', UNIFORMTYPE_FLOAT, noop);
            const format = getMaterialLayout(app.graphicsDevice, [alpha, beta, delta, gamma]).uniformBufferFormat;
            expect(format.uniforms.map(uniform => uniform.name)).to.deep.equal(['material_beta', 'material_alpha', 'material_delta', 'material_gamma']);
            expect(format.byteSize).to.equal(32);
        });

        it('creates a different layout for a different set of properties', function () {
            const device = app.graphicsDevice;
            const a = getMaterialLayout(device, [diffuse]);
            const b = getMaterialLayout(device, [diffuse, roughness]);
            expect(b).to.not.equal(a);
            expect(b.uniformBufferFormat).to.not.equal(a.uniformBufferFormat);
        });

        it('packs the uniforms, whole rows first and each vec3 followed by a scalar, and describes a single-buffer bind group', function () {
            const device = app.graphicsDevice;
            const layout = getMaterialLayout(device, [tint, diffuse, roughness]);
            const format = layout.uniformBufferFormat;
            expect(format.uniforms.map(uniform => uniform.name)).to.deep.equal(['material_tint', 'material_diffuse', 'material_roughness']);
            expect(format.get('material_diffuse').offset).to.equal(4);
            expect(format.get('material_roughness').offset).to.equal(7);
            expect(format.byteSize).to.equal(32);
            expect(format.get('material_diffuse').type).to.equal(UNIFORMTYPE_VEC3);
            expect(layout.bindGroupFormat.uniformBufferFormats).to.have.lengthOf(1);
            expect(layout.bindGroupFormat.textureFormats).to.have.lengthOf(0);
        });

    });

});
