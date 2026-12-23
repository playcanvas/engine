import { inflateRawSync } from 'node:zlib';

import { expect } from 'chai';
import { useFakeTimers } from 'sinon';

import { createZipArchive, parseZipArchive } from '../../src/core/zip-archive.js';

const FILES = [
    { filename: 'root.txt', data: new TextEncoder().encode('The first file, the first file') },
    { filename: 'folder/größe.bin', data: Uint8Array.from([0, 1, 127, 128, 255]) },
    { filename: 'empty.bin', data: new Uint8Array(0) }
];

const fromBase64 = base64 => Uint8Array.from(Buffer.from(base64, 'base64'));

// Archives of these files written by another library, fflate 0.8.3, to check the format against. An
// archive stores the local time it is written at.
const TIME = new Date(2026, 11, 23, 19, 13, 45);

const STORED = fromBase64(
    'UEsDBBQAAAAAALaZl13xaeGHHgAAAB4AAAAIAAAAcm9vdC50eHRUaGUgZmlyc3QgZmlsZSwgdGhlIGZpcnN0IGZpbGVQSwME' +
    'FAAACAAAtpmXXdPIsjcFAAAABQAAABIAAABmb2xkZXIvZ3LDtsOfZS5iaW4AAX+A/1BLAwQUAAAAAAC2mZddAAAAAAAAAAAA' +
    'AAAACQAAAGVtcHR5LmJpblBLAQIUABQAAAAAALaZl13xaeGHHgAAAB4AAAAIAAAAAAAAAAAAAAAAAAAAAAByb290LnR4dFBL' +
    'AQIUABQAAAgAALaZl13TyLI3BQAAAAUAAAASAAAAAAAAAAAAAAAAAEQAAABmb2xkZXIvZ3LDtsOfZS5iaW5QSwECFAAUAAAA' +
    'AAC2mZddAAAAAAAAAAAAAAAACQAAAAAAAAAAAAAAAAB5AAAAZW1wdHkuYmluUEsFBgAAAAADAAMArQAAAKAAAAAAAA=='
);

const DEFLATED = fromBase64(
    'UEsDBBQAAAAIALaZl13xaeGHEwAAAB4AAAAIAAAAcm9vdC50eHQLyUhVSMssKi4BkjmpOgolKHwAUEsDBBQAAAgIALaZl13T' +
    'yLI3BwAAAAUAAAASAAAAZm9sZGVyL2dyw7bDn2UuYmluY2Csb/gPAFBLAwQUAAAACAC2mZddAAAAAAIAAAAAAAAACQAAAGVt' +
    'cHR5LmJpbgMAUEsBAhQAFAAAAAgAtpmXXfFp4YcTAAAAHgAAAAgAAAAAAAAAAAAAAAAAAAAAAHJvb3QudHh0UEsBAhQAFAAA' +
    'CAgAtpmXXdPIsjcHAAAABQAAABIAAAAAAAAAAAAAAAAAOQAAAGZvbGRlci9ncsO2w59lLmJpblBLAQIUABQAAAAIALaZl10A' +
    'AAAAAgAAAAAAAAAJAAAAAAAAAAAAAAAAAHAAAABlbXB0eS5iaW5QSwUGAAAAAAMAAwCtAAAAmQAAAAAA'
);

describe('createZipArchive', function () {

    it('writes the same archive as another library', function () {
        const clock = useFakeTimers({ now: TIME, toFake: ['Date'] });
        const archive = createZipArchive(FILES);
        clock.restore();

        expect(archive).to.deep.equal(STORED);
    });

    it('aligns the data of each file', function () {
        // the padding depends on the length of the name, so cover all the lengths up to the alignment
        const files = Array.from({ length: 64 }, (_, i) => {
            return { filename: 'a'.repeat(i + 1), data: new Uint8Array(i * 5).fill(i) };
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
        const files = parseZipArchive(STORED.buffer);

        expect(files).to.deep.equal(FILES.map(file => ({ ...file, compression: 'none' })));
    });

    it('returns the compressed data of the files that are deflated', function () {
        const files = parseZipArchive(DEFLATED.buffer);

        expect(files.map(file => file.compression)).to.deep.equal(FILES.map(() => 'deflate'));
        expect(files.map(file => new Uint8Array(inflateRawSync(file.data)))).to.deep.equal(FILES.map(file => file.data));
    });

    it('throws when the data is not an archive', function () {
        expect(() => parseZipArchive(new ArrayBuffer(64))).to.throw('EOCDR not found');
    });

});
