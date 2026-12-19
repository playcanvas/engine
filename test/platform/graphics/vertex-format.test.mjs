import { expect } from 'chai';

import {
    SEMANTIC_COLOR, SEMANTIC_NORMAL, SEMANTIC_POSITION, SEMANTIC_TANGENT, SEMANTIC_TEXCOORD,
    SEMANTIC_TEXCOORD0, SEMANTIC_TEXCOORD1, SEMANTIC_TEXCOORD5, TYPE_FLOAT16, TYPE_FLOAT32, TYPE_INT8,
    TYPE_INT16, TYPE_UINT8
} from '../../../src/platform/graphics/constants.js';
import { VertexFormat } from '../../../src/platform/graphics/vertex-format.js';
import { createGraphicsDevice } from '../../device.mjs';

describe('VertexFormat', function () {

    /** @type {import('../../../src/platform/graphics/graphics-device.js').GraphicsDevice} */
    let device;

    beforeEach(function () {
        device = createGraphicsDevice({ width: 100, height: 100 });
    });

    afterEach(function () {
        device.destroy();
        device = null;
    });

    /**
     * @param {string[]} semantics - The semantics of the 2-component float elements to add after
     * the position.
     * @param {number} [vertexCount] - When given, builds a non-interleaved format.
     * @returns {VertexFormat} The format.
     */
    const createFormat = (semantics, vertexCount) => new VertexFormat(device, [
        { semantic: SEMANTIC_POSITION, components: 3, type: TYPE_FLOAT32 },
        ...semantics.map(semantic => ({ semantic, components: 2, type: TYPE_FLOAT32 }))
    ], vertexCount);

    describe('#hasUv', function () {

        it('reports only the texture coordinate sets present in the format', function () {
            const format = createFormat([SEMANTIC_TEXCOORD0, SEMANTIC_TEXCOORD5]);

            expect(format.hasUv(0)).to.equal(true);
            expect(format.hasUv(1)).to.equal(false);
            expect(format.hasUv(5)).to.equal(true);
            expect(format.hasUv(7)).to.equal(false);
        });

        it('reports no texture coordinate sets for a format without any', function () {
            const format = createFormat([]);

            for (let i = 0; i < 8; i++) {
                expect(format.hasUv(i)).to.equal(false);
            }
        });

        it('tracks all eight texture coordinate sets', function () {
            const semantics = [];
            for (let i = 0; i < 8; i++) {
                semantics.push(SEMANTIC_TEXCOORD + i);
            }
            const format = createFormat(semantics);

            for (let i = 0; i < 8; i++) {
                expect(format.hasUv(i)).to.equal(true);
            }
            expect(format.uvMask).to.equal(0xFF);
        });

        it('tracks texture coordinate sets in non-interleaved formats', function () {
            const format = createFormat([SEMANTIC_TEXCOORD1], 4);

            expect(format.hasUv(0)).to.equal(false);
            expect(format.hasUv(1)).to.equal(true);
        });

        it('does not mistake other semantics for texture coordinates', function () {
            const format = new VertexFormat(device, [
                { semantic: SEMANTIC_POSITION, components: 3, type: TYPE_FLOAT32 },
                { semantic: SEMANTIC_NORMAL, components: 3, type: TYPE_FLOAT32 },
                { semantic: SEMANTIC_TANGENT, components: 4, type: TYPE_FLOAT32 },
                { semantic: SEMANTIC_COLOR, components: 4, type: TYPE_UINT8, normalize: true }
            ]);

            expect(format.uvMask).to.equal(0);
            expect(format.hasColor).to.equal(true);
            expect(format.hasTangents).to.equal(true);
        });
    });

    describe('#shaderProcessingHashString', function () {

        /**
         * @param {object[]} elements - The descriptions of the elements added after the position.
         * @returns {string} The shader processing hash string of the format.
         */
        const shaderKey = elements => new VertexFormat(device, [
            { semantic: SEMANTIC_POSITION, components: 3, type: TYPE_FLOAT32 },
            ...elements
        ]).shaderProcessingHashString;

        const floatColor = { semantic: SEMANTIC_COLOR, components: 4, type: TYPE_FLOAT32 };
        const uv0 = { semantic: SEMANTIC_TEXCOORD0, components: 2, type: TYPE_FLOAT32 };

        it('is shared by formats whose elements are all received as floats', function () {
            const key = shaderKey([floatColor]);

            expect(shaderKey([{ semantic: SEMANTIC_COLOR, components: 4, type: TYPE_UINT8, normalize: true }])).to.equal(key);
            expect(shaderKey([floatColor, uv0])).to.equal(key);
            expect(shaderKey([])).to.equal(key);
            expect(shaderKey([{ semantic: SEMANTIC_COLOR, components: 4, type: TYPE_FLOAT16 }])).to.equal(key);
        });

        it('differs for elements converted from integers to floats, and by their sign', function () {
            const unsigned = shaderKey([{ semantic: SEMANTIC_COLOR, components: 4, type: TYPE_UINT8 }]);
            const signed = shaderKey([{ semantic: SEMANTIC_COLOR, components: 4, type: TYPE_INT8 }]);

            expect(unsigned).to.not.equal(shaderKey([floatColor]));
            expect(signed).to.not.equal(shaderKey([floatColor]));
            expect(signed).to.not.equal(unsigned);

            // the integer width and component count do not change the generated attributes
            expect(shaderKey([{ semantic: SEMANTIC_COLOR, components: 2, type: TYPE_INT16 }])).to.equal(signed);

            // while the attribute they apply to does
            expect(shaderKey([{ semantic: SEMANTIC_NORMAL, components: 4, type: TYPE_INT8 }])).to.not.equal(signed);
        });

        it('does not depend on the order of the elements', function () {
            const color = { semantic: SEMANTIC_COLOR, components: 4, type: TYPE_UINT8 };
            const normal = { semantic: SEMANTIC_NORMAL, components: 4, type: TYPE_INT8 };

            expect(shaderKey([color, normal, uv0])).to.equal(shaderKey([uv0, normal, color]));
        });

        it('uses the first element of a semantic listed more than once, as the shader processors do', function () {
            const unsignedColor = { semantic: SEMANTIC_COLOR, components: 4, type: TYPE_UINT8 };

            expect(shaderKey([floatColor, unsignedColor])).to.equal(shaderKey([floatColor]));
            expect(shaderKey([unsignedColor, floatColor])).to.equal(shaderKey([unsignedColor]));
        });

        it('ignores elements accessed as integers in the shader', function () {
            expect(shaderKey([{ semantic: SEMANTIC_COLOR, components: 4, type: TYPE_UINT8, asInt: true }]))
            .to.equal(shaderKey([floatColor]));
        });
    });
});
