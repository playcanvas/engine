/**
 * File path API.
 *
 * @namespace
 */
const path = {
    /**
     * The character that separates path segments.
     *
     * @type {string}
     */
    delimiter: '/',

    /**
     * Join two or more sections of file path together, inserting a delimiter if needed.
     *
     * @param {...string} sections - Sections of the path to join.
     * @returns {string} The joined file path.
     * @example
     * const joinedPath = path.join('foo', 'bar');
     * console.log(joinedPath); // Prints 'foo/bar'
     * @example
     * const joinedPath = path.join('alpha', 'beta', 'gamma');
     * console.log(joinedPath); // Prints 'alpha/beta/gamma'
     */
    join(...sections) {
        let result = sections[0];

        for (let i = 0; i < sections.length - 1; i++) {
            const one = sections[i];
            const two = sections[i + 1];

            if (two[0] === path.delimiter) {
                result = two;
                continue;
            }

            if (one && two && one[one.length - 1] !== path.delimiter && two[0] !== path.delimiter) {
                result += (path.delimiter + two);
            } else {
                result += two;
            }
        }

        return result;
    },

    /**
     * Normalize the path by removing '.' and '..' instances.
     *
     * @param {string} pathname - The path to normalize.
     * @returns {string} The normalized path.
     */
    normalize(pathname) {
        const lead = pathname.startsWith(path.delimiter);
        const trail = pathname.endsWith(path.delimiter);

        const parts = pathname.split('/');
        const cleaned = [];

        for (let i = 0; i < parts.length; i++) {
            const part = parts[i];

            if (part === '' || part === '.') {
                continue;
            }

            if (part === '..') {
                if (cleaned.length > 0 && cleaned[cleaned.length - 1] !== '..') {
                    cleaned.pop();
                } else if (!lead) {
                    cleaned.push(part);
                }
                continue;
            }

            cleaned.push(part);
        }

        let result = cleaned.join(path.delimiter);

        if (lead) {
            result = path.delimiter + result;
        } else if (result === '' && (pathname === '.' || pathname.startsWith('./'))) {
            result = '.';
        }

        if (trail && result !== '' && !result.endsWith(path.delimiter)) {
            result += path.delimiter;
        }

        return result;
    },

    /**
     * Split the pathname path into a pair [head, tail] where tail is the final part of the path
     * after the last delimiter and head is everything leading up to that. tail will never contain
     * a slash.
     *
     * @param {string} pathname - The path to split.
     * @returns {string[]} The split path which is an array of two strings, the path and the
     * filename.
     */
    split(pathname) {
        const lastDelimiterIndex = pathname.lastIndexOf(path.delimiter);
        if (lastDelimiterIndex !== -1) {
            return [pathname.substring(0, lastDelimiterIndex), pathname.substring(lastDelimiterIndex + 1)];
        }
        return ['', pathname];
    },

    /**
     * Return the basename of the path. That is the second element of the pair returned by passing
     * path into {@link path.split}.
     *
     * @param {string} pathname - The path to process.
     * @returns {string} The basename.
     * @example
     * path.getBasename("/path/to/file.txt"); // returns "file.txt"
     * path.getBasename("/path/to/dir"); // returns "dir"
     */
    getBasename(pathname) {
        return path.split(pathname)[1];
    },

    /**
     * Get the directory name from the path. This is everything up to the final instance of
     * {@link path.delimiter}.
     *
     * @param {string} pathname - The path to get the directory from.
     * @returns {string} The directory part of the path.
     */
    getDirectory(pathname) {
        return path.split(pathname)[0];
    },

    /**
     * Return the extension of the path. The query string is ignored and the extension is taken
     * from the last path segment only, starting at its last dot. Returns an empty string if the
     * last segment has no dot.
     *
     * @param {string} pathname - The path to process.
     * @returns {string} The extension.
     * @example
     * path.getExtension("/path/to/file.txt"); // returns ".txt"
     * path.getExtension("/path/to/file.jpg"); // returns ".jpg"
     * path.getExtension("/path/to/file.txt?function=getExtension"); // returns ".txt"
     */
    getExtension(pathname) {
        // the extension belongs to the last path segment, without the query string. '#' is not
        // stripped, as this is also called with raw file names, which can contain it
        const name = pathname.split('?')[0].split('/').pop();
        const index = name.lastIndexOf('.');
        return index === -1 ? '' : name.slice(index);
    },

    /**
     * Check if a string s is relative path.
     *
     * @param {string} pathname - The path to process.
     * @returns {boolean} True if s doesn't start with slash and doesn't include colon and double
     * slash.
     *
     * @example
     * path.isRelativePath("file.txt"); // returns true
     * path.isRelativePath("path/to/file.txt"); // returns true
     * path.isRelativePath("./path/to/file.txt"); // returns true
     * path.isRelativePath("../path/to/file.jpg"); // returns true
     * path.isRelativePath("/path/to/file.jpg"); // returns false
     * path.isRelativePath("http://path/to/file.jpg"); // returns false
     */
    isRelativePath(pathname) {
        return pathname.charAt(0) !== '/' && pathname.match(/:\/\//) === null;
    },

    /**
     * Return the path without file name. If path is relative path, start with period.
     *
     * @param {string} pathname - The full path to process.
     * @returns {string} The path without a last element from list split by slash.
     * @example
     * path.extractPath("path/to/file.txt");    // returns "./path/to"
     * path.extractPath("./path/to/file.txt");  // returns "./path/to"
     * path.extractPath("../path/to/file.txt"); // returns "../path/to"
     * path.extractPath("/path/to/file.txt");   // returns "/path/to"
     */
    extractPath(pathname) {
        let result = '';
        const parts = pathname.split('/');
        let i = 0;

        if (parts.length > 1) {
            if (path.isRelativePath(pathname)) {
                if (parts[0] === '.') {
                    for (i = 0; i < parts.length - 1; ++i) {
                        result += (i === 0) ? parts[i] : `/${parts[i]}`;

                    }
                } else if (parts[0] === '..') {
                    for (i = 0; i < parts.length - 1; ++i) {
                        result += (i === 0) ? parts[i] : `/${parts[i]}`;
                    }
                } else {
                    result = '.';
                    for (i = 0; i < parts.length - 1; ++i) {
                        result += `/${parts[i]}`;
                    }
                }
            } else {
                for (i = 0; i < parts.length - 1; ++i) {
                    result += (i === 0) ? parts[i] : `/${parts[i]}`;
                }
            }
        }
        return result;
    }
};

export { path };
