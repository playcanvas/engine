// signatures of the records of a ZIP archive: the local file header in front of the data of each
// file, the central directory record of each file, and the end of central directory record
const LFH_MAGIC = 0x04034b50;
const CDR_MAGIC = 0x02014b50;
const EOCD_MAGIC = 0x06054b50;

// sizes of the fixed part of the records, in bytes
const LFH_SIZE = 30;
const CDR_SIZE = 46;
const EOCD_SIZE = 22;

// version of the format that the created archives declare, 2.0
const VERSION = 20;

// flag of a file that has its name encoded as UTF-8
const FLAG_UTF8 = 0x800;

// extra field of a file, used as padding: an arbitrary id and the size of the padding come first
const EXTRA_ID = 12345;
const EXTRA_HEADER_SIZE = 4;

/**
 * Parses a ZIP archive. The files are not decompressed: their data is a view of the archive.
 *
 * @param {ArrayBuffer} data - The archive.
 * @returns {Array<{filename: string, compression: 'none' | 'deflate' | 'unknown', data: Uint8Array}>}
 * The files.
 */
const parseZipArchive = (data) => {
    const dataView = new DataView(data);
    const u16 = offset => dataView.getUint16(offset, true);
    const u32 = offset => dataView.getUint32(offset, true);

    // read the end of central directory record
    const extractEocd = (offset) => {
        return {
            magic: u32(offset),
            numFiles: u16(offset + 8),
            cdSizeBytes: u32(offset + 12),
            cdOffsetBytes: u32(offset + 16)
        };
    };

    const extractCdr = (offset) => {
        const filenameLength = u16(offset + 28);
        const extraFieldLength = u16(offset + 30);
        const fileCommentLength = u16(offset + 32);
        return {
            magic: u32(offset),
            compressionMethod: u16(offset + 10),
            compressedSizeBytes: u32(offset + 20),
            uncompressedSizeBytes: u32(offset + 24),
            lfhOffsetBytes: u32(offset + 42),
            filename: new TextDecoder().decode(new Uint8Array(data, offset + CDR_SIZE, filenameLength)),
            recordSizeBytes: CDR_SIZE + filenameLength + extraFieldLength + fileCommentLength
        };
    };

    // read a local file header
    const extractLfh = (offset) => {
        const filenameLength = u16(offset + 26);
        const extraLength = u16(offset + 28);
        return {
            magic: u32(offset),
            offsetBytes: offset + LFH_SIZE + filenameLength + extraLength
        };
    };

    // read the end of central directory record
    const eocd = extractEocd(dataView.byteLength - EOCD_SIZE);

    if (eocd.magic !== EOCD_MAGIC) {
        throw new Error('Invalid zip file: EOCDR not found');
    }

    if (eocd.cdOffsetBytes === 0xffffffff || eocd.cdSizeBytes === 0xffffffff) {
        throw new Error('Invalid zip file: Zip64 not supported');
    }

    // step over central directory records
    const result = [];
    let offset = eocd.cdOffsetBytes;
    for (let i = 0; i < eocd.numFiles; i++) {
        const cdr = extractCdr(offset);
        if (cdr.magic !== CDR_MAGIC) {
            throw new Error('Invalid zip file: CDR not found');
        }

        const lfh = extractLfh(cdr.lfhOffsetBytes);
        if (lfh.magic !== LFH_MAGIC) {
            throw new Error('Invalid zip file: LFH not found');
        }

        result.push({
            filename: cdr.filename,
            compression: { 0: 'none', 8: 'deflate' }[cdr.compressionMethod] ?? 'unknown',
            data: new Uint8Array(data, lfh.offsetBytes, cdr.compressedSizeBytes)
        });

        offset += cdr.recordSizeBytes;
    }

    return result;
};

/**
 * @returns {Uint32Array} The lookup table for {@link getCrc32}.
 */
const createCrcTable = () => {
    const table = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
        let crc = i;
        for (let bit = 0; bit < 8; bit++) {
            crc = (crc & 1) ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
        }
        table[i] = crc;
    }
    return table;
};

/**
 * @param {Uint8Array} data - The data.
 * @param {Uint32Array} table - The lookup table.
 * @returns {number} The CRC-32 checksum of the data.
 */
