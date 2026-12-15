import fs from 'node:fs';
import path from 'node:path';

import { isModuleWithExternalDependencies, parseConfig, stripConfig } from './example-source.mjs';
import { exampleRedirects } from '../src/app/redirects.mjs';

/**
 * @import { ExampleConfig } from './example-source.mjs'
 */

/**
 * @typedef {object} CopyTarget
 * @property {string} src - source path.
 * @property {string} dest - destination path.
 */

/**
 * @typedef {object} ExampleMetadata
 * @property {string} path - example directory.
 * @property {string} categoryKebab - category name.
 * @property {string} exampleNameKebab - example name.
 * @property {boolean} hidden - true if hidden from production navigation.
 */

/**
 * @typedef {object} ExampleHtmlTarget
 * @property {ExampleMetadata} item - example metadata.
 * @property {string[]} files - example files.
 */

/**
 * @typedef {object} ExampleRedirect
 * @property {string} name - target name of the old example path.
 * @property {ExampleMetadata} item - example the old path redirects to.
 */

/**
 * @typedef {object} ExampleTargets
 * @property {CopyTarget[]} sources - transformed source files.
 * @property {CopyTarget[]} assets - copied asset files.
 * @property {CopyTarget[]} thumbnails - copied thumbnail files.
 * @property {ExampleHtmlTarget[]} html - iframe html targets.
 * @property {ExampleMetadata[]} share - share page targets.
 * @property {ExampleRedirect[]} redirects - old example paths.
 */

/**
 * @typedef {object} CreateExampleHtmlOptions
 * @property {string} [nodeEnv] - node environment.
 * @property {string} [enginePath] - engine path override.
 * @property {string} [engineStamp] - engine cache stamp.
 */

/**
 * @typedef {object} EnginePathInfo
 * @property {string} root - root directory.
 * @property {string} src - source file.
 * @property {boolean} unpacked - true if source imports other files.
 */

/**
 * @type {ExampleMetadata[]}
 */
export let exampleMetaData = [];

export const BUILD_TYPES = /** @type {const} */ (['rel', 'dbg']);
export const TARGET = 'es2020';
export const EXAMPLE_TARGET = 'esnext';
export const EXAMPLE_TEMPLATE = 'templates/example.html';
export const SHARE_TEMPLATE = 'templates/share.html';
export const IFRAME_DIR = 'dist/iframe';
export const THUMBNAIL_DIR = 'dist/thumbnails';
export const THUMBNAIL_SIZES = /** @type {const} */ (['large', 'small']);
export const STATIC_TARGETS = [
    { src: './src/static', dest: 'dist/' },
    { src: './iframe', dest: 'dist/iframe' },
    { src: './assets', dest: 'dist/static/assets/' },
    { src: '../scripts', dest: 'dist/static/scripts/' },
    {
        src: './node_modules/@playcanvas/observer/dist/index.mjs',
        dest: 'dist/iframe/playcanvas-observer.mjs'
    },
    { src: './node_modules/monaco-editor/min/vs', dest: 'dist/modules/monaco-editor/min/vs' },
    { src: '../node_modules/fflate/esm/', dest: 'dist/modules/fflate/esm' },
    { src: './node_modules/@playcanvas/inspector/src', dest: 'dist/modules/inspector' },
    { src: './node_modules/3d-tiles-renderer/build', dest: 'dist/modules/3d-tiles-renderer' }
];
/**
 * @returns {Promise<ExampleMetadata[]>} loaded metadata.
 */
export const loadExampleMetaData = async () => {
    const metadata = await import('../cache/metadata.mjs');
    exampleMetaData = metadata.exampleMetaData;
    return exampleMetaData;
};

/**
 * @param {string} file - file path.
 * @returns {Promise<boolean>} true if the file exists.
 */
export const exists = file => fs.promises.stat(file).then(() => true, () => false);

/**
 * @param {string} file - file path.
 * @returns {string} path with forward slashes.
 */
export const slash = file => file.split(path.sep).join('/');

/**
 * @param {CopyTarget} target - copy target.
 * @returns {Promise<void>} completion promise.
 */
export const copyFile = async ({ src, dest }) => {
    await fs.promises.mkdir(path.dirname(dest), { recursive: true });
    await fs.promises.cp(src, dest, { recursive: true });
};

/**
 * @param {CopyTarget[]} targets - copy targets.
 * @param {boolean} [parallel] - true to copy in parallel.
 * @returns {Promise<void[] | void>} completion promise.
 */
export const copyTargets = (targets, parallel = true) => {
    if (parallel) {
        return Promise.all(targets.map(copyFile));
    }
    return targets.reduce((task, target) => {
        return task.then(() => copyFile(target));
    }, Promise.resolve());
};

/**
 * @param {string} source - example source.
 * @returns {string} transformed source.
 */
