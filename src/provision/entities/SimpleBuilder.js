'use strict';

import HttpStatus from 'http-status-codes';
import BaseProvision from '../BaseProvision';
import q from 'q';
import _ from 'lodash';
import logger from '../../util/logger';
import parameterError from '../../util/parameterError';
import OpenGateError from '../../util/OpenGateError';

const ERROR_VALUE_NOT_ALLOWED = 'value is not allowed. The value should be formatted as follows: ';
const ERROR_DATASTREAM_NOT_ALLOWED = 'Datastream is not allowed';
const schema_base = '/og_basic_types.json';

/**
 * This class allows setting simple values.
 */
export default class SimpleBuilder extends BaseProvision {
    /**
     * Constructor
     * @param {!InternalOpenGateAPI} ogapi - this is ogapi instance
     * @param {!string} resource - this is the resource url where can be create/delete/update/read the entity
     * @param {!array} [allowedDatastreams] - Allowed datastreams to add into the new entity
     * @param {!array} [definedSchemas] - Jsonschema about all OpenGate specific types
     * @param {!Validator} [jsonSchemaValidator] - Json schema validator tool
     * @param {number} [timeout] - timeout in milliseconds
     */
    constructor(ogapi, resource, allowedDatastreams, definedSchemas, jsonSchemaValidator, timeout) {
        super(ogapi, '/organizations/' + resource, timeout);
        if (typeof this._getEntityKey !== 'function') {
            throw new Error('Must override method:  _getEntityKey');
        }
        this._setUrlParameters({
            flattened: true
        });
        this._entity = {};
        this._allowedDatastreams = allowedDatastreams;
        this._definedSchemas = definedSchemas;
        this._jsonSchemaValidator = jsonSchemaValidator;
    }

    _buildURL() {
        return this._resource + '/' + this._requireEntityKey();
    }

    /**
     * The entity key, or a refusal naming the datastream that would have provided it.
     *
     * Without this, an absent key reached the URL as the string 'null' and the request went out
     * against the wrong resource -- or, before `getEntityKey` stopped dereferencing undefined, died
     * as `Cannot read properties of undefined (reading '_value')`. That happened on a delete, where
     * the caller was told nothing had gone wrong and a device was left provisioned. Jira OUW-4885.
     *
     * @return {string} the entity key.
     * @throws {Error} OGAPI_ENTITY_KEY_REQUIRED, carrying the datastream in `parameter`.
     */
    _requireEntityKey() {
        const key = this.getEntityKey();
        if (key === null || key === undefined || key === '') {
            throw parameterError('OGAPI_ENTITY_KEY_REQUIRED', {
                parameter: typeof this._getEntityKeyId === 'function' ? this._getEntityKeyId() : 'the entity key datastream'
            });
        }
        return key;
    }

    _validate() {
        let _this = this;
        let errors = [];
        Object.keys(this._entity).forEach(function (_id) {
            if (_id != 'resourceType') {
                if (!_this._definedSchemas[_id]) {
                    throw new Error(ERROR_DATASTREAM_NOT_ALLOWED + ': ' + _id);
                }
                let jSchema = _this._definedSchemas[_id].value;
                if (_this._entity[_id].constructor === Array) {
                    _this._entity[_id].forEach(function (item) {
                        let value = item._value._current.value;
                        if (!_this._jsonSchemaValidator.validate(schema_base, value)) {
                            errors.push(_id + ' [' + value + '] ' + ERROR_VALUE_NOT_ALLOWED + JSON.stringify(jSchema));
                        }
                    });
                } else {
                    let value = _this._entity[_id]._value._current.value;
                    if (!_this._jsonSchemaValidator.validate(schema_base, value)) {
                        errors.push(_id + ' [' + value + '] ' + ERROR_VALUE_NOT_ALLOWED + JSON.stringify(jSchema));
                    }
                }
            }
        });

        if (errors.length > 0) {
            throw new Error(JSON.stringify(errors).replace(new RegExp('"', 'g'), ''));
        }
    }

    _composeElement() {
        this._validate();
        return this._entity;
    }

    /**
     * @return {string} - Entity identifier
     */
    getEntityKey() {
        // `_getEntityKey()` reads a datastream out of the entity, so it is *undefined* when that
        // datastream was never set -- not null. Comparing against null alone let undefined through
        // and the next dereference threw.
        const key = this._getEntityKey();
        if (key === null || key === undefined) return null;
        return key._value._current.value;
    }

    /**
     * Set new datastream value
     *
     * @param {!string} _id - Datastream identifier
     * @param {!objecr} val - Datastream value. If this value is null then datastream value will be removed.
     */
    with(_id, val) {
        if (val === undefined || val.length === 0) {
            // Si es un array vacío debe continuar
            if (!_.isArray(val)) {
                delete this._entity[_id];
                return this;
            }
        }

        if (
            this.getAllowedDatastreams().filter(function (ds) {
                return ds.identifier === _id;
            }).length !== 1
        ) {
            logger.warn(
                'Datastream not found or operations can not be performed on it. This value will be ignored. Datastream Name: ' + _id
            );
            return this;
        }
        this._entity[_id] = {
            _value: {
                _current: {
                    value: val
                }
            }
        };
        return this;
    }