const getCrc32 = (data, table) => {
    let crc = 0xffffffff;
    for (let i = 0; i < data.length; i++) {
        crc = table[(crc ^ data[i]) & 0xff] ^ (crc >>> 8);
    }
    return ~crc >>> 0;
};

/**
 * @param {Date} date - The date.
 * @returns {number} The local date and time in the MS-DOS format, which has a resolution of two
 * seconds.
 */
const getDosTime = (date) => {
    return ((date.getFullYear() - 1980) << 25) | ((date.getMonth() + 1) << 21) | (date.getDate() << 16) |
        (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1);
};

/**
 * Creates a ZIP archive that stores files without compression.
 *
 * @param {Array<{filename: string, data: Uint8Array}>} files - The files, in the order they are
 * stored in.
 * @param {number} [alignment] - The alignment of the data of each file within the archive, in
 * bytes. Defaults to 1.
 * @returns {Uint8Array} The archive.
 */
const createZipArchive = (files, alignment = 1) => {
    const encoder = new TextEncoder();
    const crcTable = createCrcTable();
    const time = getDosTime(new Date());

    // lay out the files, each one a local file header followed by the data, and the central
    // directory after them
    let offset = 0;
    let cdSize = 0;
    const entries = files.map(({ filename, data }) => {
        const name = encoder.encode(filename);
        const lfhOffset = offset;
        offset += LFH_SIZE + name.length;

        // an extra field ends the header, and its padding aligns the data that follows
        const extraSize = offset % alignment === 0 ? 0 :
            EXTRA_HEADER_SIZE + alignment - (offset + EXTRA_HEADER_SIZE) % alignment;

        offset += extraSize + data.length;
        cdSize += CDR_SIZE + name.length + extraSize;

        return {
            name,
            // only the characters outside of ASCII take more than one byte
            flags: name.length === filename.length ? 0 : FLAG_UTF8,
            extraSize,
            data,
            crc: getCrc32(data, crcTable),
            lfhOffset
        };
    });
    const cdOffset = offset;

    const archive = new Uint8Array(cdOffset + cdSize + EOCD_SIZE);
    const dataView = new DataView(archive.buffer);
    const u16 = (offset, value) => dataView.setUint16(offset, value, true);
    const u32 = (offset, value) => dataView.setUint32(offset, value, true);

    // write the fields that are the same in both records of a file. The compression method between
    // the flags and the time is left at 0, for no compression.
    const writeFields = (offset, entry) => {
        u16(offset, VERSION);
        u16(offset + 2, entry.flags);
        u32(offset + 6, time);
        u32(offset + 10, entry.crc);
        u32(offset + 14, entry.data.length);
        u32(offset + 18, entry.data.length);
        u16(offset + 22, entry.name.length);
        u16(offset + 24, entry.extraSize);
    };

    // write the name and the extra field that end both records of a file, and return where they end
    const writeNameAndExtra = (offset, entry) => {
        archive.set(entry.name, offset);
        offset += entry.name.length;
        if (entry.extraSize > 0) {
            u16(offset, EXTRA_ID);
            u16(offset + 2, entry.extraSize - EXTRA_HEADER_SIZE);
        }
        return offset + entry.extraSize;
    };

    let cdrOffset = cdOffset;
    for (const entry of entries) {
        u32(entry.lfhOffset, LFH_MAGIC);
        writeFields(entry.lfhOffset + 4, entry);
        archive.set(entry.data, writeNameAndExtra(entry.lfhOffset + LFH_SIZE, entry));

        u32(cdrOffset, CDR_MAGIC);
        u16(cdrOffset + 4, VERSION);
        writeFields(cdrOffset + 6, entry);
        u32(cdrOffset + 42, entry.lfhOffset);
        cdrOffset = writeNameAndExtra(cdrOffset + CDR_SIZE, entry);
    }

    u32(cdrOffset, EOCD_MAGIC);
    u16(cdrOffset + 8, entries.length);
    u16(cdrOffset + 10, entries.length);
    u32(cdrOffset + 12, cdSize);
    u32(cdrOffset + 16, cdOffset);

    return archive;
};

export { createZipArchive, parseZipArchive };