export const transformSource = (source) => {
    return stripConfig(source).replace(/^(?:[ \t]*\r?\n)+/, '');
};

/**
 * @param {string} [nodeEnv] - node environment.
 * @returns {string} engine path.
 */
export const getEnginePath = (nodeEnv = process.env.NODE_ENV ?? '') => {
    return !process.env.ENGINE_PATH && nodeEnv === 'development' ?
        '../src/index.js' : process.env.ENGINE_PATH ?? '';
};

/**
 * @param {ExampleConfig['ENGINE']} [type] - engine type.
 * @returns {string} engine url.
 */
export const engineUrl = (type) => {
    switch (type) {
        case 'development':
            return '../iframe/ENGINE_PATH/index.js';
        case 'debug':
            return '../iframe/playcanvas.dbg.mjs';
    }
    return '../iframe/playcanvas.mjs';
};

/**
 * The url of the 'playcanvas/webgl' or 'playcanvas/webgpu' entry point of the engine. The unbundled
 * engine, the engine source in development, has a module for each, which shares its modules with
 * the root entry point. A single file engine bundle has the root entry point only, which exports the
 * same names, so both entry points map to it, and an example loads one copy of the engine.
 *
 * @param {string} url - The url of the root entry point.
 * @param {'webgl'|'webgpu'} device - The device of the entry point.
 * @param {boolean} unpacked - Whether the engine is unbundled.
 * @returns {string} The url of the entry point.
 */
export const deviceEngineUrl = (url, device, unpacked) => {
    return unpacked ? url.replace(/index\.js$/, `index-${device}.js`) : url;
};

/**
 * @param {string} url - base url.
 * @param {string} stamp - cache stamp.
 * @returns {string} stamped url.
 */
export const stampedUrl = (url, stamp) => {
    return stamp ? `${url}${url.includes('?') ? '&' : '?'}t=${stamp}` : url;
};

/**
 * The import map entries of the engine's internal '#...' imports, such as '#chunks/particle',
 * which a bundler resolves through the package imports of the engine. The examples load the
 * unbundled engine in the browser, which reads no package.json, so the import map points each of
 * them at its default target: the one with both platforms, as an example picks its device at run
 * time. A pattern ('#chunks/*') has an entry for each file its default target matches, as an
 * import map has no patterns. The specifier of each unbundled tree ('#playcanvas/...',
 * '#playcanvas.dbg/...') maps to the same file next to the entry point, so this serves the engine
 * source and either tree.
 *
 * @param {string} url - The url of the root entry point.
 * @param {boolean} unpacked - Whether the engine is unbundled. A single file engine bundle has no
 * internal imports left.
 * @param {string} stamp - The cache stamp.
 * @returns {string} The import map entries, each followed by a comma, or an empty string.
 */
