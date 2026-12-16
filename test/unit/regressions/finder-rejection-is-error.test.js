/**
 * 17.0.0: the rejections a finder builds itself (here a 204, read as "not found") are
 * OpenGateErrors too, not only the ones that come from a failed request.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createServer } from 'node:http';

import OpenGateAPI from '../../../opengate-api-npm';

let server;
let origin;

beforeAll(async () => {
    server = createServer((req, res) => {
        req.on('data', () => {});
        req.on('end', () => {
            res.writeHead(204);
            res.end();
        });
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    origin = `http://127.0.0.1:${server.address().port}`;
});

afterAll(() => new Promise(resolve => server.close(resolve)));

describe('a finder that finds nothing', () => {
    it('rejects with an OpenGateError carrying the same fields as before', async () => {
        const ogapi = new OpenGateAPI({ url: origin, apiKey: 'k', timeout: 2000, logger: false });
        const error = await ogapi
            .newDeviceFinder()
            .findByOrganizationAndId('o', 'missing')
            .then(
                () => {
                    throw new Error('expected a rejection');
                },
                e => e
            );

        expect(error).toBeInstanceOf(OpenGateAPI.OpenGateError);
        expect(Object.keys(error).sort()).toEqual(['error', 'statusCode']);
        expect(error.statusCode).toBe(404);
        expect(error.message).toMatch(/^HTTP 404/);
    });
});
