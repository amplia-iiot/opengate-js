'use strict';

import FileServerSpace, { FILE_SERVER_BASE_URL } from './FileServerSpace';

const TYPES = ['file', 'dir'];
const SORTS = ['name', 'size', 'modified'];
const ORDERS = ['asc', 'desc'];

/**
 * Reads the File Server: lists folders, downloads files and folders, and reads their metadata.
 *
 * Choose the space first -- `inOrganization(organization, section)`, `inLab()` or
 * `inGlobal(section)` -- and then call a `find...`, `download...` or `exists` with the path, "/"
 * between folders. An absent or empty path is the root of the space.
 *
 * Every promise resolves with `{ data, statusCode }`, plus `headers` on downloads. A path that
 * does not exist and one the caller cannot see both reject with 404: the server does not tell
 * which.
 * @example
 *  ogapi.newFileServerFinder().inOrganization('my-org', 'shared').withType('file').findFolder('reports/2026')
 */
export default class FileServerFinder extends FileServerSpace {
    /**
     * @param {InternalOpenGateAPI} ogapi - Reference to the API object.
     */
    constructor(ogapi) {
        super(ogapi);
        this._filters = {};
    }

    /**
     * Lists only the entries whose name contains this text, ignoring case.
     * @param {!string} name
     * @return {FileServerFinder}
     */
    withName(name) {
        if (typeof name !== 'string') throw new Error('OGAPI: name must be a string');
        this._filters.name = name;
        return this;
    }

    /**
     * Lists only files or only folders.
     * @param {!string} type - file or dir.
     * @return {FileServerFinder}
     */
    withType(type) {
        _checkOneOf(type, TYPES, 'type');
        this._filters.type = type;
        return this;
    }

    /**
     * Lists only the entries modified at or after this time.
     * @param {!(Date|string)} date - a Date, or an RFC 3339 string.
     * @return {FileServerFinder}
     */
    withModifiedFrom(date) {
        this._filters.modifiedFrom = _toRfc3339(date, 'modifiedFrom');
        return this;
    }

    /**
     * Lists only the entries modified before this time.
     * @param {!(Date|string)} date - a Date, or an RFC 3339 string.
     * @return {FileServerFinder}
     */
    withModifiedTo(date) {
        this._filters.modifiedTo = _toRfc3339(date, 'modifiedTo');
        return this;
    }

    /**
     * Sorts the listing; ties are sorted by name. By default, by name ascending.
     * @param {!string} key - name, size or modified.
     * @param {string} [order] - asc (default) or desc.
     * @return {FileServerFinder}
     */
    withSort(key, order) {
        _checkOneOf(key, SORTS, 'sort');
        this._filters.sort = key;
        if (order !== undefined) {
            _checkOneOf(order, ORDERS, 'order');
            this._filters.order = order;
        }
        return this;
    }

    /**
     * Whether folders go before files, whatever the sort. By default, they do.
     * @param {!boolean} dirsFirst
     * @return {FileServerFinder}
     */
    withDirsFirst(dirsFirst) {
        if (typeof dirsFirst !== 'boolean') throw new Error('OGAPI: dirsFirst must be a boolean');
        this._filters.dirsFirst = dirsFirst;
        return this;
    }

    /**
     * The page of the listing, from 1.
     * @param {!number} page
     * @return {FileServerFinder}
     */
    withPage(page) {
        _checkPositiveInteger(page, 'page');
        this._filters.page = page;
        return this;
    }

    /**
     * Entries per page. The default and the maximum are configured in each environment (1000 unless
     * changed); above the maximum the server answers 400.
     * @param {!number} size
     * @return {FileServerFinder}
     */
    withSize(size) {
        _checkPositiveInteger(size, 'size');
        this._filters.size = size;
        return this;
    }

    /**
     * Lists a folder, with the filters, sort and page set on this finder. Resolves with
     * `{ entries: [{ name, type, size, modified }], page: { number, size }, summary: { files, dirs } }`;
     * `entries` is empty after the last page. The root of a section that has never been written
     * lists empty.
     * @example
     *  ogapi.newFileServerFinder().inLab().withSort('modified', 'desc').withSize(50).findFolder('notebooks')
     * @param {string} [path] - the folder; the root when left out.
     * @return {Promise}
     */
    findFolder(path) {
        return this._get(path, {}, { Accept: 'application/json' }, false).then(_asData);
    }

