import { expect } from 'chai';
import { inflateSync, strToU8, zipSync } from 'fflate';
import { useFakeTimers } from 'sinon';

import { createZipArchive, parseZipArchive } from '../../src/core/zip-archive.js';

const bytes = (length, step) => Uint8Array.from({ length }, (_, i) => i * step);

const FILES = [
    { filename: 'root.txt', data: strToU8('The first file') },
    { filename: 'folder/data.bin', data: bytes(1013, 7) },
    { filename: 'folder/größe 🚀.bin', data: bytes(300, 31) },
    { filename: 'empty.bin', data: new Uint8Array(0) }
];

// the files in the format fflate takes
const toFflate = files => Object.fromEntries(files.map(({ filename, data }) => [filename, data]));

describe('createZipArchive', function () {

    it('writes the same archive as fflate', function () {
        // the archives store the time they are created at
        const clock = useFakeTimers({ now: new Date(2026, 11, 23, 19, 13, 45), toFake: ['Date'] });
        const expected = zipSync(toFflate(FILES), { level: 0 });
        const archive = createZipArchive(FILES);
        clock.restore();

        expect(archive).to.deep.equal(expected);
    });

    it('aligns the data of each file', function () {
        // the padding depends on the length of the name, so cover all the lengths up to the alignment
        const files = Array.from({ length: 64 }, (_, i) => {
            return { filename: 'a'.repeat(i + 1), data: bytes(i * 5, i) };
        });

        const parsed = parseZipArchive(createZipArchive(files, 64).buffer);

        expect(parsed.map(({ filename, data }) => ({ filename, data }))).to.deep.equal(files);
        parsed.forEach(({ filename, data }) => {
            expect(data.byteOffset % 64, `name of ${filename.length} characters`).to.equal(0);
        });
    });

    it('writes an archive without files', function () {
        expect(parseZipArchive(createZipArchive([]).buffer)).to.deep.equal([]);
    });

});

describe('parseZipArchive', function () {

    it('returns the files that are stored without compression', function () {
        const files = parseZipArchive(zipSync(toFflate(FILES), { level: 0 }).buffer);

        expect(files).to.deep.equal(FILES.map(file => ({ ...file, compression: 'none' })));
    });

    it('returns the compressed data of the files that are deflated', function () {
        const files = parseZipArchive(zipSync(toFflate(FILES), { level: 9 }).buffer);

        expect(files.map(file => file.compression)).to.deep.equal(FILES.map(() => 'deflate'));
        expect(files.map(file => inflateSync(file.data))).to.deep.equal(FILES.map(file => file.data));
    });

    it('throws when the data is not an archive', function () {
        expect(() => parseZipArchive(new ArrayBuffer(64))).to.throw('EOCDR not found');
    });

});
