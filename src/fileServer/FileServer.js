'use strict';

import FileServerSpace, { FILE_SERVER_BASE_URL } from './FileServerSpace';

/**
 * Writes in the File Server: uploads and replaces files, creates folders, extracts archives,
 * deletes, moves and copies. It also opens and closes the browser session (`openSession`).
 *
 * Choose the space first -- `inOrganization(organization, section)`, `inLab()` or
 * `inGlobal(section)` -- and then call the operation with the path, "/" between folders.
 *
 * Creating and replacing are separate on purpose, as in the server: `upload` and `extract` never
 * replace (409 if the path exists) and `replace` and `extractOver` never create (404 if it does
 * not). Every promise resolves with `{ data, statusCode }`.
 * @example
 *  ogapi.fileServerBuilder().inOrganization('my-org', 'shared').upload('reports/q3.csv', csvText, 'text/csv')
 */
export default class FileServer extends FileServerSpace {
    /**
     * Uploads a new file; it never replaces one (409, code 0x1634). Missing parent folders are
     * created, and readers never see half of the file.
     * Resolves with `{ path, size, md5, mimetype }`.
     * @param {!string} path - the new file.
     * @param {!(string|Blob|ArrayBuffer|ArrayBufferView)} content - its content: a string, a Blob or File, or bytes (a Buffer in Node).
     * @param {string} [contentType] - by default the server takes the type from the extension.
     * @return {Promise}
     */
    upload(path, content, contentType) {
        return this._send('post', path, content, contentType, {});
    }

    /**
     * Replaces an existing file; it never creates one (404). Readers see the old file or the new
     * one, never half of it. A folder cannot be replaced by a file (409).
     * Resolves with `{ path, size, md5, mimetype }`.
     * @param {!string} path - the file.
     * @param {!(string|Blob|ArrayBuffer|ArrayBufferView)} content - its new content.
     * @param {string} [contentType] - by default the server takes the type from the extension.
     * @return {Promise}
     */
    replace(path, content, contentType) {
        return this._send('put', path, content, contentType, {});
    }

    /**
     * Creates a folder and its parents. If it exists the answer is 409 (code 0x1634).
     * @param {!string} path - the folder.
     * @return {Promise}
     */
    createFolder(path) {
        _checkPath(path);
        return this._write('post', path, undefined, undefined, { mkdir: true });
    }

    /**
     * Extracts an archive (zip, tar, tar.gz or tar.bz2) in a folder, created if missing. If any
     * file of the archive exists nothing is written (409, code 0x1634; the error context counts the
     * conflicts and names a few). Resolves with `{ path, files, bytes }`.
     * @param {string} path - the folder; the root when empty.
     * @param {!(Blob|ArrayBuffer|ArrayBufferView)} archive - the archive.
     * @return {Promise}
     */
    extract(path, archive) {
        return this._send('post', path || '', archive, undefined, { extract: true }, true);
    }

    /**
     * Extracts an archive over an existing folder (404 if it does not exist): its files replace
     * those with the same path, the others are created, and files of the folder that are not in
     * the archive are kept. Resolves with `{ path, files, bytes, created, replaced }`.
     * @param {string} path - the folder; the root when empty.
     * @param {!(Blob|ArrayBuffer|ArrayBufferView)} archive - the archive.
     * @return {Promise}
     */
    extractOver(path, archive) {
        return this._send('put', path || '', archive, undefined, { extract: true }, true);
    }

    /**
     * Deletes a file, or a folder with everything under it when `recursive` is true (a folder
     * without it answers 409). The root of a space is never deleted. `recursive` is always sent,
     * false when it is not given.
     * @example
     *  ogapi.fileServerBuilder().inLab().delete('old-runs', { recursive: true })
     * @param {!string} path - the file or folder.
     * @param {{recursive: boolean}} [options] - recursive defaults to false.
     * @return {Promise}
     */
    delete(path, options) {
        _checkPath(path);
        const recursive = options && options.recursive !== undefined ? options.recursive : false;
        if (typeof recursive !== 'boolean') throw new Error('OGAPI: recursive must be a boolean');
        return this._ogapi.Napi.delete(
            this._spaceUrl(),
            this._timeout,
            undefined,
            this._parameters(path, { recursive: recursive }),
            undefined,
            FILE_SERVER_BASE_URL
        ).then(_asData);
    }

    /**
     * Moves or renames a file or folder within the same space and section; instant and atomic,
     * also for folders. The destination is never replaced (409), and its parents are created.
     *
     * Needs `inOrganization`: the organization goes in the URL. A string is a path in that section;
     * an object `{ space, org, section, path }` reaches the Data Lab folder (`space: 'lab'`) or a
     * global space (`space: 'global'`). Services that keep the old path stop finding it.
     * Resolves with `{ path }`.
     * @example
     *  ogapi.fileServerBuilder().inOrganization('my-org', 'shared').move('reports/draft.pdf', 'reports/2026/final.pdf')
     * @param {!(string|object)} from - the origin.
     * @param {!(string|object)} to - the destination, which must not exist.
     * @return {Promise}
     */
    move(from, to) {
        return this._operation('move', from, to);
    }

