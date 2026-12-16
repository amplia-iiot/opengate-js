/**
 * 16.4 gave rejections a non-enumerable but OWN `message`. The web console's error parser collects
 * `$..message` with a JSONPath walker that tests `hasOwnProperty`, so it found that `message` too and
 * every toast repeated the platform's first error in front of the list ("HTTP 400: A", "A", "B").
 * Since 17.0.0 `message` is a getter on OpenGateError's prototype: readable, never an own property.
 */
import { describe, it, expect } from 'vitest';

import OpenGateError from '../../../src/util/OpenGateError';

/** What the console's `jsonpath(error, '$..message')` returns: every own `message`, depth first. */
function ownMessages(value, found = []) {
    if (value && typeof value === 'object') {
        for (const key of Object.getOwnPropertyNames(value)) {
            if (key === 'message') found.push(value[key]);
            else if (key !== 'stack') ownMessages(value[key], found);
        }
    }
    return found;
}

describe('the readable message of a rejection', () => {
    const error = new OpenGateError({ statusCode: 400, data: { errors: [{ message: 'A' }, { message: 'B' }] } });

    it('is readable', () => {
        expect(error.message).toBe('HTTP 400: A');
        expect(`${error}`).toBe('HTTP 400: A');
        expect(error.stack.split('\n')[0]).toBe('OpenGateError: HTTP 400: A');
    });

    it('is not an own property, so a JSONPath walk sees only the platform errors', () => {
        expect(Object.prototype.hasOwnProperty.call(error, 'message')).toBe(false);
        expect(Object.prototype.hasOwnProperty.call(error, 'name')).toBe(false);
        expect(ownMessages(error)).toEqual(['A', 'B']);
    });

    it('keeps an own message field where the library set one', () => {
        expect(ownMessages(new OpenGateError({ code: 500, message: 'OGAPI_FILE_NOT_CREATE' }))).toEqual(['OGAPI_FILE_NOT_CREATE']);
    });
});
