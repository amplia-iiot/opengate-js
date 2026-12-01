/**
 * `Napi.put` sends JSON, as it always did, but no longer overwrites a Content-Type the caller names:
 * the File Server replaces a file with a raw body whose type is the file's own.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createServer } from 'node:http';

import OpenGateAPI from '../../../opengate-api-npm';

let server;
let origin;
const seen = [];

beforeAll(async () => {
    server = createServer((req, res) => {
        const chunks = [];
        req.on('data', chunk => chunks.push(chunk));
        req.on('end', () => {
            seen.push({ type: req.headers['content-type'], body: Buffer.concat(chunks).toString() });
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end('{}');
        });
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    origin = `http://127.0.0.1:${server.address().port}`;
});

afterAll(() => new Promise(resolve => server.close(resolve)));

const napi = () => new OpenGateAPI({ url: origin, apiKey: 'k', timeout: 2000, south: { url: origin } }).Napi;

describe('Napi.put', () => {
    it('sends JSON when the caller names no type', async () => {
        await napi().put('provision/x', { a: 1 });
        await napi().put('provision/x', { a: 1 }, undefined, { 'X-Other': '1' });
        expect(seen.splice(0)).toEqual([
            { type: 'application/json', body: '{"a":1}' },
            { type: 'application/json', body: '{"a":1}' }
        ]);
    });

    it('keeps the type the caller names, in any case', async () => {
        await napi().put('x', 'a,b', undefined, { 'content-type': 'text/csv' }, undefined, 'file-server');
        expect(seen.splice(0)).toEqual([{ type: 'text/csv', body: 'a,b' }]);
    });

    it('does not modify the headers object it is given', async () => {
        const headers = { 'X-Other': '1' };
        await napi().put('provision/x', {}, undefined, headers);
        expect(headers).toEqual({ 'X-Other': '1' });
        seen.splice(0);
    });
});