    /**
     * Copies a file or folder, also to another section, organization (`to.org`, for a member of
     * both), global space or the Data Lab folder. All or nothing; the destination is never replaced
     * (409). It has the size limits of an extraction (413).
     *
     * Needs `inOrganization`, and takes `from` and `to` as `move` does.
     * Resolves with `{ path, files, bytes }`.
     * @example
     *  ogapi.fileServerBuilder().inOrganization('my-org', 'shared').copy('datasets/sales.csv', { space: 'lab', path: 'data/sales.csv' })
     * @param {!(string|object)} from - the origin.
     * @param {!(string|object)} to - the destination, which must not exist.
     * @return {Promise}
     */
    copy(from, to) {
        return this._operation('copy', from, to);
    }

    /**
     * Opens the browser session of the File Server: the server validates the JWT of the client (or
     * the OIDC access token, with single sign-on) and answers with the `fs_session` cookie, which
     * expires with the token. From then on the browser sends only the cookie, also from what it loads
     * by itself: an `img src` or a JavaScript module at a URL of `urlOf`. Load modules with
     * `<script type="module" crossorigin="use-credentials">`: a cross-origin `import()` does not send
     * the cookie.
     *
     * It needs the `jwt` option: an API key is never stored in a cookie, and the server would answer
     * 401. When the token is renewed, call `setCredentials({ jwt })` and open the session again. It
     * needs no space chosen, and a read-only client can open it too.
     * @example
     *  await ogapi.fileServerBuilder().openSession();
     *  img.src = ogapi.newFileServerFinder().inOrganization('my-org', 'shared').urlOf('logos/acme.png');
     * @return {Promise} resolves with `{ data: undefined, statusCode: 204 }`.
     */
    openSession() {
        if (!this._ogapi.Napi._options.jwt) {
            throw new Error('OGAPI: openSession needs the jwt option: the File Server never keeps an API key in a cookie');
        }
        return this._session('POST');
    }

    /**
     * Closes the browser session: the server removes the `fs_session` cookie. It needs no
     * credentials and no space chosen.
     * @return {Promise} resolves with `{ data: undefined, statusCode: 204 }`.
     */
    closeSession() {
        return this._session('DELETE');
    }

    /** @private */
    _session(method) {
        return this._ogapi.Napi._sessionRequest(method, 'session', this._timeout, FILE_SERVER_BASE_URL).then(response => ({
            data: undefined,
            statusCode: response.statusCode
        }));
    }

    /** @private */
    _operation(name, from, to) {
        if (this._space !== 'org') {
            throw new Error('OGAPI: ' + name + ' needs inOrganization(organization, section): the organization goes in the URL');
        }
        const body = { from: this._end(from, 'from', true), to: this._end(to, 'to', false) };
        return this._ogapi.Napi.post(
            'orgs/' + this._organization + '/ops/' + name,
            body,
            this._timeout,
            undefined,
            undefined,
            FILE_SERVER_BASE_URL
        ).then(_asData);
    }

    /**
     * An end of a move or copy. A string is a path in the section of this builder; an object is
     * sent as it is, with that section when it says no space and no section.
     * @private
     */
    _end(end, name, isOrigin) {
        if (typeof end === 'string') {
            _checkPath(end, name);
            return isOrigin ? { section: this._section, path: end } : { path: end };
        }
        if (!end || typeof end !== 'object')
            throw new Error('OGAPI: ' + name + ' must be a path or an object { space, org, section, path }');
        _checkPath(end.path, name + '.path');
        const out = Object.assign({}, end);
        if (isOrigin && !out.space && !out.section) out.section = this._section;
        return out;
    }

    /** @private */
    _send(method, path, content, contentType, extra, isArchive) {
        if (!isArchive) _checkPath(path);
        _checkContent(content, isArchive ? 'archive' : 'content');
        if (contentType !== undefined && (typeof contentType !== 'string' || !contentType.length)) {
            throw new Error('OGAPI: contentType must be a non-empty string');
        }
        // application/octet-stream is what tells the server to take the type from the extension.
        // Left unset, a string would go out as a form.
        const headers = { 'Content-Type': contentType || 'application/octet-stream' };
        return this._write(method, path, content, headers, extra);
    }

    /** @private */
    _write(method, path, body, headers, extra) {
        return this._ogapi.Napi[method](
            this._spaceUrl(),
            body,
            this._timeout,
            headers,
            this._parameters(path, extra),
            FILE_SERVER_BASE_URL
        ).then(_asData);
    }
}

function _asData(response) {
    return { data: response.body, statusCode: response.statusCode };
}

function _checkPath(path, name) {
    if (typeof path !== 'string' || !path.replace(/\/+/g, '').length) {
        throw new Error('OGAPI: ' + (name || 'path') + ' must be a non-empty string, not the root');
    }
}

function _checkContent(content, name) {
    const isBlob = typeof Blob !== 'undefined' && content instanceof Blob;
    const isBytes = content instanceof ArrayBuffer || ArrayBuffer.isView(content);
    if (isBlob || isBytes || (typeof content === 'string' && name === 'content')) return;
    throw new Error(
        'OGAPI: ' +
            name +
            ' must be ' +
            (name === 'content' ? 'a string, ' : '') +
            'a Blob or File, an ArrayBuffer or a typed array (a Buffer in Node)'
    );
}
