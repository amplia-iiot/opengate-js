'use strict';

/** What a rejection says when nothing better is known; never repeated in its `message`. */
export const BROKEN = 'OGAPI: Something is broken. Please contact with your administrator.';

/**
 * The readable text for a rejection's fields: the platform's first error, why no answer arrived,
 * or the library's own code (`OGAPI_…`).
 * @param {object} fields
 * @return {string}
 */
function describe(fields) {
    const errors =
        fields.data && Array.isArray(fields.data.errors) ? fields.data.errors : Array.isArray(fields.errors) ? fields.errors : [];
    const first = errors[0] || {};
    if (fields.reason === 'invalid-path' || fields.reason === 'read-only') {
        return first.message || 'OGAPI: ' + fields.reason;
    }
    if (fields.reason) {
        const why = fields.cause && fields.cause.message ? ': ' + fields.cause.message : '';
        return 'OGAPI: no response (' + fields.reason + ')' + why;
    }
    const known = first.message === BROKEN ? '' : first.message;
    const ownMessage = Object.prototype.hasOwnProperty.call(fields, 'message') ? fields.message : undefined;
    const own = typeof ownMessage === 'string' ? ownMessage : typeof fields.error === 'string' ? fields.error : '';
    const detail = known || first.description || own || (typeof fields.data === 'string' ? fields.data : '');
    const status = fields.statusCode !== undefined ? fields.statusCode : fields.code;
    if (status === undefined) {
        return detail || 'OGAPI: request failed';
    }
    return 'HTTP ' + status + (detail ? ': ' + detail : '');
}

/**
 * Every promise of this library rejects with an `OpenGateError`.
 *
 * It is an `Error` (stack trace, `instanceof Error`, `instanceof OpenGateError`), and it keeps the
 * fields a rejection always carried as its own enumerable properties: `statusCode`, `data`,
 * `headers`, `errors`, `reason`, `cause`, and the library's own `code`/`message` where a check
 * failed before any request. So it serialises, spreads and compares by keys exactly as the plain
 * objects of earlier versions did.
 *
 * `message` is the readable text (`HTTP 400: <the platform's first error>`), worked out from the
 * fields each time it is read. It is **not** an own property of the instance, on purpose: the web
 * console's error parser walks a rejection with JSONPath (`$..message`, `hasOwnProperty`), and an
 * own `message` made it repeat the platform's first error in front of the list (it did with 16.4's
 * non-enumerable own `message`). A rejection that carries a `message` field of its own (the
 * library's `OGAPI_…` codes) keeps it, own and enumerable, as before. `name` lives on the prototype
 * for the same reason. `toString()` returns the text alone, as in 16.4, not `OpenGateError: …`.
 */
export default class OpenGateError extends Error {
    /**
     * @param {object} [fields] - the rejection's fields, kept as own enumerable properties.
     */
    constructor(fields = {}) {
        super();
        for (const key of Object.keys(fields)) {
            Object.defineProperty(this, key, { value: fields[key], enumerable: true, writable: true, configurable: true });
        }
    }

    /**
     * @return {string} the readable text, or the rejection's own `message` field when it has one.
     */
    get message() {
        return describe(this);
    }

    /**
     * Assigning a message makes it the instance's own, as on any Error.
     * @param {string} value
     */
    set message(value) {
        Object.defineProperty(this, 'message', { value: value, writable: true, configurable: true });
    }

    /**
     * @return {string} the readable text alone.
     */
    toString() {
        return this.message;
    }

    /**
     * Turns any rejection into an `OpenGateError`; one that already is one is returned as it is, and a
     * native Error or a string is not touched.
     * @param {*} rejection
     * @return {*}
     */
    static from(rejection) {
        if (rejection instanceof OpenGateError || rejection instanceof Error) {
            return rejection;
        }
        if (rejection !== null && typeof rejection === 'object') {
            return new OpenGateError(rejection);
        }
        return rejection;
    }
}

Object.defineProperty(OpenGateError.prototype, 'name', { value: 'OpenGateError', writable: true, configurable: true });
