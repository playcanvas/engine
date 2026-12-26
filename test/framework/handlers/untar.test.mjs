import { readFileSync } from 'fs';

import { expect } from 'chai';

import { Untar } from '../../../src/framework/handlers/untar.js';

/**
 * Build a ustar header block.
 *
 * @param {string} name - The file name.
 * @param {number} size - The file size in bytes.
 * @param {string} type - The entry type flag.
 * @param {string} folder - The start of a path that is too long for the name field.
 * @returns {Uint8Array} The header block.
 */
const tarHeader = (name, size, type, folder) => {
    const header = new Uint8Array(512);
    const write = (offset, str) => {
        for (let i = 0; i < str.length; i++) {
            header[offset + i] = str.charCodeAt(i);
        }
    };

    write(0, name);
    write(100, '0000644\0');
    write(108, '0000000\0');
    write(116, '0000000\0');
    write(124, `${size.toString(8).padStart(11, '0')}\0`);
    write(136, '00000000000\0');
    write(148, '        ');
    write(156, type);
    write(257, 'ustar\0');
    write(263, '00');
    write(345, folder);

    let checksum = 0;
    for (let i = 0; i < 512; i++) {
        checksum += header[i];
    }
    write(148, `${checksum.toString(8).padStart(6, '0')}\0 `);

    return header;
};

/**
 * Build a tar archive, ending with the two zero blocks of the end-of-archive marker.
 *
 * @param {{ name: string, data?: Uint8Array, type?: string, folder?: string }[]} entries - The archive entries.
 * @returns {Uint8Array} The archive.
 */
const buildTar = (entries) => {
    const parts = [];
    for (const { name, data = new Uint8Array(0), type = '0', folder = '' } of entries) {
        parts.push(tarHeader(name, data.byteLength, type, folder));
        parts.push(data);
        const padding = (512 - (data.byteLength % 512)) % 512;
        parts.push(new Uint8Array(padding));
    }
    parts.push(new Uint8Array(1024));

    const length = parts.reduce((sum, part) => sum + part.byteLength, 0);
    const tar = new Uint8Array(length);
    let offset = 0;
    for (const part of parts) {
        tar.set(part, offset);
        offset += part.byteLength;
    }
    return tar;
};

/**
 * Create bytes of a recognizable pattern, so misplaced reads show up as content mismatches.
 *
 * @param {number} size - The number of bytes.
 * @param {number} seed - Varies the pattern between files.
 * @returns {Uint8Array} The bytes.
 */
const pattern = (size, seed) => {
    const data = new Uint8Array(size);
    for (let i = 0; i < size; i++) {
        data[i] = (i * 31 + seed * 17) & 0xff;
    }
    return data;
};

/**
 * Untar the bytes, delivered by a stream in chunks of the given size.
 *
 * @param {Uint8Array} bytes - The archive bytes.
 * @param {number} chunkSize - The size of each streamed chunk.
 * @param {string} [prefix] - The assets prefix.
 * @returns {Promise<{ name: string, size: number, data: DataView }[]>} The files read.
 */
const untar = (bytes, chunkSize, prefix) => {
    return new Promise((resolve, reject) => {
        let offset = 0;
        const stream = new ReadableStream({
            pull(controller) {
                if (offset >= bytes.byteLength) {
                    controller.close();
                    return;
                }
                // copy each chunk into its own buffer, as a network stream delivers them
                controller.enqueue(bytes.slice(offset, offset + chunkSize));
                offset += chunkSize;
            }
        });

        const files = [];
        const untar = new Untar(new Response(stream), prefix);
        untar.on('file', file => files.push(file));
        untar.on('done', () => resolve(files));
        untar.on('error', reject);
    });
};

const bytesOf = view => new Uint8Array(view.buffer, view.byteOffset, view.byteLength);

