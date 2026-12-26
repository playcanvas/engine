import { EventHandler } from '../../core/event-handler.js';

// Size of a tar header block, and the boundary file data is padded to.
const blockSize = 512;

/**
 * A utility class for untarring archives from a fetch request. It processes files from a tar file
 * in a streamed manner, so asset parsing can happen in parallel instead of all at once at the end.
 *
 * Received chunks are queued rather than appended to one growing buffer, and dropped once read.
 * A file that lies within a single chunk is returned as a view into that chunk, and only a file
 * spanning several chunks is copied, once, into a buffer of its own. This keeps the memory held by
 * the returned files close to the size of the archive, whatever the size of the chunks.
 */
class Untar extends EventHandler {
    /**
     * @type {ReadableStreamDefaultReader<Uint8Array>|null}
     * @private
     */
    reader = null;

    /**
     * Received chunks, oldest first. Chunks before {@link Untar#chunkIndex} have been fully read,
     * and are removed in batches, as removing them one at a time is linear in the queue length.
     *
     * @type {Uint8Array[]}
     * @private
     */
    chunks = [];

    /**
     * Index of the first chunk in {@link Untar#chunks} not yet fully read.
     *
     * @private
     */
    chunkIndex = 0;

    /**
     * Read position within the chunk at {@link Untar#chunkIndex}.
     *
     * @private
     */
    chunkOffset = 0;

    /**
     * Number of received bytes not yet read.
     *
     * @private
     */
    bytesAvailable = 0;

    /**
     * Number of bytes still to be skipped before the next header, used for the padding that
     * follows file data.
     *
     * @private
     */
    bytesToSkip = 0;

    /**
     * True once the end-of-archive marker, or a header that cannot be parsed, has been reached.
     * Any data after it is ignored.
     *
     * @private
     */
    ended = false;

    /**
     * @type {TextDecoder|null}
     * @private
     */
    decoder = null;

    /** @private */
    prefix = '';

    /** @private */
    headerRead = false;

    /** @private */
    fileName = '';

    /** @private */
    fileSize = 0;

    /** @private */
    fileType = '';

    /**
     * Create an instance of an Untar.
     *
     * @param {Response} fetchPromise - A Response object returned from a fetch request.
     * @param {string} assetsPrefix - Assets registry files prefix.
     */
    constructor(fetchPromise, assetsPrefix = '') {
        super();
        this.prefix = assetsPrefix || '';
        this.reader = fetchPromise.body.getReader();

        this.reader.read().then((res) => {
            this.pump(res.done, res.value);
        }).catch((err) => {
            this.fire('error', err);
        });
    }

    /**
     * This method is called multiple times when the stream provides data.
     *
     * @param {boolean} done - True when reading data is complete.
     * @param {Uint8Array} value - Chunk of data read from a stream.
     * @returns {Promise|null} Return new pump Promise or null when no more data is available.
     */
    pump(done, value) {
        if (done) {
            this.fire('done');
            return null;
        }

        if (!this.ended && value.byteLength > 0) {
            this.chunks.push(value);
            this.bytesAvailable += value.byteLength;

            while (this.readFile());
        }

        return this.reader.read().then((res) => {
            this.pump(res.done, res.value);
        }).catch((err) => {
            this.fire('error', err);
        });
    }

