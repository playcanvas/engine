import fs from 'node:fs';
import path from 'node:path';
import jscc from 'jscc';

import { createStripTransform } from './esbuild-strip.mjs';

const processJSCC = (source, values, keepLines) => {
    const result = jscc(source, null, {
        values,
        keepLines,
        sourceMap: false,
        prefixes: ['// ']
    });

    return result.code;
};

const processShaderChunks = (source) => {
    return source.replace(/\/\* *(glsl|wgsl) *\*\/\s*(`.*?`)/gs, (match, type, code) => {
        return code
        .trim()
        .replace(/\r/g, '')
        .replace(/ {4}/g, '\t')
        .replace(/[ \t]*\/\/.*/g, '')
        .replace(/[ \t]*\/\*[\s\S]*?\*\//g, '')
        .concat('\n')
        // drop indentation, trailing spaces and blank lines, but keep the line breaks and the text
        // of each line: shader processing is line based, and applications patch chunks by text
        .replace(/\s*\n\s*/g, '\n');
    });
};

/**
 * Creates imports that place the GLSL and WGSL versions of each shader next to each other in a
 * bundle, when they come first in the entry point. The versions are much alike, but gzip only finds
 * repeated text within 32 KB. esbuild orders modules by import, even if nothing is imported from
 * them, and leaves out the ones that are not used.
 *
 * @param {string} dir - The source directory.
 * @returns {string} The imports, on a single line.
 */
const getShaderPairImports = (dir) => {
    const files = fs.readdirSync(dir, { recursive: true }).map(file => file.replaceAll('\\', '/'));
    const sources = new Set(files);

    // sorted, so that the order is the same on all platforms, and similar shaders are close
    return files.filter(file => /\/glsl\/.*\.js$/.test(file)).sort().flatMap((glsl) => {
        const wgsl = glsl.replace('/glsl/', '/wgsl/');
        return sources.has(wgsl) ? [wgsl, glsl] : [];
    }).map(file => `import {} from './${file}';`).join('');
};

/**
 * @param {string} source - The source code.
 * @param {object} options - The transform options.
 * @param {Record<string, string|number>} options.jsccValues - JSCC values.
 * @param {boolean} options.jsccKeepLines - Whether to preserve line count.
 * @param {((source: string, file?: string) => string)|null} options.strip - Strip transform.
 * @param {boolean} options.processShaders - Whether to process shader chunks.
 * @param {boolean} options.dynamicImportLegacy - Whether to wrap dynamic imports.
 * @param {boolean} options.dynamicImportSuppress - Whether to add bundler ignore comments.
 * @param {boolean} options.stripComments - Whether to strip JSDoc comments.
 * @param {string|null} options.importMetaUrl - UMD import.meta.url replacement.
 * @param {string} [file] - The file path.
 * @returns {string} The processed source code.
 */
const applyTransforms = (source, {
    jsccValues,
    jsccKeepLines,
    strip,
    processShaders,
    dynamicImportLegacy,
    dynamicImportSuppress,
    stripComments,
    importMetaUrl
}, file) => {
    source = processJSCC(source, jsccValues, jsccKeepLines);
    if (processShaders) {
        source = processShaderChunks(source);
    }
    if (strip) {
        source = strip(source, file);
    }
    if (stripComments) {
        source = source.replace(/\/\*\*[\s\S]*?\*\//g, '');
    }
    if (importMetaUrl) {
        source = source.replace(/import\.meta\.url/g, importMetaUrl);
    }
    if (dynamicImportLegacy) {
        source = source.replace(/(\W)import\(/g, '$1new Function("modulePath", "return import(modulePath)")(');
    }
    if (dynamicImportSuppress) {
        source = source.replace(/import\(([^'])/g, 'import(/* @vite-ignore */ /* webpackIgnore: true */ $1');
    }

    return source;
};

/**
 * @param {object} options - The transform plugin options.
 * @param {Record<string, string|number>} [options.jsccValues] - JSCC values.
 * @param {boolean} [options.jsccKeepLines] - Whether to preserve line count.
 * @param {string[]|null} [options.stripFunctions] - Functions to strip.
 * @param {boolean} [options.processShaders] - Whether to process and pair shader chunks.
 * @param {boolean} [options.dynamicImportLegacy] - Whether to wrap dynamic imports.
 * @param {boolean} [options.dynamicImportSuppress] - Whether to add bundler ignore comments.
 * @param {boolean} [options.stripComments] - Whether to strip JSDoc comments.
 * @param {string|null} [options.importMetaUrl] - UMD import.meta.url replacement.
 * @returns {import('esbuild').Plugin} The esbuild plugin.
 */
const transformPipelinePlugin = ({
    jsccValues = {},
    jsccKeepLines = false,
    stripFunctions = null,
    processShaders = false,
    dynamicImportLegacy = false,
    dynamicImportSuppress = false,
    stripComments = false,
    importMetaUrl = null
} = {}) => {
    const strip = stripFunctions ? createStripTransform(stripFunctions) : null;

    return {
        name: 'transform-pipeline',
        setup(build) {
            const entry = fs.realpathSync(build.initialOptions.entryPoints[0]);

            build.onLoad({ filter: /\.js$/ }, async (args) => {
                const source = await fs.promises.readFile(args.path, 'utf8');
                const contents = applyTransforms(source, {
                    jsccValues,
                    jsccKeepLines,
                    strip,
                    processShaders,
                    dynamicImportLegacy,
                    dynamicImportSuppress,
                    stripComments,
                    importMetaUrl
                }, args.path);

                const pairs = processShaders && args.path === entry ?
                    getShaderPairImports(path.dirname(entry)) :
                    '';

                return { contents: pairs + contents, loader: 'js' };
            });
        }
    };
};

export { applyTransforms, createStripTransform, transformPipelinePlugin };