    /**
     * The whole listing of a folder as CSV text (name, type, size, modified), with the filters and
     * sort of this finder but without pages.
     * @param {string} [path] - the folder; the root when left out.
     * @return {Promise}
     */
    findFolderAsCsv(path) {
        const filters = Object.assign({}, this._filters);
        delete filters.page;
        delete filters.size;
        return this._request('GET', path, filters, { Accept: 'text/csv' }, false).then(response => ({
            data: response.text,
            statusCode: response.statusCode
        }));
    }

    /**
     * The metadata of a file: `{ name, size, modified, mimetype }`.
     * @param {!string} path - the file.
     * @return {Promise}
     */
    findMetadata(path) {
        return this._request('GET', path, { meta: true }, { Accept: 'application/json' }, false).then(_asData);
    }

    /**
     * Downloads a file. `data` is a Blob in a browser and a Buffer in Node; `headers` carries the
     * `etag` to send back as `ifNoneMatch`, and `content-range` for a range. With `ifNoneMatch`
     * and a file that has not changed, it resolves with statusCode 304 and no data.
     * @example
     *  ogapi.newFileServerFinder().inOrganization('my-org', 'shared').download('reports/q3.pdf', { range: 'bytes=0-99' })
     * @param {!string} path - the file.
     * @param {{range: string, ifNoneMatch: string}} [options] - Range (RFC 9110) and the ETag of a previous download.
     * @return {Promise}
     */
    download(path, options) {
        const opts = options || {};
        const headers = {};
        if (opts.range !== undefined) headers.Range = opts.range;
        if (opts.ifNoneMatch !== undefined) headers['If-None-Match'] = opts.ifNoneMatch;
        return this._request('GET', path, {}, headers, true).then(_asDownload, rejection => {
            if (rejection && rejection.statusCode === 304) {
                return { data: undefined, statusCode: 304, headers: rejection.headers || {} };
            }
            throw rejection;
        });
    }

    /**
     * Downloads a folder as a zip, built while it is sent. `data` is a Blob in a browser and a
     * Buffer in Node.
     * @param {string} [path] - the folder; the root when left out.
     * @return {Promise}
     */
    downloadZip(path) {
        return this._request('GET', path, { download: true }, { Accept: 'application/zip' }, true).then(_asDownload);
    }

    /**
     * Whether a path exists and the caller can read it, with a HEAD. A path without access counts
     * as missing: the server answers 404 for both. Other errors reject.
     * @param {string} [path] - a file or a folder; the root when left out.
     * @return {Promise<boolean>}
     */
    exists(path) {
        return this._request('HEAD', path, {}, undefined, false).then(
            () => true,
            rejection => {
                if (rejection && rejection.statusCode === 404) return false;
                throw rejection;
            }
        );
    }

    /**
     * The global spaces the caller can read, and whether it can write in them:
     * `[{ section, write }]`. It needs no space chosen.
     * @return {Promise}
     */
    findGlobalSpaces() {
        return this._ogapi.Napi.get('global', this._timeout, undefined, undefined, false, FILE_SERVER_BASE_URL).then(_asData);
    }

    /** @private */
    _get(path, extra, headers, asBlob) {
        return this._request('GET', path, Object.assign({}, this._filters, extra), headers, asBlob);
    }

    /** @private */
    _request(method, path, extra, headers, asBlob) {
        const url = this._spaceUrl();
        const parameters = this._parameters(path, extra);
        const napi = this._ogapi.Napi;
        if (method === 'HEAD') return napi.head(url, this._timeout, headers, parameters, FILE_SERVER_BASE_URL);
        return napi.get(url, this._timeout, headers, parameters, asBlob, FILE_SERVER_BASE_URL);
    }
}

function _asData(response) {
    return { data: response.body, statusCode: response.statusCode };
}

function _asDownload(response) {
    return { data: response.body, statusCode: response.statusCode, headers: response.headers };
}

function _checkOneOf(value, allowed, name) {
    if (allowed.indexOf(value) === -1) {
        throw new Error('OGAPI: ' + name + ' must be one of ' + allowed.join(', '));
    }
}

function _checkPositiveInteger(value, name) {
    if (!Number.isInteger(value) || value < 1) throw new Error('OGAPI: ' + name + ' must be an integer from 1');
}

function _toRfc3339(date, name) {
    if (date instanceof Date) {
        if (isNaN(date.getTime())) throw new Error('OGAPI: ' + name + ' is an invalid Date');
        return date.toISOString();
    }
    if (typeof date === 'string' && date.length) return date;
    throw new Error('OGAPI: ' + name + ' must be a Date or an RFC 3339 string');
}