    /**
     * @return {array} - Allowed Datastream definition array
     */
    getAllowedDatastreams() {
        return this._allowedDatastreams;
    }

    /**
     * Load the builder from an entity in flattened format.
     * @param {object} _flattenedEntityData - the entity, keyed by datastream identifier
     */
    initFromFlattened(_flattenedEntityData) {
        let _this = this;
        if (_flattenedEntityData && Object.keys(_flattenedEntityData).length > 0) {
            Object.keys(_flattenedEntityData).forEach(function (_id) {
                if (_id.toLowerCase().startsWith('provision')) {
                    var _content = _flattenedEntityData[_id];
                    if (Array.isArray(_content)) {
                        _content = _content[0];
                    }
                    _this.with(_id, _content._value._current.value);
                }
            });
        }
    }

    _initFromJson(_jsonEntityData, _path) {
        let _this = this;
        if (_jsonEntityData) {
            var keys = Object.keys(_jsonEntityData);
            keys.forEach(function (key) {
                var obj = _jsonEntityData[key];
                var _current = obj._current;
                var path = _path ? _path + '.' + key : key;
                if (_current) {
                    _this.with(path, _current.value);
                } else {
                    if (Array.isArray(obj)) {
                        _this._initFromJson(obj[0], path + '[]');
                    } else {
                        _this._initFromJson(obj, path);
                    }
                }
            });
        }
    }

    /**
     * Load the builder from an entity in JSON format.
     * @param {object} _jsonEntityData - the entity, with its `provision` object
     */
    initFromJson(_jsonEntityData) {
        let _this = this;
        var provision = {};
        if (_jsonEntityData && (provision = _jsonEntityData.provision)) {
            _this._initFromJson(provision, 'provision');
        }
    }

    /**
     * This invoke a request to OpenGate North API and the callback is managed by promises This function deletes a
     * provisioned entity
     * @return {Promise}
     * @property {function (result:object, statusCode:number)} then - When request it is OK
     * @property {function (error:string)} catch - When request it is NOK
     */
    deleteAll() {
        let defered = q.defer();
        let promise = defered.promise;
        this._setUrlParameters({
            full: true
        });
        this._ogapi.Napi.delete(this._buildURL(), this._timeout, this._getExtraHeaders(), this._getUrlParameters())
            .then(res => {
                if (res.statusCode === HttpStatus.OK) {
                    defered.resolve({
                        statusCode: res.statusCode
                    });
                } else {
                    defered.reject(new OpenGateError({
                        errors: res.errors,
                        statusCode: res.statusCode
                    }));
                }
            })
            .catch(error => {
                defered.reject(error);
            });
        return promise;
    }

    /**
     * This invoke a request to OpenGate North API and the callback is managed by promises This function updates a
     * provisioned entity
     * @return {Promise}
     * @property {function (result:object, statusCode:number)} then - When request it is OK
     * @property {function (error:string)} catch - When request it is NOK
     * @example
     *  ogapi.organizationsBuilder().update()
     */
    update() {
        var defered = q.defer();
        var promise = defered.promise;

        this._ogapi.Napi.put(
            this._buildURL(),
            this._composeUpdateElement(),
            this._timeout,
            this._getExtraHeaders(),
            this._getUrlParameters()
        )
            .then(res => {
                if (res.statusCode === 200) {
                    defered.resolve({
                        statusCode: res.statusCode
                    });
                } else if (res.status === 200) {
                    defered.resolve({
                        statusCode: res.status
                    });
                } else {
                    defered.reject(new OpenGateError({
                        errors: res.errors,
                        statusCode: res.statusCode
                    }));
                }
            })
            .catch(error => {
                defered.reject(error);
            });
        return promise;
    }

    /**
     * This invoke a request to OpenGate North API and the callback is managed by promises This function patches a
     * provisioned entity
     * @return {Promise}
     * @property {function (result:object, statusCode:number)} then - When request it is OK
     * @property {function (error:string)} catch - When request it is NOK
     * @example
     *  ogapi.organizationsBuilder().update()
     */
    patch() {
        var defered = q.defer();
        var promise = defered.promise;

        this._ogapi.Napi.patch(
            this._buildURL(),
            this._composeUpdateElement(),
            this._timeout,
            this._getExtraHeaders(),
            this._getUrlParameters()
        )
            .then(res => {
                if (res.statusCode === 200) {
                    defered.resolve({
                        statusCode: res.statusCode
                    });
                } else if (res.status === 200) {
                    defered.resolve({
                        statusCode: res.status
                    });
                } else {
                    defered.reject(new OpenGateError({
                        errors: res.errors,
                        statusCode: res.statusCode
                    }));
                }
            })
            .catch(error => {
                defered.reject(error);
            });
        return promise;
    }
}
