'use strict';

import GenericFinder from '../GenericFinder';
import q from 'q';
import HttpStatus from 'http-status-codes';
import { VALUE_TYPES_ENUM } from './TYPES_ENUM';
import OpenGateError from '../util/OpenGateError';

/**
 * This class allows making GET requests to the TimeseriesFunctionsHelper resource in the OpenGate North API.
 */
export default class TimeseriesFunctionsHelper extends GenericFinder {
    /**
     * Constructor
     * @param {InternalOpenGateAPI} ogapi - Reference to the API object.
     */
    constructor(ogapi) {
        super(ogapi, 'timeseriesFunctions');
        this._jsHeaders = {
            accept: 'application/javascript'
        };
        this._mdHeaders = {
            accept: 'text/markdown'
        };
    }

    getValueTypes() {
        return VALUE_TYPES_ENUM;
    }

    /**
     * Performs a GET that returns documentation of private JavaScript functions from the rules service.
     * @test
     *   ogapi.newTimeseriesFunctionsHelper().getDocPrivateJavascriptFunctions();
     * @return {Promise}
     */
    getDocPrivateJavascriptFunctions() {
        this._setExtraHeaders(this._mdHeaders);
        this._id = 'doc/jsApi/internal';
        return this._execute();
    }
    /**
     * Performs a GET that returns documentation of JavaScript functions from the rules service.
     * @test
     *   ogapi.newTimeseriesFunctionsHelper().getDocJavascriptFunctions();
     * @return {Promise}
     */
    getDocJavascriptFunctions() {
        this._setExtraHeaders(this._mdHeaders);
        this._id = 'doc/jsApi/client';
        return this._execute();
    }

    /**
     * @return {Promise}
     * @private
     */
    _execute() {
        let defered = q.defer();
        let promise = defered.promise;
        let _error_not_found = this._error_not_found;
        this._api
            .get(this._composeUrl(), undefined, this._getExtraHeaders(), this._getUrlParameters())
            .then(req => {
                if (req.statusCode === 204) {
                    defered.reject(new OpenGateError({
                        error: _error_not_found,
                        statusCode: HttpStatus.NOT_FOUND
                    }));
                } else {
                    defered.resolve({
                        data: req,
                        statusCode: req.statusCode
                    });
                }
            })
            .catch(error => {
                defered.reject(error);
            });
        return promise;
    }
}
