import { expect } from 'chai';
import { restore, stub } from 'sinon';

import { Preprocessor } from '../../src/core/preprocessor.js';

describe('Preprocessor', function () {

    afterEach(function () {
        restore();
    });

    const includes = new Map([
        ['inc1', `
            block1
            #ifdef FEATURE2
                nested
            #endif
        `],
        ['inc2', 'block2'],
        ['incLoop', 'inserted{i}\n']
    ]);

    const srcData = `
        
        #define LOOP_COUNT 3
        #define {COUNT} 2
        #define {STRING} hello
        #define FEATURE1
        #define FEATURE2
        #define AND1
        #define AND2
        #define OR1
        #define OR2

        #include "incLoop, LOOP_COUNT"

        #if (defined(AND1) && defined(AND2))
            ANDS1
        #endif

        #if (defined(UNDEFINED) && defined(AND2))
            ANDS2
        #endif

        #if (defined(OR1) || defined(OR2))
            ORS1
        #endif

        #if (defined(UNDEFINED) || defined(OR2))
            ORS2
        #endif

        #if (defined(UNDEFINED) || defined(UNDEFINED2) || defined(OR2))
            ORS3
        #endif

        #ifdef FEATURE1
            TEST1
            #include "inc1"
        #endif

        #if defined(FEATURE1)
            TEST2
        #endif

        #ifdef FEATURE1
            #if defined(FEATURE2)
                TEST3
            #endif
        #endif

        #ifndef UNKNOWN
            TEST4
        #endif

        #if defined (UNKNOWN)
            TEST5
            #include "inc2"
        #else
            TEST6
        #endif

        $// comment

        // TEST7

        /*
        TEST8
        */

        #ifdef UNKNOWN
            TEST9
        #elif FEATURE2
            TEST10
        #else
            TEST11
        #endif

        #undef FEATURE1
        #ifdef FEATURE1
            TEST12
        #endif

        #ifndef FEATURE1
            TEST13
        #endif

        #ifdef (UNKNOWN)
            #define TEST14  // this should not be defined
        #endif

        #define INDEX 3
        #if INDEX == 3
            CMP1
        #endif

        #if INDEX != 3
            CMP2
        #endif

        #if INDEX > 2
            CMP3
        #endif

        #define NAME hello
        #if NAME == hello
            CMP4
        #endif

        #if NAME != hello
            CMP5
        #endif

        // Test parentheses precedence
        #define A
        #define B
        #define C

        // Without parentheses, AND has higher precedence than OR
        #if defined(A) || defined(B) && defined(UNDEFINED)
            PREC1
        #endif

        // With parentheses, force OR to be evaluated first
        #if (defined(A) || defined(B)) && defined(UNDEFINED)
            PREC2
        #endif

        // Nested parentheses
        #if (defined(A) && (defined(B) || defined(UNDEFINED))) && defined(C)
            PREC3
        #endif

        // Complex expression with multiple parentheses
        #if (defined(A) || defined(UNDEFINED)) && (defined(B) || defined(UNDEFINED)) && defined(C)
            PREC4
        #endif

        // Parentheses with comparisons
        #if (INDEX > 2) && (INDEX < 4)
            PREC5
        #endif

        // Mixed defined() and comparisons with parentheses
        #if (defined(A) && INDEX == 3) || (defined(UNDEFINED) && INDEX > 10)
            PREC6
        #endif

        // Make sure defined() parentheses are not treated as precedence
        #if defined(A) && defined(B)
            PREC7
        #endif

        // Multiple levels of nesting
        #if ((defined(A) || defined(B)) && (defined(C) || defined(UNDEFINED))) || defined(UNDEFINED)
            PREC8
        #endif

       // Spaces in and around precedence parens
        #if ( ( defined(A) && INDEX == 3) ||  (  defined(UNDEFINED) && INDEX > 10  ) ) 
            PREC9
        #endif

        TESTINJECTION {COUNT}
        INJECTSTRING {STRING}(x)

        // Test numeric literals (standard C preprocessor behavior)
        #if 1
            NUM1
        #endif

        #if 0
            NUM2
        #endif

        #if 42
            NUM3
        #endif

        #if 0.0
            NUM4
        #endif

        #if 1 && defined(A)
            NUM5
        #endif

        #if 0 || defined(A)
            NUM6
        #endif

        // Edge cases: expressions starting with numbers should not be parsed as numeric literals
        // Note: numeric comparisons like "3 == 3" are not supported (COMPARISON regex requires
        // left operand to start with a letter), but we must ensure they don't incorrectly
        // evaluate to true due to parseFloat("3 == 3") returning 3
        #if 3 == 3
            EDGE1
        #endif

        #if 0 != 1
            EDGE2
        #endif

        #if 5 > 3
            EDGE3
        #endif
    `;

    it('returns false for MORPH_A', function () {
        expect(Preprocessor.run(srcData, includes).includes('MORPH_A')).to.equal(false);
    });

    it('returns false for MORPH_B', function () {
        expect(Preprocessor.run(srcData, includes).includes('MORPH_B')).to.equal(false);
    });

    it('returns true for $', function () {
        expect(Preprocessor.run(srcData, includes).includes('$')).to.equal(true);
    });

    it('returns true for TEST1', function () {
        expect(Preprocessor.run(srcData, includes).includes('TEST1')).to.equal(true);
    });

    it('returns true for TEST2', function () {
        expect(Preprocessor.run(srcData, includes).includes('TEST2')).to.equal(true);
    });

    it('returns true for TEST3', function () {
        expect(Preprocessor.run(srcData, includes).includes('TEST3')).to.equal(true);
    });

    it('returns true for TEST4', function () {
        expect(Preprocessor.run(srcData, includes).includes('TEST4')).to.equal(true);
    });

    it('returns false for TEST5', function () {
        expect(Preprocessor.run(srcData, includes).includes('TEST5')).to.equal(false);
    });

    it('returns true for TEST6', function () {
        expect(Preprocessor.run(srcData, includes).includes('TEST6')).to.equal(true);
    });

    it('returns false for TEST7', function () {
        expect(Preprocessor.run(srcData, includes).includes('TEST7')).to.equal(false);
    });

    it('returns false for TEST8', function () {
        expect(Preprocessor.run(srcData, includes).includes('TEST8')).to.equal(false);
    });

    it('returns false for TEST9', function () {
        expect(Preprocessor.run(srcData, includes).includes('TEST9')).to.equal(false);
    });

    it('returns true for TEST10', function () {
        expect(Preprocessor.run(srcData, includes).includes('TEST10')).to.equal(true);
    });

    it('returns false for TEST11', function () {
        expect(Preprocessor.run(srcData, includes).includes('TEST11')).to.equal(false);
    });

    it('returns false for TEST12', function () {
        expect(Preprocessor.run(srcData, includes).includes('TEST12')).to.equal(false);
    });

    it('returns true for TEST13', function () {
        expect(Preprocessor.run(srcData, includes).includes('TEST13')).to.equal(true);
    });

    it('returns false for TEST14', function () {
        expect(Preprocessor.run(srcData, includes).includes('TEST14')).to.equal(false);
    });

    it('returns true for INC1', function () {
        expect(Preprocessor.run(srcData, includes).includes('block1')).to.equal(true);
    });

    it('returns false for INC2', function () {
        expect(Preprocessor.run(srcData, includes).includes('block2')).to.equal(false);
    });

    it('returns true for nested', function () {
        expect(Preprocessor.run(srcData, includes).includes('nested')).to.equal(true);
    });

    it('returns true for CMP1', function () {
        expect(Preprocessor.run(srcData, includes).includes('CMP1')).to.equal(true);
    });

    it('returns false for CMP2', function () {
        expect(Preprocessor.run(srcData, includes).includes('CMP2')).to.equal(false);
    });

    it('returns true for CMP3', function () {
        expect(Preprocessor.run(srcData, includes).includes('CMP3')).to.equal(true);
    });

    it('returns true for CMP4', function () {
        expect(Preprocessor.run(srcData, includes).includes('CMP4')).to.equal(true);
    });

    it('returns false for CMP5', function () {
        expect(Preprocessor.run(srcData, includes).includes('CMP5')).to.equal(false);
    });

    it('returns false for any leftover hash symbols', function () {
        expect(Preprocessor.run(srcData, includes, { stripDefines: true }).includes('#')).to.equal(false);
    });

    it('returns true for working integer injection', function () {
        expect(Preprocessor.run(srcData, includes).includes('TESTINJECTION 2')).to.equal(true);
    });

    it('returns true for working string injection', function () {
        expect(Preprocessor.run(srcData, includes).includes('INJECTSTRING hello(x)')).to.equal(true);
    });

    it('returns true for loop injection', function () {
        expect(Preprocessor.run(srcData, includes).includes('inserted0')).to.equal(true);
        expect(Preprocessor.run(srcData, includes).includes('inserted1')).to.equal(true);
        expect(Preprocessor.run(srcData, includes).includes('inserted2')).to.equal(true);
        expect(Preprocessor.run(srcData, includes).includes('inserted3')).to.equal(false);
    });

    it('returns true for ANDS1', function () {
        expect(Preprocessor.run(srcData, includes).includes('ANDS1')).to.equal(true);
    });

    it('returns false for ANDS2', function () {
        expect(Preprocessor.run(srcData, includes).includes('ANDS2')).to.equal(false);
    });

    it('returns true for ORS1', function () {
        expect(Preprocessor.run(srcData, includes).includes('ORS1')).to.equal(true);
    });

    it('returns true for ORS2', function () {
        expect(Preprocessor.run(srcData, includes).includes('ORS2')).to.equal(true);
    });

    it('returns true for ORS3', function () {
        expect(Preprocessor.run(srcData, includes).includes('ORS3')).to.equal(true);
    });

    // Parentheses precedence tests
    it('returns true for PREC1 (without parentheses, A || B && UNDEFINED)', function () {
        expect(Preprocessor.run(srcData, includes).includes('PREC1')).to.equal(true);
    });

    it('returns false for PREC2 (with parentheses, (A || B) && UNDEFINED)', function () {
        expect(Preprocessor.run(srcData, includes).includes('PREC2')).to.equal(false);
    });

    it('returns true for PREC3 (nested parentheses)', function () {
        expect(Preprocessor.run(srcData, includes).includes('PREC3')).to.equal(true);
    });

    it('returns true for PREC4 (complex expression with parentheses)', function () {
        expect(Preprocessor.run(srcData, includes).includes('PREC4')).to.equal(true);
    });

    it('returns true for PREC5 (parentheses with comparisons)', function () {
        expect(Preprocessor.run(srcData, includes).includes('PREC5')).to.equal(true);
    });

    it('returns true for PREC6 (mixed defined and comparisons)', function () {
        expect(Preprocessor.run(srcData, includes).includes('PREC6')).to.equal(true);
    });

    it('returns true for PREC7 (defined() parentheses not treated as precedence)', function () {
        expect(Preprocessor.run(srcData, includes).includes('PREC7')).to.equal(true);
    });

    it('returns true for PREC8 (multiple levels of nesting)', function () {
        expect(Preprocessor.run(srcData, includes).includes('PREC8')).to.equal(true);
    });

    it('returns true for PREC9 (spaces inside precedence parens)', function () {
        expect(Preprocessor.run(srcData, includes).includes('PREC9')).to.equal(true);
    });

    const groupedConditions = [
        ['(A) && (B)', ['A', 'B'], true],
        ['(A) && (B)', ['A'], false],
        ['(A && B) || (C && D)', ['A', 'B'], true],
        ['(A && B) || (C && D)', ['C', 'D'], true],
        ['(defined(A) || defined(B)) && (defined(C) || defined(D))', ['A'], false],
        ['(defined(A) || defined(B)) && (defined(C) || defined(D))', ['B', 'D'], true],
        ['!(defined(A) || defined(B))', [], true],
        ['! (defined(A) || defined(B))', ['A'], false],
        ['(A) || !(B && C)', ['A', 'B', 'C'], true],
        ['(A) || !(B && C)', ['B', 'C'], false]
    ];

    groupedConditions.forEach(([condition, names, expected]) => {
        it(`evaluates grouped condition ${condition} with defines ${names.join(',')}`, function () {
            const prefix = names.map(name => `#define ${name}`).join('\n');
            const source = `${prefix}\n#if ${condition}\nkept\n#else\nrejected\n#endif`;
            const result = Preprocessor.run(source);
            expect(result.includes('kept')).to.equal(expected);
            expect(result.includes('rejected')).to.equal(!expected);
        });
    });

    it('evaluates nested sibling comparison groups in an elif', function () {
        const source = `
            #define A 1
            #define B 0
            #define C 0
            #define D 2
            #if false
                rejected
            #elif ((A == 1) || (B == 2)) && ((C == 1) || (D == 2))
                kept
            #else
                rejected
            #endif
        `;
        const result = Preprocessor.run(source);
        expect(result.includes('kept')).to.equal(true);
        expect(result.includes('rejected')).to.equal(false);
    });

    // Numeric literal tests
    it('returns true for NUM1 (#if 1 is truthy)', function () {
        expect(Preprocessor.run(srcData, includes).includes('NUM1')).to.equal(true);
    });

    it('returns false for NUM2 (#if 0 is falsy)', function () {
        expect(Preprocessor.run(srcData, includes).includes('NUM2')).to.equal(false);
    });

    it('returns true for NUM3 (#if 42 non-zero is truthy)', function () {
        expect(Preprocessor.run(srcData, includes).includes('NUM3')).to.equal(true);
    });

    it('returns false for NUM4 (#if 0.0 is falsy)', function () {
        expect(Preprocessor.run(srcData, includes).includes('NUM4')).to.equal(false);
    });

    it('returns true for NUM5 (#if 1 && defined(A))', function () {
        expect(Preprocessor.run(srcData, includes).includes('NUM5')).to.equal(true);
    });

    it('returns true for NUM6 (#if 0 || defined(A))', function () {
        expect(Preprocessor.run(srcData, includes).includes('NUM6')).to.equal(true);
    });

    // Edge case tests: expressions starting with numbers must not be parsed as numeric literals
    // These are unsupported expressions, but should evaluate to false rather than incorrectly true
    it('returns false for EDGE1 (#if 3 == 3 is unsupported, must not parse "3" as truthy)', function () {
        expect(Preprocessor.run(srcData, includes).includes('EDGE1')).to.equal(false);
    });

    it('returns false for EDGE2 (#if 0 != 1 is unsupported, must not parse "0" as falsy for wrong reason)', function () {
        expect(Preprocessor.run(srcData, includes).includes('EDGE2')).to.equal(false);
    });

    it('returns false for EDGE3 (#if 5 > 3 is unsupported, must not parse "5" as truthy)', function () {
        expect(Preprocessor.run(srcData, includes).includes('EDGE3')).to.equal(false);
    });

    // The words left of a source, with its defines stripped
    const words = (source, includes) => Preprocessor.run(source, new Map(includes), { stripDefines: true }).split(/\s+/).filter(Boolean).join(' ');

    it('processes an include ending with a directive without a new line', function () {
        expect(words('#include "a"\nafter\n#endif\nend', [['a', 'before\n#ifdef MISSING']])).to.equal('before end');
        expect(words('#define B\n#ifdef B\n#include "a"\nafter', [['a', 'inside\n#endif']])).to.equal('inside after');
        expect(words('#include "a"\n#ifdef C\nyes\n#endif', [['a', '#define C']])).to.equal('yes');
    });

    it('keeps the rest of the line of an include', function () {
        expect(words('one #include "a" three\nfour', [['a', 'two']])).to.equal('one two three four');
    });

    it('processes nested includes, and returns to the line after each', function () {
        const includes = [['a', 'a1\n#include "b"\na2\n'], ['b', 'b1\n#include "c"\nb2'], ['c', 'c1']];
        expect(words('start\n#include "a"\nmiddle\n#include "b"\nend', includes)).to.equal('start a1 b1 c1 b2 a2 middle b1 c1 b2 end');
    });

    it('processes a repeated include ending with a directive without a new line', function () {
        expect(words('#define COUNT 2\n#include "a, COUNT"\nend', [['a', '#ifdef COUNT\nx{i}\n#endif']])).to.equal('x0 x1 end');
    });

    it('ignores the directives of a removed block', function () {
        const source = `
            #ifdef MISSING
                #define INNER
                #include "unknown"
                #ifndef MISSING
                    a
                #else
                    b
                #endif
            #elif !defined(INNER)
                c
                #if defined(MISSING)
                    d
                #elif 1
                    e
                #else
                    f
                #endif
            #else
                g
            #endif
        `;
        expect(words(source)).to.equal('c e');
    });

    it('ignores mistakes inside of a removed block', function () {
        expect(words('#ifdef MISSING\n#if A + B\n#endif\n#include a\n#define\n#endif\nend')).to.equal('end');
    });

    it('removes all branches of the blocks inside of a removed block', function () {
        const source = `
            #ifdef MISSING
                #if 1
                    a
                #elif 1
                    b
                #else
                    c
                #endif
                d
            #else
                e
            #endif
            f
        `;
        expect(words(source)).to.equal('e f');
    });

    it('processes an include with carriage returns', function () {
        const include = '#define A 2\r\n#if A == 2\r\nx[A]\r\n#else\r\ny\r\n#endif\r\nz\r\n';
        expect(words('#include "a"\nend', [['a', include]])).to.equal('x[2] z end');
    });

    it('processes a directive on the last line', function () {
        expect(words('#ifdef A\na\n#else\nb\n#endif')).to.equal('b');
        expect(words('a\n#define B')).to.equal('a');
    });

    it('fails on a condition on the last line', function () {
        stub(console, 'error');
        expect(Preprocessor.run('text\n#ifdef A')).to.equal(null);
        expect(Preprocessor.run('text\n#if')).to.equal(null);
    });

    it('fails on a missing condition', function () {
        stub(console, 'error');
        expect(Preprocessor.run('#if\na\n#else\nb\n#endif')).to.equal(null);
        expect(Preprocessor.run('#if 0\na\n#elif\nb\n#endif')).to.equal(null);
    });

    it('fails on an unsupported condition each time', function () {
        stub(console, 'error');
        for (let i = 0; i < 3; i++) {
            expect(Preprocessor.run('#ifndef A\n#if B + C\na\n#else\nb\n#endif\n#endif')).to.equal(null);
        }
    });

    it('supports a condition directly following the keyword', function () {
        expect(words('#define B\n#if(A)\na\n#elif(B)\nb\n#endif')).to.equal('b');
        expect(words('#if!defined(A)\na\n#endif\n#if A\nb\n#elif!defined(B)\nc\n#endif')).to.equal('a c');
    });

    it('supports all behaviors of an extension', function () {
        const check = behavior => words(`#extension GL_A : ${behavior}\n#ifdef GL_A\non\n#else\noff\n#endif`);
        expect(check('enable')).to.equal('#extension GL_A : enable on');
        expect(check('require')).to.equal('#extension GL_A : require on');
        expect(check('warn')).to.equal('#extension GL_A : warn on');
        expect(check('disable')).to.equal('#extension GL_A : disable off');
        expect(words('#extension GL_A : enable\n#extension GL_A : disable\n#ifdef GL_A\non\n#endif\nend')).to.equal('#extension GL_A : enable #extension GL_A : disable end');
    });

    it('processes the directives between two extensions', function () {
        const includes = [['a', '#extension all : disable']];
        expect(words('#include "a"\n#ifdef A\na\n#endif\n#extension GL_A : enable\nend', includes)).to.equal('#extension all : disable #extension GL_A : enable end');
    });

    it('fails on an extension without a behavior', function () {
        stub(console, 'error');
        expect(Preprocessor.run('#extension GL_A\n#extension GL_B : enable\n')).to.equal(null);
    });

    it('processes an include with its count on another line', function () {
        const includes = [['a', 'a{i}\n'], ['b', 'b #include "a,\n COUNT"']];
        expect(words('#define COUNT 2\n#include "a,\n COUNT"\nend', includes)).to.equal('a0 a1 end');
        expect(words('#define COUNT 2\n#include "b, COUNT"\nend', includes)).to.equal('b a0 a1 b a0 a1 end');
    });

    it('works in browsers without String#replaceAll', function () {
        stub(String.prototype, 'replaceAll').throws();
        expect(words('#define COUNT 2\n#include "a"', [['a', 'weight[COUNT]\r\nend']])).to.equal('weight[2] end');
    });

    it('fails on an include without a name', function () {
        stub(console, 'error');
        expect(Preprocessor.run('text\n#include a\n#include "b"\n', new Map([['b', 'text']]))).to.equal(null);
    });

    it('leaves the uses of # it does not handle', function () {
        expect(Preprocessor.run('#version 300 es\n#define A\n#pragma B\n#ifdef A\n#line 1\n#endif\n')).to.equal('#version 300 es\n#define A\n#pragma B\n#line 1\n');
    });

    it('is not affected by an earlier source it failed to process', function () {
        stub(console, 'error');
        expect(Preprocessor.run('#include "missing"\n#define B\n#define C\n')).to.equal(null);
        expect(words('#ifdef A\nremoved\n#endif\nkept')).to.equal('kept');
    });
});