export const engineImports = (url, unpacked, stamp) => {
    if (!unpacked) {
        return '';
    }
    const imports = JSON.parse(fs.readFileSync('../package.json', 'utf8')).imports ?? {};
    const base = url.replace(/index\.js$/, '');
    const entries = [];
    const add = (specifier, target) => {
        const file = target.replace(/^\.\/(?:build\/[^/]+\/)?src\//, '');
        entries.push(`${JSON.stringify(specifier)}: ${JSON.stringify(stampedUrl(`${base}${file}`, stamp))},`);
    };
    for (const [key, value] of Object.entries(imports)) {
        const target = typeof value === 'string' ? value : value.default;
        const star = key.indexOf('*');
        if (star < 0) {
            add(key, target);
            continue;
        }

        // the files the default target's pattern matches, found in the engine source
        const source = target.replace(/^\.\/(?:build\/[^/]+\/)?src\//, '../src/');
        const [prefix, suffix] = [source.slice(0, source.indexOf('*')), source.slice(source.indexOf('*') + 1)];
        const dir = prefix.slice(0, prefix.lastIndexOf('/'));
        const filePrefix = prefix.slice(prefix.lastIndexOf('/') + 1);
        for (const name of fs.readdirSync(dir)) {
            if (name.startsWith(filePrefix) && name.endsWith(suffix) && name.length > filePrefix.length + suffix.length) {
                const match = name.slice(filePrefix.length, name.length - suffix.length);
                add(key.replace('*', match), target.replaceAll('*', match));
            }
        }
    }
    return entries.join('\n                    ');
};

/**
 * @param {Pick<ExampleMetadata, 'categoryKebab' | 'exampleNameKebab'>} item - example metadata.
 * @returns {string} target name.
 */
export const targetName = ({ categoryKebab, exampleNameKebab }) => `${categoryKebab}_${exampleNameKebab}`;

/**
 * @param {string} name - target name.
 * @returns {ExampleMetadata | undefined} example metadata.
 */
export const getExample = (name) => {
    return exampleMetaData.find(item => targetName(item) === name);
};

/**
 * @param {ExampleMetadata} item - example metadata.
 * @param {string} file - example file name.
 * @returns {string} source file path.
 */
export const getExamplePath = (item, file) => {
    return path.join(item.path, file);
};

/**
 * @param {typeof THUMBNAIL_SIZES[number]} size - thumbnail size.
 * @returns {string} thumbnail file name in the example folder.
 */
export const thumbnailFile = size => `thumbnail-${size}.webp`;

/**
 * @param {ExampleMetadata} item - example metadata.
 * @param {typeof THUMBNAIL_SIZES[number]} size - thumbnail size.
 * @returns {string} thumbnail file path.
 */
export const getThumbnailPath = (item, size) => getExamplePath(item, thumbnailFile(size));

const THUMBNAIL_FILES = new Set(THUMBNAIL_SIZES.map(thumbnailFile));

/**
 * The thumbnails are not part of the example: the browser serves them on their own.
 *
 * @param {string} file - file name in an example folder.
 * @returns {boolean} true if the file is part of the example.
 */
export const isExampleFile = file => !file.startsWith('.') && !THUMBNAIL_FILES.has(file);

/**
 * @param {Pick<ExampleMetadata, 'path'>} item - example metadata.
 * @returns {string[]} example file names.
 */
export const getFiles = ({ path: dir }) => {
    return fs.readdirSync(dir).filter(isExampleFile);
};

/**
 * @param {ExampleMetadata} item - example metadata.
 * @returns {Promise<ExampleConfig>} parsed example config.
 */
export const readExampleConfig = async (item) => {
    const code = await fs.promises.readFile(getExamplePath(item, 'example.mjs'), 'utf8');
    return parseConfig(code);
};

/**
 * @param {string} enginePath - engine path.
 * @returns {Promise<EnginePathInfo>} engine path info.
 */
export const getEnginePathInfo = async (enginePath) => {
    const src = path.resolve(enginePath);
    const content = await fs.promises.readFile(src, 'utf8');
    const unpacked = isModuleWithExternalDependencies(content);
    return {
        root: unpacked ? path.dirname(src) : '',
        src,
        unpacked
    };
};

/**
 * @param {ExampleMetadata} item - example metadata.
 * @param {string[]} files - example file suffixes.
 * @param {CreateExampleHtmlOptions} [options] - html options.
 * @returns {Promise<string>} generated html.
 */
export const createExampleHtml = async (item, files, {
    nodeEnv = process.env.NODE_ENV ?? '',
    enginePath = getEnginePath(nodeEnv),
    engineStamp = ''
} = {}) => {
    const template = await fs.promises.readFile(EXAMPLE_TEMPLATE, 'utf8');
    const type = enginePath ? 'development' : nodeEnv === 'development' ? 'debug' : undefined;
    const config = await readExampleConfig(item);
    const url = engineUrl(type ?? config.ENGINE);
    const unpacked = !!enginePath && (await getEnginePathInfo(enginePath)).unpacked;
    const html = template
    .replace(/'@TITLE'/g, `${item.categoryKebab}: ${item.exampleNameKebab}`)
    .replace(/'@FILES'/g, JSON.stringify(files))
    .replace(/'@CONFIG'/g, JSON.stringify(config))
    .replace(/'@ENGINE_WEBGL'/g, JSON.stringify(stampedUrl(deviceEngineUrl(url, 'webgl', unpacked), engineStamp)))
    .replace(/'@ENGINE_WEBGPU'/g, JSON.stringify(stampedUrl(deviceEngineUrl(url, 'webgpu', unpacked), engineStamp)))
    .replace(/'@ENGINE'/g, JSON.stringify(stampedUrl(url, engineStamp)))
    .replace(/'@ENGINE_IMPORTS',?/g, engineImports(url, unpacked, engineStamp));
    if (/'@[A-Z0-9_]+'/.test(html)) {
        throw new Error('HTML file still has unreplaced values');
    }
    return html;
};

/**
 * @param {ExampleMetadata} item - example metadata.
 * @param {string[]} files - example file suffixes.
 * @param {CreateExampleHtmlOptions} [options] - html options.
 * @returns {Promise<void>} completion promise.
 */
export const writeExampleHtml = async (item, files, options) => {
    const name = targetName(item);
    const html = await createExampleHtml(item, files, options);
    await fs.promises.mkdir(IFRAME_DIR, { recursive: true });
    await fs.promises.writeFile(`${IFRAME_DIR}/${name}.html`, html);
};

/**
 * @param {ExampleMetadata} item - example metadata.
 * @returns {Promise<void>} completion promise.
 */
/**
 * @param {ExampleMetadata} item - example metadata.
 * @param {string} [origin] - origin url for meta tags; defaults to VERCEL_URL.
 * @returns {Promise<string>} generated share html.
 */
export const createShareHtml = async (item, origin = `https://${process.env.VERCEL_URL ?? 'playcanvas.vercel.app'}`) => {
    const name = targetName(item);
    const template = await fs.promises.readFile(SHARE_TEMPLATE, 'utf8');
    const html = template
    .replace(/@ORIGIN/g, origin)
    .replace(/@PATH/g, `${item.categoryKebab}/${item.exampleNameKebab}`)
    .replace(/@SLUG/g, name)
    .replace(/@TITLE/g, `${item.exampleNameKebab.split('-').join(' ')}`)
    .replace(/@THUMB/g, `${name}_large`);
    if (/'@[A-Z0-9_]+'/.test(html)) {
        throw new Error('HTML file still has unreplaced values');
    }
    return html;
};

/**
 * @param {ExampleMetadata} item - example metadata.
 * @returns {Promise<void>} completion promise.
 */
export const writeShareHtml = async (item) => {
    const name = targetName(item);
    const html = await createShareHtml(item);
    const dir = `dist/share/${name}`;
    await fs.promises.mkdir(dir, { recursive: true });
    await fs.promises.writeFile(`${dir}/index.html`, html);
};

/**
 * @param {string} name - target name of an old example path.
 * @returns {ExampleMetadata | undefined} example the old path redirects to.
 */
export const getRedirect = (name) => {
    const from = name.replace('_', '/');
    return Object.hasOwn(exampleRedirects, from) ? getExample(exampleRedirects[from].replace('/', '_')) : undefined;
};

/**
 * Resolves every redirect, failing on one that points at no example or hides an existing one, so
 * the redirect table cannot silently go stale.
 *
 * @returns {ExampleRedirect[]} redirects.
 */
export const getRedirects = () => {
    return Object.keys(exampleRedirects).map((from) => {
        const name = from.replace('/', '_');
        const item = getRedirect(name);
        if (!item) {
            throw new Error(`Redirect from ${from} points to ${exampleRedirects[from]}, which is not an example`);
        }
        if (getExample(name)) {
            throw new Error(`Redirect from ${from} hides the example at that path`);
        }
        return { name, item };
    });
};

/**
 * @param {ExampleMetadata} item - example the old path redirects to.
 * @returns {string} iframe html forwarding to the example, keeping the query.
 */
export const createRedirectHtml = item => `<!DOCTYPE html>
<html>
<head>
    <meta charset="utf-8">
    <script>location.replace('${targetName(item)}.html' + location.search + location.hash);</script>
</head>
</html>
`;

/**
 * Writes the iframe page, share page and thumbnails of an old example path, for sites that embed
 * or link to those directly.
 *
 * @param {ExampleRedirect} redirect - redirect.
 * @returns {Promise<void>} completion promise.
 */
export const writeRedirect = async ({ name, item }) => {
    await fs.promises.mkdir(IFRAME_DIR, { recursive: true });
    await fs.promises.writeFile(`${IFRAME_DIR}/${name}.html`, createRedirectHtml(item));

    const dir = `dist/share/${name}`;
    await fs.promises.mkdir(dir, { recursive: true });
    await fs.promises.writeFile(`${dir}/index.html`, await createShareHtml(item));

    // an image cannot redirect, so the thumbnails are copied under the old name
    await Promise.all(THUMBNAIL_SIZES.map(async (size) => {
        const src = getThumbnailPath(item, size);
        if (await exists(src)) {
            await copyFile({ src, dest: `${THUMBNAIL_DIR}/${name}_${size}.webp` });
        }
    }));
};

/**
 * @returns {ExampleTargets} example build targets.
 */
export const getExampleTargets = () => {
    const sources = [];
    const assets = [];
    const thumbnails = [];
    const html = [];
    const share = [];

    for (let i = 0; i < exampleMetaData.length; i++) {
        const item = exampleMetaData[i];
        const name = targetName(item);
        const files = getFiles(item);
        html.push({ item, files });
        share.push(item);

        for (let j = 0; j < files.length; j++) {
            const file = files[j];
            const input = getExamplePath(item, file);
            const output = `${IFRAME_DIR}/${name}.${file}`;
            if (/\.(?:mjs|js)$/.test(file)) {
                sources.push({ src: input, dest: output });
                continue;
            }
            assets.push({ src: input, dest: output });
        }

        // served flat under the example's target name, the URL the sidebar and share pages use
        for (const size of THUMBNAIL_SIZES) {
            const src = getThumbnailPath(item, size);
            if (fs.existsSync(src)) {
                thumbnails.push({ src, dest: `${THUMBNAIL_DIR}/${name}_${size}.webp` });
            }
        }
    }

    return { sources, assets, thumbnails, html, share, redirects: getRedirects() };
};
