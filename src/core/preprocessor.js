import { Debug } from './debug.js';

// id for debug tracing
const TRACEID = 'Preprocessor';

// accepted keywords by their first letter, the longer ones before those they start with
const KEYWORDS = {
    i: ['ifdef', 'ifndef', 'if', 'include'],
    e: ['endif', 'else', 'elif', 'extension'],
    d: ['define'],
    u: ['undef']
};

// #extension IDENTIFIER : BEHAVIOR
const EXTENSION = /extension[ \t]+([\w-]+)[ \t]*:[ \t]*(enable|require|warn|disable)/y;

// identifier in form of IDENTIFIER or {IDENTIFIER}
const IDENTIFIER = /\{?[\w-]+\}?/;

// [!]defined(EXPRESSION)
const DEFINED = /(!|\s)?defined\(([\w-]+)\)/;

// Matches all defined(...) patterns for parentheses check
const DEFINED_PARENS = /!?defined\s*\([^)]*\)/g;

// Matches defined or !defined at the end of a string (for parentheses detection)
const DEFINED_BEFORE_PAREN = /!?defined\s*$/;

// Matches comparison operators like ==, !=, <, <=, >, >=
const COMPARISON = /([a-z_]\w*)\s*(==|!=|<|<=|>|>=)\s*([\w"']+)/i;

// currently unsupported characters in the expression: + -
const INVALID = /[+\-]/;

// #include "identifier" or optional second identifier #include "identifier1, identifier2"
// Matches only up to the closing quote of the include directive
const INCLUDE = /include[ \t]+"([\w-]+)(?:\s*,\s*([\w-]+))?"/y;

// loop index to replace, in the format {i}
const LOOP_INDEX = /\{i\}/g;

// matches color attachments, for example: pcFragColor1
const FRAGCOLOR = /(pcFragColor[1-8])\b/g;

// matches a single name, as in #ifdef SOMEDEFINE
const NAME = /^[a-z_]\w*$/i;

// matches a pure numeric literal (integer or decimal, no sign since - is blocked by INVALID)
const NUMERIC_LITERAL = /^\d+(?:\.\d+)?$/;

// the blocks inside of a removed block, which are removed with it
const REMOVED_BLOCK = { anyKeep: true, parentKeep: false };

/**
 * Returns the keyword at a position of the source.
 *
 * @param {string} source - The source code.
 * @param {number} position - The position.
 * @returns {string|undefined} The keyword, or undefined if there is none.
 */
const getKeyword = (source, position) => {
    const keywords = KEYWORDS[source[position]];
    if (keywords) {
        for (let i = 0; i < keywords.length; i++) {
            if (source.startsWith(keywords[i], position)) {
                return keywords[i];
            }
        }
    }
    return undefined;
};

const isBlank = character => character === ' ' || character === '\t';

/**
 * Pure static class implementing subset of C-style preprocessor.
 * inspired by: https://github.com/dcodeIO/Preprocessor.js
 */
class Preprocessor {
    static sourceName;

    /**
     * Run c-like preprocessor on the source code, and resolves the code based on the defines and ifdefs
     *
     * @param {string} source - The source code to work on.
     * @param {Map<string, string>} [includes] - A map containing key-value pairs of include names
     * and their content. These are used for resolving #include directives in the source.
     * @param {object} [options] - Optional parameters.
     * @param {boolean} [options.stripUnusedColorAttachments] - If true, strips unused color attachments.
     * @param {boolean} [options.stripDefines] - If true, strips all defines from the source.
     * @param {string} [options.sourceName] - The name of the source file.
     * @returns {string|null} Returns preprocessed source code, or null in case of error.
     */
    static run(source, includes = new Map(), options = {}) {

        Preprocessor.sourceName = options.sourceName;

        // strips comments, handles // and many cases of /*
        source = this.stripComments(source);

        // right trim each line
        source = source.split(/\r?\n/)
        .map(line => line.trimEnd())
        .join('\n');

        // extracted defines
        const defines = new Map();

        // extracted defines with name in {} which are to be replaced with their values
        const injectDefines = new Map();

        // preprocess defines / ifdefs ..
        source = this._preprocess(source, defines, injectDefines, includes, options.stripDefines);
        if (source === null) return null;

        // extract defines that evaluate to an integer number
        const intDefines = new Map();
        defines.forEach((value, key) => {
            if (Number.isInteger(parseFloat(value)) && !value.includes('.')) {
                intDefines.set(key, value);
            }
        });

        // strip comments again after the includes have been resolved
        source = this.stripComments(source);

        // inject defines before the passes that inspect the source, so that they see the substituted
        // values and not the {NAME} placeholders - stripUnusedColorAttachments for example looks for
        // pcFragColorX with a literal index
        source = this.injectDefines(source, injectDefines);

        source = this.stripUnusedColorAttachments(source, options);

        // remove empty lines
        source = this.RemoveEmptyLines(source);

        // process array sizes
        source = this.processArraySize(source, intDefines);

        return source;
    }

    static stripUnusedColorAttachments(source, options) {

        if (options.stripUnusedColorAttachments) {

            // find out how many times pcFragColorX is used (see gles3.js)
            const counts = new Map();
            const matches = source.match(FRAGCOLOR);
            matches?.forEach((match) => {
                const index = parseInt(match.charAt(match.length - 1), 10);
                counts.set(index, (counts.get(index) ?? 0) + 1);
            });

            // if there's any attachment used only one time (only as a declaration, without actual use)
            const anySingleUse = Array.from(counts.values()).some(count => count === 1);
            if (anySingleUse) {

                // remove all lines that contains pcFragColorX with single usage
                const lines = source.split('\n');
                const keepLines = [];
                for (let i = 0; i < lines.length; i++) {
                    const match = lines[i].match(FRAGCOLOR);
                    if (match) {
                        const index = parseInt(match[0].charAt(match[0].length - 1), 10);
                        if (index > 0 && counts.get(index) === 1) {
                            continue;
                        }
                    }
                    keepLines.push(lines[i]);
                }

                source = keepLines.join('\n');
            }
        }

        return source;
    }

    static stripComments(source) {

        // release builds strip the comments of the shader chunks, so there is usually nothing to do
        if (!source.includes('//') && !source.includes('/*')) {
            return source;
        }
        return source.replace(/\/\*[\s\S]*?\*\/|([^\\:]|^)\/\/.*$/gm, '$1');
    }

    static processArraySize(source, intDefines) {

        if (source !== null) {
            // replace lines containing "[intDefine]" with their values, so that we know the array size for WebGPU uniform buffer
            // example: weight[SAMPLES] => float weight[11] in case there was a "define SAMPLES 11" in the source code
            intDefines.forEach((value, key) => {
                source = source.replace(new RegExp(`\\[${key}\\]`, 'g'), `[${value}]`);
            });
        }

        return source;
    }

    static injectDefines(source, injectDefines) {

        if (source !== null && injectDefines.size > 0) {

            // replace all instances of the injected defines with the value itself
            injectDefines.forEach((value, key) => {

                // most of the defines are only used by code which was removed by now
                let index = source.indexOf(key);
                if (index < 0) {
                    return;
                }

                const regex = new RegExp(key, 'g');
                let output = '';
                let start = 0;
                while (index >= 0) {

                    // the line it is on
                    const lineStart = source.lastIndexOf('\n', index) + 1;
                    let lineEnd = source.indexOf('\n', index);
                    if (lineEnd < 0) lineEnd = source.length;
                    const line = source.substring(lineStart, lineEnd);

                    // replace them on lines that do not contain a preprocessor directive (the define itself for example)
                    output += source.substring(start, lineStart) + (line.includes('#') ? line : line.replace(regex, value));

                    start = lineEnd;
                    index = source.indexOf(key, lineEnd);
                }
                source = output + source.substring(start);
            });
        }

        return source;
    }

    static RemoveEmptyLines(source) {

        if (source !== null) {
            source = source.split(/\r?\n/)

            // convert lines with only white space into empty string
            .map(line => (line.trim() === '' ? '' : line))
            .join('\n');

            // remove more than 1 consecutive empty lines
            source = source.replace(/(\n\n){3,}/g, '\n\n');
        }

        return source;
    }

    /**
     * Process source code, and resolves the code based on the defines and ifdefs.
     *
     * The source is read once from the start to the end, and what is kept of it is appended to the
     * output. Directives are not cut out of it, as that would copy all of it for each of them.
     *
     * @param {string} source - The source code to work on.
     * @param {Map<string, string>} defines - Supplied defines which are used in addition to those
     * defined in the source code. Maps a define name to its value. Note that the map is modified
     * by the function.
     * @param {Map<string, string>} injectDefines - An object to collect defines that are to be
     * replaced with their values.
     * @param {Map<string, string>} [includes] - An object containing key-value pairs of include names and their
     * content.
     * @param {boolean} [stripDefines] - If true, strips all defines from the source.
     * @returns {string|null} Returns preprocessed source code, or null if failed.
     */
    static _preprocess(source, defines = new Map(), injectDefines, includes, stripDefines) {

        const originalSource = source;

        // the processed code
        let output = '';

        // position in the source, everything before it was already copied to the output or dropped
        let position = 0;

        // position in the source to look for the next directive from
        let cursor = 0;

        // stack, storing info about ifdef blocks
        const stack = [];

        // true if we are inside if-blocks that are all accepted
        let keep = true;

        // true if the function encounter a problem
        let error = false;

        while (!error) {

            const hash = source.indexOf('#', cursor);
            if (hash < 0) {

                // the code after the last directive
                if (keep) output += source.substring(position);
                break;
            }

            const keyword = getKeyword(source, hash + 1);
            if (keyword === undefined) {

                // not a directive handled here, such as #version
                cursor = hash + 1;
                continue;
            }

            // a directive starts with its indentation
            let start = hash;
            while (start > cursor && isBlank(source[start - 1])) {
                start--;
            }

            // the rest of the line follows the keyword
            const keywordEnd = hash + 1 + keyword.length;
            let lineEnd = source.indexOf('\n', keywordEnd);
            if (lineEnd < 0) lineEnd = source.length;

            switch (keyword) {
                case 'define': {

                    if (keep) {

                        // split the rest of the line to identifier name and a value
                        const expression = source.substring(keywordEnd, lineEnd).trim();
                        const identifier = IDENTIFIER.exec(expression)?.[0];
                        Debug.assert(identifier, `Invalid [${keyword}]: ${source.substring(start, start + 100)}...`);
                        if (!identifier) {
                            error = true;
                            continue;
                        }
                        let value = expression.substring(identifier.length).trim();
                        if (value === '') value = 'true';

                        // replacement identifier (inside {}) - always remove it from code
                        const replacementDefine = identifier.startsWith('{') && identifier.endsWith('}');
                        if (replacementDefine) {
                            injectDefines.set(identifier, value);
                        } else {
                            defines.set(identifier, value);
                        }

                        if (stripDefines || replacementDefine) {
                            // cut out the define line
                            output += source.substring(position, hash);
                            position = lineEnd + 1;
                        }

                        Debug.trace(TRACEID, `${keyword}: [${identifier}] ${value}`);
                    }

                    // continue on the next line
                    cursor = lineEnd + 1;
                    break;
                }

                case 'undef': {

                    // remove it from defines
                    if (keep) {
                        const identifier = source.substring(keywordEnd, lineEnd).trim();
                        defines.delete(identifier);

                        if (stripDefines) {
                            // cut out the undef line
                            output += source.substring(position, hash);
                            position = lineEnd + 1;
                        }

                        Debug.trace(TRACEID, `${keyword}: [${identifier}]`);
                    }

                    // continue on the next line
                    cursor = lineEnd + 1;
                    break;
                }

                case 'extension': {

                    if (!keep) {
                        cursor = keywordEnd;
                        break;
                    }

                    EXTENSION.lastIndex = hash + 1;
                    const extension = EXTENSION.exec(source);
                    Debug.assert(extension, `Invalid [${keyword}]: ${source.substring(start, start + 100)}...`);
                    if (!extension) {
                        error = true;
                        continue;
                    }

                    // an extension is defined while it is enabled
                    const [, identifier, behavior] = extension;
                    if (behavior === 'disable') {
                        defines.delete(identifier);
                    } else {
                        defines.set(identifier, 'true');
                    }

                    Debug.trace(TRACEID, `${keyword}: [${identifier}] ${behavior}`);

                    // continue on the same line, as an include repeated after it can start with a directive
                    cursor = EXTENSION.lastIndex;
                    break;
                }

                case 'ifdef':
                case 'ifndef':
                case 'if': {

                    if (keep) {

                        // the code before the block
                        output += source.substring(position, start);

                        // evaluate expression
                        const expression = source.substring(keywordEnd, lineEnd).trim();
                        const evaluated = Preprocessor.evaluate(expression, defines);
                        error ||= evaluated.error || (keyword === 'if' && expression === '');
                        const result = keyword === 'ifndef' ? !evaluated.result : evaluated.result;

                        // add info to the stack (to be handled later)
                        stack.push({
                            anyKeep: result,        // true if any branch was already accepted
                            parentKeep: true        // true if the code around the block is kept
                        });
                        keep = result;

                        Debug.trace(TRACEID, `${keyword}: [${expression}] => ${result}`);

                    } else {

                        // a block inside a removed block is removed with it
                        stack.push(REMOVED_BLOCK);
                    }

                    // continue on the next line
                    position = lineEnd + 1;
                    cursor = position;
                    break;
                }

                case 'endif':
                case 'else':
                case 'elif': {

                    const blockInfo = stack[stack.length - 1];
                    if (!blockInfo) {
                        console.error(`Shader preprocessing encountered "#${keyword}" without a preceding #if #ifdef #ifndef while preprocessing ${Preprocessor.sourceName} on line:\n ${source.substring(start, start + 100)}...`, { source: originalSource });
                        error = true;
                        continue;
                    }

                    // the code of the block, leave it if required
                    Debug.trace(TRACEID, `${keyword}: [previous block] => ${keep}`);
                    if (keep) output += source.substring(position, start);

                    // cut out the line, but not the code directly following #else or #endif
                    position = keyword === 'elif' || keywordEnd === lineEnd || isBlank(source[keywordEnd]) ? lineEnd + 1 : keywordEnd;
                    cursor = position;

                    if (keyword === 'endif') {

                        stack.pop();
                        keep = blockInfo.parentKeep;

                    } else {

                        // if any branch was already accepted, all else branches need to fail regardless of the result
                        keep = false;
                        if (!blockInfo.anyKeep) {
                            if (keyword === 'else') {
                                keep = true;
                            } else {
                                const expression = source.substring(keywordEnd, lineEnd).trim();
                                const evaluated = Preprocessor.evaluate(expression, defines);
                                keep = evaluated.result;
                                error ||= evaluated.error || expression === '';

                                Debug.trace(TRACEID, `${keyword}: [${expression}] => ${keep}`);
                            }
                            blockInfo.anyKeep = keep;
                        }
                    }

                    break;
                }

                case 'include': {

                    if (!keep) {
                        cursor = keywordEnd;
                        break;
                    }

                    // match the include
                    INCLUDE.lastIndex = hash + 1;
                    const include = INCLUDE.exec(source);
                    if (!include) {
                        Debug.assert(include, `Invalid [${keyword}] while preprocessing ${Preprocessor.sourceName}:\n${source.substring(start, start + 100)}...`);
                        error = true;
                        continue;
                    }
                    const identifier = include[1].trim();
                    const countIdentifier = include[2]?.trim();

                    Debug.trace(TRACEID, `${keyword}: [${identifier}]`);

                    // cut out the include line and replace it with the included string
                    let includeSource = includes?.get(identifier);
                    if (includeSource === undefined) {
                        console.error(`Include "${identifier}" not resolved while preprocessing ${Preprocessor.sourceName}. The shader chunk may belong to a feature that is not installed.`, { originalSource: originalSource, source: source });
                        error = true;
                        continue;
                    }

                    includeSource = this.stripComments(includeSource);

                    // the directives are read up to the end of their line
                    if (includeSource.includes('\r')) {
                        includeSource = includeSource.replace(/\r\n/g, '\n');
                    }

                    // handle second identifier specifying loop count
                    if (countIdentifier) {
                        const countString = defines.get(countIdentifier);
                        const count = parseFloat(countString);
                        if (Number.isInteger(count)) {

                            // add the include count times
                            let result = '';
                            for (let i = 0; i < count; i++) {
                                result += includeSource.replace(LOOP_INDEX, String(i));
                            }
                            includeSource = result;

                        } else {
                            console.error(`Include Count identifier "${countIdentifier}" not resolved while preprocessing ${Preprocessor.sourceName} on line:\n ${source.substring(start, start + 100)}...`, { originalSource: originalSource, source: source });
                            error = true;
                        }
                    }

                    // the code before the include
                    output += source.substring(position, hash);

                    // continue with the included string, followed by the rest of the source
                    source = includeSource + source.substring(INCLUDE.lastIndex);
                    position = 0;
                    cursor = 0;

                    break;
                }
            }
        }

        if (stack.length > 0) {
            console.error(`Shader preprocessing reached the end of the file without encountering the necessary #endif to close a preceding #if, #ifdef, or #ifndef block. ${Preprocessor.sourceName}`);
            error = true;
        }

        if (error) {
            console.error('Failed to preprocess shader: ', { source: originalSource });
            return null;
        }

        return output;
    }

    /**
     * Evaluates a single atomic expression, which can be:
     * - `defined(EXPRESSION)` or `!defined(EXPRESSION)`
     * - Comparisons such as `A == B`, `A != B`, `A > B`, etc.
     * - Simple checks for the existence of a define.
     *
     * @param {string} expr - The atomic expression to evaluate.
     * @param {Map<string, string>} defines - A map containing key-value pairs of defines.
     * @returns {object} Returns an object containing the result of the evaluation and an error flag.
     */
    static evaluateAtomicExpression(expr, defines) {
        let error = false;
        expr = expr.trim();
        let invert = false;

        // Handle boolean literals
        if (expr === 'true') {
            return { result: true, error };
        }
        if (expr === 'false') {
            return { result: false, error };
        }

        // Handle numeric literals (0 is false, non-zero is true) - standard C preprocessor behavior
        // Only match pure numeric literals to avoid incorrectly parsing expressions like "3 == 3"
        if (NUMERIC_LITERAL.test(expr)) {
            return { result: parseFloat(expr) !== 0, error };
        }

        // Handle defined(expr) and !defined(expr)
        const definedMatch = DEFINED.exec(expr);
        if (definedMatch) {
            invert = definedMatch[1] === '!';
            expr = definedMatch[2].trim();
            const exists = defines.has(expr);
            return { result: invert ? !exists : exists, error };
        }

        // Handle comparisons
        const comparisonMatch = COMPARISON.exec(expr);
        if (comparisonMatch) {
            const left = defines.get(comparisonMatch[1].trim()) ?? comparisonMatch[1].trim();
            const right = defines.get(comparisonMatch[3].trim()) ?? comparisonMatch[3].trim();
            const operator = comparisonMatch[2].trim();

            let result = false;
            switch (operator) {
                case '==': result = left === right; break;
                case '!=': result = left !== right; break;
                case '<': result = left < right; break;
                case '<=': result = left <= right; break;
                case '>': result = left > right; break;
                case '>=': result = left >= right; break;
                default: error = true;
            }

            return { result, error };
        }

        // Default case: check if expression is defined
        const result = defines.has(expr);
        return { result, error };
    }

    /**
     * Processes parentheses in an expression by recursively evaluating subexpressions.
     * Ignores parentheses that are part of defined() calls.
     *
     * @param {string} expression - The expression to process.
     * @param {Map<string, string>} defines - A map containing key-value pairs of defines.
     * @returns {object} Returns an object containing the processed expression and an error flag.
     */
    static processParentheses(expression, defines) {
        let error = false;
        let processed = expression.trim();

        // Remove outer parentheses that wrap the entire expression
        while (processed.startsWith('(') && processed.endsWith(')')) {
            let depth = 0;
            let wrapsEntire = true;
            for (let i = 0; i < processed.length - 1; i++) {
                if (processed[i] === '(') depth++;
                else if (processed[i] === ')') {
                    depth--;
                    if (depth === 0) {
                        wrapsEntire = false;
                        break;
                    }
                }
            }
            if (wrapsEntire) {
                processed = processed.slice(1, -1).trim();
            } else {
                break;
            }
        }

        // Keep processing until no more precedence parentheses exist
        while (true) {
            let foundParen = false;
            let depth = 0;
            let maxDepth = 0;
            let deepestStart = -1;
            let deepestEnd = -1;

            // Find the deepest nested parentheses that aren't part of defined()
            let inDefinedParen = 0;
            for (let i = 0; i < processed.length; i++) {
                if (processed[i] === '(') {
                    // Check if this is part of defined() - look back for "defined" or "!defined"
                    const beforeParen = processed.substring(0, i);
                    if (DEFINED_BEFORE_PAREN.test(beforeParen)) {
                        inDefinedParen++;
                    } else if (inDefinedParen === 0) {
                        depth++;
                        if (depth > maxDepth) {
                            maxDepth = depth;
                            deepestStart = i;
                            deepestEnd = -1;
                        }
                        foundParen = true;
                    }
                } else if (processed[i] === ')') {
                    if (inDefinedParen > 0) {
                        inDefinedParen--;
                    } else if (depth > 0) {
                        // Keep the matching close of the selected group, not a
                        // later sibling at the same level.
                        if (depth === maxDepth && deepestStart !== -1 && deepestEnd === -1) {
                            deepestEnd = i;
                        }
                        depth--;
                    }
                }
            }

            if (!foundParen || deepestStart === -1 || deepestEnd === -1) {
                break;
            }

            // Extract and evaluate the subexpression
            const subExpr = processed.substring(deepestStart + 1, deepestEnd);
            const { result, error: subError } = Preprocessor.evaluate(subExpr, defines);
            error = error || subError;

            // A leading negation belongs to this group, including when separated
            // by whitespace. Leave unrelated whitespace intact.
            let replaceStart = deepestStart;
            while (replaceStart > 0 && isBlank(processed[replaceStart - 1])) {
                replaceStart--;
            }
            const negate = processed[replaceStart - 1] === '!';
            replaceStart = negate ? replaceStart - 1 : deepestStart;

            // Replace just the selected group, reducing the number of parentheses.
            processed = processed.substring(0, replaceStart) +
                       (result !== negate ? 'true' : 'false') +
                       processed.substring(deepestEnd + 1);
        }

        return { expression: processed, error };
    }

    /**
     * Evaluates a complex expression with support for `defined`, `!defined`, comparisons, `&&`,
     * `||`, and parentheses for precedence.
     *
     * @param {string} expression - The expression to evaluate.
     * @param {Map<string, string>} defines - A map containing key-value pairs of defines.
     * @returns {object} Returns an object containing the result of the evaluation and an error flag.
     */
    static evaluate(expression, defines) {

        // a single name needs no parsing, and most of the expressions are one
        if (NAME.test(expression) && expression !== 'true' && expression !== 'false') {
            return { result: defines.has(expression), error: false };
        }

        const correct = INVALID.exec(expression) === null;
        Debug.assert(correct, `Resolving expression like this is not supported: ${expression}`);

        // Process parentheses first (skip if no parentheses exist or only defined() parentheses)
        let processedExpr = expression;
        let parenError = false;

        // Quick check: remove all defined(...) patterns and see if any parentheses remain
        // If they do, process them recursively to handle nested parentheses
        const withoutDefined = expression.replace(DEFINED_PARENS, '');
        if (withoutDefined.indexOf('(') !== -1) {
            const processed = Preprocessor.processParentheses(expression, defines);
            processedExpr = processed.expression;
            parenError = processed.error;
        }

        if (parenError) {
            Debug.log(`Parenthesis parsing error in expression: "${expression}"`);
            return { result: false, error: true };
        }

        // Step 1: Split by "||" to handle OR conditions
        const orSegments = processedExpr.split('||');
        for (const orSegment of orSegments) {

            // Step 2: Split each OR segment by "&&" to handle AND conditions
            const andSegments = orSegment.split('&&');

            // Step 3: Evaluate each AND segment
            let andResult = true;
            for (const andSegment of andSegments) {
                const { result, error } = Preprocessor.evaluateAtomicExpression(andSegment.trim(), defines);
                if (!result || error) {
                    andResult = false;
                    break; // Short-circuit AND evaluation
                }
            }

            // Step 4: If any OR segment evaluates to true, short-circuit and return true
            if (andResult) {
                return { result: true, error: !correct };
            }
        }

        // If no OR segment is true, the whole expression is false
        return { result: false, error: !correct };
    }
}

export { Preprocessor };
