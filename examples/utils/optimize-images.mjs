/**
 * Losslessly optimizes the repository's PNG and JPEG files, or checks that they need no more, with
 * `image-optimizer.mjs`: an image is only rewritten when its pixels stay exactly the same.
 *
 * Run from the examples folder:
 * - `npm run optimize:images` optimizes the images changed on this branch.
 * - `npm run check:images` lists the ones that would shrink, and fails if any would. CI runs it on
 *   the images a pull request adds or changes.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';

import { hasJpegtran, optimizeJpeg, optimizePng } from './image-optimizer.mjs';
import { bold, GREEN, RED, YELLOW, writeLog } from './log.mjs';

const USAGE = `Usage: node utils/optimize-images.mjs [options] [paths...]

Losslessly optimizes PNG and JPEG files: an image is only rewritten when it shrinks by at least
5% and 2 KB, and its pixels stay exactly the same. JPEG files need jpegtran (libjpeg-turbo).

With no paths, it takes the images changed on this branch since it left the base branch:
committed, uncommitted or untracked. Paths can be files or folders.

Options:
  --check         Only list the images that would shrink, and fail if any would
  --all           Every PNG and JPEG file in the repository
  --base <ref>    The branch to compare with (default: origin/main)
  --help, -h      Show help`;

// an image is only worth rewriting when it shrinks by at least both of these
const MIN_BYTES = 2048;
const MIN_RATIO = 0.05;

const IMAGE = /\.(?:png|jpe?g)$/i;
const JPEG = /\.jpe?g$/i;

const { values, positionals } = parseArgs({
    args: process.argv.slice(2),
    options: {
        check: { type: 'boolean' },
        all: { type: 'boolean' },
        base: { type: 'string', default: 'origin/main' },
        help: { type: 'boolean', short: 'h' }
    },
    allowPositionals: true
});

/**
 * @param {string[]} args - Arguments to git.
 * @param {string} [cwd] - The folder to run it in.
 * @returns {string[]} Its output, split into lines or into NUL-separated paths.
 */
const git = (args, cwd) => {
    return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
    .split(/[\0\n]/)
    .filter(Boolean);
};

const [root] = git(['rev-parse', '--show-toplevel']);

/**
 * @returns {string[]} The images to look at, relative to the repository root.
 */
const findImages = () => {
    if (values.all) {
        return git(['ls-files', '-z'], root);
    }
    if (positionals.length) {
        const args = ['--full-name', '--cached', '--others', '--exclude-standard'];
        return git(['ls-files', '-z', ...args, '--', ...positionals]);
    }
    let base;
    try {
        [base] = git(['merge-base', 'HEAD', values.base], root);
    } catch {
        // a shallow clone may not reach the merge base, but CI compares with a parent of HEAD
        try {
            [base] = git(['rev-parse', '--verify', `${values.base}^{commit}`], root);
        } catch {
            throw new Error(`${values.base} was not found: name the branch to compare with, with --base`);
        }
    }
    return [
        ...git(['diff', '-z', '--name-only', '--no-renames', '--diff-filter=AM', base], root),
        ...git(['ls-files', '-z', '--others', '--exclude-standard'], root)
    ];
};

/**
 * @param {number} bytes - A size in bytes.
 * @returns {string} The size in KB.
 */
const kb = (bytes) => {
    return `${(bytes / 1024).toFixed(1)} KB`;
};

const main = async () => {
    if (values.help) {
        console.log(USAGE);
        return;
    }

    let found;
    try {
        found = findImages();
    } catch (error) {
        writeLog(process.stderr, RED, /** @type {Error} */ (error).message);
        process.exitCode = 1;
        return;
    }
    let files = [...new Set(found)]
    .filter(file => IMAGE.test(file) && fs.existsSync(path.join(root, file)))
    .sort();

    const jpegs = files.filter(file => JPEG.test(file));
    if (jpegs.length && !hasJpegtran()) {
        const message = `jpegtran was not found, so ${bold(jpegs.length)} JPEG files were not checked: ` +
            'install libjpeg-turbo (brew install jpeg-turbo, apt install libjpeg-turbo-progs)';
        if (process.env.CI) {
            writeLog(process.stderr, RED, message);
            process.exitCode = 1;
            return;
        }
        writeLog(process.stderr, YELLOW, message);
        files = files.filter(file => !JPEG.test(file));
    }

    /** @type {{ file: string, before: number, after: number }[]} */
    const shrunk = [];
    /** @type {string[]} */
    const skipped = [];
    const queue = files.slice();
    const work = async () => {
        const file = queue.shift();
        if (!file) {
            return;
        }
        const input = fs.readFileSync(path.join(root, file));
        const result = await (JPEG.test(file) ? optimizeJpeg(input) : optimizePng(input));
        const saved = input.length - result.data.length;
        if (result.skipped) {
            skipped.push(`${file}: left as it is, ${result.skipped}`);
        } else if (saved >= MIN_BYTES && saved / input.length >= MIN_RATIO) {
            shrunk.push({ file, before: input.length, after: result.data.length });
            if (!values.check) {
                fs.writeFileSync(path.join(root, file), result.data);
            }
        }
        await work();
    };
    // a few at a time, as each holds its decoded pixels and every encoding of them
    await Promise.all(Array.from({ length: Math.min(4, os.availableParallelism()) }, work));
    shrunk.sort((a, b) => a.file.localeCompare(b.file));
    skipped.sort().forEach(line => writeLog(process.stdout, YELLOW, line));

    const saved = shrunk.reduce((sum, { before, after }) => sum + before - after, 0);
    const color = values.check && shrunk.length ? RED : GREEN;
    for (const { file, before, after } of shrunk) {
        const percent = Math.round((1 - after / before) * 100);
        writeLog(process.stdout, color, `${file}: ${kb(before)} → ${kb(after)} (-${percent}%)`);
    }

    if (!files.length) {
        writeLog(process.stdout, GREEN, 'no PNG or JPEG files to check');
    } else if (!shrunk.length) {
        writeLog(process.stdout, GREEN, `${bold(files.length)} images checked, none needs optimizing`);
    } else if (values.check) {
        const count = `${bold(shrunk.length)} of ${files.length} images`;
        writeLog(process.stderr, RED, `${count} would shrink by ${bold(kb(saved))} without losing a pixel`);
        writeLog(process.stderr, RED, 'optimize them with `npm run optimize:images` in examples/, and commit them');
        process.exitCode = 1;
    } else {
        const count = `${bold(shrunk.length)} of ${files.length} images`;
        writeLog(process.stdout, GREEN, `${count} optimized, ${bold(kb(saved))} smaller`);
    }
};

await main();
