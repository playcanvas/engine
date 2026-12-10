import { expect } from 'chai';
import sinon from 'sinon';

import { Debug } from '../../../src/core/debug.js';
import { NullGraphicsDevice } from '../../../src/platform/graphics/null/null-graphics-device.js';
import { Shader } from '../../../src/platform/graphics/shader.js';
import { setProgramLibrary } from '../../../src/scene/shader-lib/get-program-library.js';
import { ProgramLibrary } from '../../../src/scene/shader-lib/program-library.js';
import { ShaderUtils } from '../../../src/scene/shader-lib/shader-utils.js';

// The null device never compiles shaders, so it does not process their source, and needs no shader
// chunks, neither its own platform chunks nor those of the engine.
describe('NullGraphicsDevice shaders', function () {

    /** @type {NullGraphicsDevice} */
    let device;

    beforeEach(function () {
        device = new NullGraphicsDevice();
        setProgramLibrary(device, new ProgramLibrary(device));
    });

    afterEach(function () {
        sinon.restore();
        device.destroy();
    });

    it('does not process shaders, and has no platform chunks', function () {
        expect(device.processShaders).to.equal(false);
        expect(device.platformChunksGLSL).to.equal(null);
        expect(device.platformChunksWGSL).to.equal(null);
    });

    it('creates a shader without resolving its includes', function () {
        const assert = sinon.spy(Debug, 'assert');
        const vshader = '#include "missingVS"\nvoid main(void) {}';

        const shader = new Shader(device, { name: 'Test', vshader, fshader: 'void main(void) {}' });

        expect(shader.failed).to.equal(false);
        expect(shader.impl).to.not.equal(undefined);
        expect(shader.definition.vshader).to.equal(vshader);
        expect(assert.calledWithMatch(false)).to.equal(false);
    });

    it('creates a shader from chunks that are not installed', function () {
        const assert = sinon.spy(Debug, 'assert');

        const shader = ShaderUtils.createShader(device, {
            uniqueName: 'TestShader',
            vertexChunk: 'missingVS',
            fragmentChunk: 'missingPS'
        });

        expect(shader.failed).to.equal(false);
        expect(ShaderUtils.createShader(device, { uniqueName: 'TestShader' })).to.equal(shader);
        expect(assert.calledWithMatch(false)).to.equal(false);
    });
});