    /**
     * Attempt to read the next header or file from the received data.
     *
     * @returns {boolean} True if a header or file was read and more data is potentially available
     * for processing.
     * @private
     */
    readFile() {
        if (this.ended) {
            return false;
        }

        if (this.bytesToSkip > 0) {
            const count = Math.min(this.bytesToSkip, this.bytesAvailable);
            this.skip(count);
            this.bytesToSkip -= count;
            if (this.bytesToSkip > 0) {
                return false;
            }
        }

        if (!this.headerRead) {
            if (this.bytesAvailable < blockSize) {
                return false;
            }

            const header = this.take(blockSize);

            // a block starting with a zero byte is the end-of-archive marker
            if (header[0] === 0) {
                this.end();
                return false;
            }

            this.decoder ??= new TextDecoder('windows-1252');
            const headers = this.decoder.decode(header);

            this.fileName = headers.substring(0, 100).replace(/\0/g, '');
            this.fileSize = parseInt(headers.substring(124, 136), 8);
            this.fileType = headers.substring(156, 157);

            // not a tar header, such as when the archive is still compressed
            if (Number.isNaN(this.fileSize)) {
                this.end();
                return false;
            }

            const ustarFormat = headers.substring(257, 263);
            if (ustarFormat.indexOf('ustar') !== -1) {
                // a path that is too long for the name field starts in the prefix field, and is
                // split at a slash, which neither field holds
                const prefix = headers.substring(345, 500).replace(/\0/g, '').trim();
                if (prefix.length > 0) {
                    this.fileName = `${prefix.replace(/\/$/, '')}/${this.fileName.trim()}`;
                }
            }

            this.headerRead = true;
        }

        // wait for the whole file to arrive
        if (this.bytesAvailable < this.fileSize) {
            return false;
        }

        // normal file
        if (this.fileType === '' || this.fileType === '0') {
            const data = this.take(this.fileSize);

            this.fire('file', {
                name: this.prefix + this.fileName,
                size: this.fileSize,
                data: new DataView(data.buffer, data.byteOffset, data.byteLength)
            });
        } else {
            this.skip(this.fileSize);
        }

        this.headerRead = false;

        // file data is padded to a whole block
        const bytesRemained = this.fileSize % blockSize;
        this.bytesToSkip = bytesRemained === 0 ? 0 : blockSize - bytesRemained;

        return true;
    }

    /**
     * Read the next bytes from the received chunks. Bytes within a single chunk are returned as a
     * view into it, and bytes spanning several chunks are copied into a new buffer.
     *
     * @param {number} size - Number of bytes to read. Must not exceed the bytes available.
     * @returns {Uint8Array} The bytes read.
     * @private
     */
    take(size) {
        const first = this.chunks[this.chunkIndex];

        if (size === 0 || !first) {
            return new Uint8Array(0);
        }

        if (this.chunkOffset + size <= first.byteLength) {
            const data = first.subarray(this.chunkOffset, this.chunkOffset + size);
            this.skip(size);
            return data;
        }

        const data = new Uint8Array(size);
        let written = 0;
        while (written < size) {
            const chunk = this.chunks[this.chunkIndex];
            const count = Math.min(size - written, chunk.byteLength - this.chunkOffset);
            data.set(chunk.subarray(this.chunkOffset, this.chunkOffset + count), written);
            written += count;
            this.skip(count);
        }
        return data;
    }

    /**
     * Discard the next bytes from the received chunks, dropping chunks that have been fully read.
     *
     * @param {number} size - Number of bytes to discard. Must not exceed the bytes available.
     * @private
     */
    skip(size) {
        this.bytesAvailable -= size;
        this.chunkOffset += size;

        const chunks = this.chunks;
        while (this.chunkIndex < chunks.length && this.chunkOffset >= chunks[this.chunkIndex].byteLength) {
            this.chunkOffset -= chunks[this.chunkIndex].byteLength;
            this.chunkIndex++;
        }

        // remove the fully read chunks once they make up at least half of the queue, so the cost of
        // removing them is amortized over the chunks read, and they are not kept alive for long
        if (this.chunkIndex > 0 && this.chunkIndex * 2 >= chunks.length) {
            chunks.splice(0, this.chunkIndex);
            this.chunkIndex = 0;
        }
    }

    /**
     * Stop reading the archive and release the received data.
     *
     * @private
     */
    end() {
        this.ended = true;
        this.chunks.length = 0;
        this.chunkIndex = 0;
        this.chunkOffset = 0;
        this.bytesAvailable = 0;
    }
}

export { Untar };
