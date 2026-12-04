'use strict';

/**
 * The sections of an organization in the File Server. Each one also exists as a global space in the
 * environments that configure it.
 */
export const FILE_SERVER_SECTION_ENUM = ['shared', 'ai', 'lib-fe', 'lib-be'];

/** Prefix of every File Server URL, instead of the `north/v80` of the North API. */
export const FILE_SERVER_BASE_URL = 'file-server';

/**
 * What the File Server builder and finder share: the space they work in -- a section of an
 * organization, the caller's Data Lab folder or the global space of a section -- and the URL of a
 * path inside it.
 *
 * A space has to be chosen before any request: `inOrganization`, `inLab` or `inGlobal`.
 */
export default class FileServerSpace {
    /**
     * @param {InternalOpenGateAPI} ogapi - Reference to the API object.
     */
    constructor(ogapi) {
        this._ogapi = ogapi;
        this._space = undefined;
        this._organization = undefined;
        this._section = undefined;
        this._timeout = undefined;
    }

    /**
     * Works on a section of an organization: /file-server/orgs/{organization}/data/{section}.
     * @example
     *  ogapi.newFileServerFinder().inOrganization('my-org', 'shared')
     * @param {!string} organization - name of the organization.
     * @param {!string} section - one of shared, ai, lib-fe or lib-be.
     * @return {this}
     */
    inOrganization(organization, section) {
        this._space = 'org';
        this._organization = _checkName(organization, 'organization');
        this._section = _checkName(section, 'section');
        return this;
    }

    /**
     * Works on the Data Lab folder of the caller: /file-server/lab. Only its owner gets in.
     * @example
     *  ogapi.newFileServerFinder().inLab()
     * @return {this}
     */
    inLab() {
        this._space = 'lab';
        this._organization = undefined;
        this._section = undefined;
        return this;
    }

    /**
     * Works on the global space of a section, common to every organization:
     * /file-server/global/{section}. Usually anyone reads it and only root writes it.
     * @example
     *  ogapi.newFileServerFinder().inGlobal('lib-fe')
     * @param {!string} section - one of shared, ai, lib-fe or lib-be.
     * @return {this}
     */
    inGlobal(section) {
        this._space = 'global';
        this._organization = undefined;
        this._section = _checkName(section, 'section');
        return this;
    }

    /**
     * Timeout of the requests, in milliseconds; -1 for none. By default, the one of the client,
     * which is usually too short to upload or download a large file.
     * @param {!number} timeout
     * @return {this}
     */
    withTimeout(timeout) {
        if (typeof timeout !== 'number' || isNaN(timeout)) {
            throw new Error('OGAPI: timeout must be a number of milliseconds, or -1 for none');
        }
        this._timeout = timeout;
        return this;
    }

    /**
     * The absolute URL of a path with the path inside the URL, for what a browser loads by itself:
     * an `img src`, or JavaScript modules that import each other with relative paths. The browser
     * sends credentials with it only after `fileServerBuilder().openSession()`. Only reads are served on these URLs.
     * @example
     *  ogapi.newFileServerFinder().inOrganization('my-org', 'lib-fe').urlOf('widgets/chart.js')
     * @param {string} [path] - path inside the space; the root when left out.
     * @return {string}
     */
    urlOf(path) {
        const encoded = _segments(path).map(encodeURIComponent).join('/');
        const base = String(this._ogapi.Napi._options.url).replace(/\/+$/, '');
        return base + '/' + FILE_SERVER_BASE_URL + '/' + this._spaceUrl() + (encoded ? '/' + encoded : '');
    }

    /**
     * @return {string} the URL of the space, relative to the File Server base.
     * @private
     */
    _spaceUrl() {
        switch (this._space) {
            case 'org':
                return 'orgs/' + this._organization + '/data/' + this._section;
            case 'lab':
                return 'lab';
            case 'global':
                return 'global/' + this._section;
            default:
                throw new Error('OGAPI: choose the space first, with inOrganization(organization, section), inLab() or inGlobal(section)');
        }
    }

    /**
     * @param {string} [path]
     * @param {object} [extra] - more query parameters; those left undefined are not sent.
     * @return {object} the query parameters of a request on `path`.
     * @private
     */
    _parameters(path, extra) {
        const parameters = {};
        if (path !== undefined && path !== null) {
            if (typeof path !== 'string') throw new Error('OGAPI: path must be a string');
            parameters.path = path;
        }
        Object.keys(extra || {}).forEach(key => {
            if (extra[key] !== undefined && extra[key] !== null) parameters[key] = extra[key];
        });
        return Object.keys(parameters).length ? parameters : undefined;
    }
}

function _checkName(value, name) {
    if (typeof value !== 'string' || !value.length) {
        throw new Error('OGAPI: ' + name + ' must be a non-empty string');
    }
    if (value.indexOf('/') !== -1) {
        throw new Error('OGAPI: ' + name + ' cannot contain "/"');
    }
    return value;
}

function _segments(path) {
    if (path === undefined || path === null) return [];
    if (typeof path !== 'string') throw new Error('OGAPI: path must be a string');
    return path.split('/').filter(segment => segment.length);
}
