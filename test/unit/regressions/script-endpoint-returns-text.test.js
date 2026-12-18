/**
 * OUW-4977: `newTimeseriesFunctionFinder().findByOrganizationAndName(org, name, true)` resolved with
 * `data: {}` instead of the script.
 *
 * Two things combined. `buildResponse` dropped `text` for any content type it did not recognise as
 * text (application/javascript among them), and the finders took `body`, always at least `{}`, to
 * mean "a parsed body", so they never reached `text` even when it was there (text/plain). The
 * browser build of superagent kept `text` and left `body` null, which is why this used to work there.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createServer } from 'node:http';

import OpenGateAPI from '../../../opengate-api-npm';
import { buildResponse, hasParsedBody } from '../../../src/util/http/response';

const SCRIPT = 'function run(ts) {\n    return ts;\n}\n';

let server;
let origin;
let contentType;

beforeAll(async () => {
    server = createServer((req, res) => {
        req.on('data', () => {});
        req.on('end', () => {
            if (req.url.endsWith('/script')) {
                res.writeHead(200, { 'Content-Type': contentType });
                res.end(SCRIPT);
            } else {
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end('{}');
            }
        });
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    origin = `http://127.0.0.1:${server.address().port}`;
});

afterAll(() => new Promise(resolve => server.close(resolve)));

const ogapi = () => new OpenGateAPI({ url: origin, apiKey: 'k', timeout: 2000, logger: false });

describe('a finder reading a script', () => {
    for (const type of ['application/javascript;charset=UTF-8', 'application/javascript', 'text/javascript', 'text/plain', 'application/octet-stream']) {
        it(`resolves with the script when it arrives as ${type}`, async () => {
            contentType = type;
            const result = await ogapi().newTimeseriesFunctionFinder().findByOrganizationAndName('org', 'fn', true);
            expect(result.statusCode).toBe(200);
            expect(result.data).toBe(SCRIPT);
        });
    }

    it('still resolves with an object when the JSON body is literally {}', async () => {
        const result = await ogapi().newTimeseriesFunctionFinder().findByOrganizationAndName('org', 'fn');
        expect(result.data).toEqual({});
    });
});

describe('hasParsedBody', () => {
    const raw = (type, text) => ({ status: 200, headers: { 'content-type': type }, text: text });

    it('is false for the placeholder left when nothing was parsed', () => {
        expect(hasParsedBody(buildResponse(raw('application/javascript', SCRIPT)))).toBe(false);
        expect(hasParsedBody(buildResponse(raw('text/plain', 'x')))).toBe(false);
    });

    it('is true for a parsed JSON body, even an empty object', () => {
        expect(hasParsedBody(buildResponse(raw('application/json', '{}')))).toBe(true);
        expect(hasParsedBody(buildResponse(raw('application/json', '{"a":1}')))).toBe(true);
    });

    it('is true for what a custom parser returned, and for a blob', () => {
        expect(hasParsedBody(buildResponse({ ...raw('text/csv', 'a'), parser: () => ({}) }))).toBe(true);
        expect(hasParsedBody(buildResponse({ ...raw('image/png'), asBlob: true, blob: { size: 1 } }))).toBe(true);
    });

    it('is false for a missing or empty body', () => {
        expect(hasParsedBody(null)).toBe(false);
        expect(hasParsedBody(buildResponse(raw('application/json', '')))).toBe(false);
    });
});