describe('Untar', function () {

    describe('#constructor', function () {

        const chunkSizes = [1, 7, 511, 512, 513, 1000, 4096, Infinity];

        for (const chunkSize of chunkSizes) {
            it(`reads every file of an archive streamed in chunks of ${chunkSize} bytes`, async function () {
                const entries = [
                    { name: 'empty.txt', data: new Uint8Array(0) },
                    { name: 'small.bin', data: pattern(10, 1) },
                    { name: 'block.bin', data: pattern(512, 2) },
                    { name: 'large.bin', data: pattern(5000, 3) },
                    { name: 'last.bin', data: pattern(513, 4) }
                ];

                const files = await untar(buildTar(entries), chunkSize);

                expect(files.map(file => file.name)).to.deep.equal(entries.map(entry => entry.name));
                for (let i = 0; i < entries.length; i++) {
                    expect(files[i].size).to.equal(entries[i].data.byteLength);
                    expect(files[i].data).to.be.an.instanceof(DataView);
                    expect(bytesOf(files[i].data)).to.deep.equal(entries[i].data);
                }
            });
        }

        for (const chunkSize of [13, Infinity]) {
            it(`reads the test bundle archive streamed in chunks of ${chunkSize} bytes`, async function () {
                const tar = new Uint8Array(readFileSync('test/assets/test.tar'));
                const names = ['test.bin', 'test.css', 'test.glb', 'test.glsl', 'test.html', 'test.json', 'test.txt'];
                const sizes = [8, 19, 1664, 72, 120, 57, 11];

                const files = await untar(tar, chunkSize);

                expect(files.map(file => file.name)).to.deep.equal(names.map(name => `test/assets/${name}`));
                expect(files.map(file => file.size)).to.deep.equal(sizes);

                // the text files in the archive have Windows line endings, unlike the checked out
                // copies, so only compare the binary files with their copies on disk
                for (const file of [files[0], files[2]]) {
                    expect(bytesOf(file.data)).to.deep.equal(new Uint8Array(readFileSync(file.name)));
                }
            });
        }

        it('skips entries that are not regular files', async function () {
            const files = await untar(buildTar([
                { name: 'folder/', type: '5' },
                { name: 'link', data: pattern(20, 1), type: '2' },
                { name: 'folder/file.bin', data: pattern(20, 2) }
            ]), 100);

            expect(files.map(file => file.name)).to.deep.equal(['folder/file.bin']);
            expect(bytesOf(files[0].data)).to.deep.equal(pattern(20, 2));
        });

        it('prepends the assets prefix to file names', async function () {
            const files = await untar(buildTar([{ name: 'file.bin', data: pattern(20, 1) }]), 100, 'prefix/');

            expect(files.map(file => file.name)).to.deep.equal(['prefix/file.bin']);
        });

        it('joins the two parts of a long path with a slash', async function () {
            const files = await untar(buildTar([
                { folder: 'files/assets/1', name: '1/file.bin', data: pattern(20, 1) },
                { folder: 'files/assets/2/', name: '1/file.bin', data: pattern(20, 2) }
            ]), 100);

            expect(files.map(file => file.name)).to.deep.equal([
                'files/assets/1/1/file.bin',
                'files/assets/2/1/file.bin'
            ]);
        });

        it('ignores data after the end-of-archive marker', async function () {
            const tar = buildTar([{ name: 'file.bin', data: pattern(20, 1) }]);
            const trailing = buildTar([{ name: 'after.bin', data: pattern(20, 2) }]);
            const bytes = new Uint8Array(tar.byteLength + trailing.byteLength);
            bytes.set(tar);
            bytes.set(trailing, tar.byteLength);

            const files = await untar(bytes, 100);

            expect(files.map(file => file.name)).to.deep.equal(['file.bin']);
        });

        it('reads no files from data that is not a tar archive', async function () {
            // starts with the gzip signature, as a .tar.gz served without Content-Encoding does
            const bytes = pattern(4096, 1);
            bytes[0] = 0x1f;
            bytes[1] = 0x8b;

            const files = await untar(bytes, 100);

            expect(files).to.be.empty;
        });

        it('fires an error when the stream fails', async function () {
            const stream = new ReadableStream({
                pull(controller) {
                    controller.error(new Error('network failure'));
                }
            });

            const err = await new Promise((resolve) => {
                const untar = new Untar(new Response(stream));
                untar.on('error', resolve);
            });

            expect(err.message).to.equal('network failure');
        });

        for (const chunkSize of [1000, 16384]) {
            it(`keeps the memory held by the files close to the archive size, in chunks of ${chunkSize} bytes`, async function () {
                // many files streamed in small chunks: each file must not keep alive a buffer
                // holding everything received before it
                const entries = [];
                for (let i = 0; i < 200; i++) {
                    entries.push({ name: `file${i}.bin`, data: pattern(i % 2 ? 3000 : 100, i) });
                }
                const tar = buildTar(entries);

                const files = await untar(tar, chunkSize);
                expect(files.length).to.equal(entries.length);

                const buffers = new Set(files.map(file => file.data.buffer));
                let retained = 0;
                for (const buffer of buffers) {
                    retained += buffer.byteLength;
                }

                expect(retained).to.be.at.most(2 * tar.byteLength);
            });
        }

    });

});
