'use strict';

import BaseSearch from './BaseSearch';

/**
 * This class extends BaseSearch and allows requests to be made to any available resource in the OpenGate North
 * API.
 */
export default class Search extends BaseSearch {
    /**
     * @param {!InternalOpenGateAPI} ogapi - this is configuration about Opengate North API.
     * @param {!string} url - this define a specific resource to make the search
     * @param {object} filter - this is the filter
     * @param {object} limit - this is the pagination about the search
     * @param {object} sort - this defined parameters to order the result of search
     * @param {object} group
     * @param {object} select
     * @param {number} timeout - timeout in milliseconds
     * @param {object} [urlParams] - query parameters added to the request url
     */
    constructor(ogapi, url, filter, limit = { limit: {} }, sort, group, select, timeout, urlParams) {
        super(ogapi, 'search' + url, timeout);
        this._setUrlParameters(urlParams);
        this._postObj = Object.assign({}, filter, limit, group, select);
        if (typeof sort === 'object') {
            this._postObj = Object.assign({}, this._postObj, sort);
        }
    }

    _filter() {
        return this._postObj;
    }
}
