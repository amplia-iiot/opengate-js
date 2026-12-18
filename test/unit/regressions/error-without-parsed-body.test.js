/**
 * A failing response whose body is not JSON -- the HTML page nginx answers a 502 with, a plain-text
 * 503 -- rejected with `data: {}`. NorthAmpliaREST took `err.response.body` as "the server sent an
 * error body", but buildResponse leaves a `{}` placeholder there when it parsed nothing. The caller got
 * no `errors` to read, where a timeout or a refused connection gives the library's own
 * `{errors: [{code, message}]}`.
 *
 * Same placeholder trap as OUW-4977 (script-endpoint-returns-text.test.js), on the error path.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createServer } from 'node:http';

import OpenGateAPI from '../../../opengate-api-npm';
import { BROKEN } from '../../../src/util/OpenGateError';

let server;
let origin;

beforeAll(async () => {
    server = createServer((req, res) => {
        req.on('data', () => {});
        req.on('end', () => {
            if (req.url.endsWith('/html-502')) {
                res.writeHead(502, { 'Content-Type': 'text/html' });
                res.end('<html><body><h1>502 Bad Gateway</h1></body></html>');
            } else if (req.url.endsWith('/text-503')) {
                res.writeHead(503, { 'Content-Type': 'text/plain' });
                res.end('Service Unavailable');
            } else if (req.url.endsWith('/json-404')) {
                res.writeHead(404, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ errors: [{ code: 404, message: 'nope' }] }));
            } else {
                res.writeHead(400, { 'Content-Type': 'application/json' });
                res.end('{}');
            }
        });
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    origin = `http://127.0.0.1:${server.address().port}`;
});

afterAll(() => new Promise(resolve => server.close(resolve)));

const rejectionOf = path =>
    new OpenGateAPI({ url: origin, apiKey: 'k', timeout: 2000 }).Napi.get(path).then(
        () => {
            throw new Error('expected a rejection');
        },
        rejection => rejection
    );

describe('a failing response with no JSON body', () => {
    for (const [path, status] of [
        ['html-502', 502],
        ['text-503', 503]
    ]) {
        it(`rejects a ${status} with the library's own errors, not an empty object`, async () => {
            const rejection = await rejectionOf(path);
            expect(rejection.statusCode).toBe(status);
            expect(rejection.data).toEqual({ errors: [{ code: status, message: BROKEN }] });
            // BROKEN is never repeated in `message`; the status is what it can say.
            expect(rejection.message).toBe(`HTTP ${status}`);
        });
    }
});

describe('a failing response with a JSON body', () => {
    it("keeps the server's errors", async () => {
        const rejection = await rejectionOf('json-404');
        expect(rejection.data).toEqual({ errors: [{ code: 404, message: 'nope' }] });
    });

    it('keeps a JSON body that is literally {}', async () => {
        const rejection = await rejectionOf('json-empty-object');
        expect(rejection.statusCode).toBe(400);
        expect(rejection.data).toEqual({});
    });
});
