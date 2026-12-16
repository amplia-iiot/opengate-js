import { describe, it, expect } from 'vitest';

import OpenGateError from '../../../src/util/OpenGateError';
import OpenGateAPI, { OpenGateError as Exported } from '../../../opengate-api-npm';

describe('OpenGateError', () => {
    it('is an Error that keeps the fields of the old plain-object rejection', () => {
        const fields = { statusCode: 400, data: { errors: [{ code: 400, message: 'bad' }] }, headers: { a: '1' } };
        const error = new OpenGateError(fields);

        expect(error).toBeInstanceOf(Error);
        expect(error.name).toBe('OpenGateError');
        expect(typeof error.stack).toBe('string');
        expect(Object.keys(error)).toEqual(['statusCode', 'data', 'headers']);
        expect(JSON.parse(JSON.stringify(error))).toEqual(fields);
        expect({ ...error }).toEqual(fields);
        expect(error.message).toBe('HTTP 400: bad');
        expect(String(error)).toBe('HTTP 400: bad');
    });

    it('keeps a message field of its own, enumerable, as the old literals had it', () => {
        const error = new OpenGateError({ code: 500, message: 'OGAPI_FILE_NOT_CREATE' });
        expect(error.message).toBe('OGAPI_FILE_NOT_CREATE');
        expect(Object.keys(error)).toEqual(['code', 'message']);
        expect(JSON.parse(JSON.stringify(error))).toEqual({ code: 500, message: 'OGAPI_FILE_NOT_CREATE' });
    });

    it('reads the search shape {errors, statusCode} and the finder shape {error, statusCode}', () => {
        expect(new OpenGateError({ errors: [{ message: 'no' }], statusCode: 400 }).message).toBe('HTTP 400: no');
        expect(new OpenGateError({ error: 'OGAPI_404_NOT_FOUND', statusCode: 404 }).message).toBe('HTTP 404: OGAPI_404_NOT_FOUND');
    });

    it('from() wraps plain objects only', () => {
        const native = new TypeError('x');
        expect(OpenGateError.from(native)).toBe(native);
        expect(OpenGateError.from('OGAPI_CODE')).toBe('OGAPI_CODE');
        const plain = OpenGateError.from({ statusCode: 404 });
        expect(plain).toBeInstanceOf(OpenGateError);
        expect(OpenGateError.from(plain)).toBe(plain);
    });

    it('is reachable from the entry point, also as a static for CommonJS and the browser bundle', () => {
        expect(Exported).toBe(OpenGateError);
        expect(OpenGateAPI.OpenGateError).toBe(OpenGateError);
    });
});
