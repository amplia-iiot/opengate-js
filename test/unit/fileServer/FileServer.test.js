/**
 * The File Server builder and finder, checked on the wire against a local server: the URL of each
 * space, the query parameters, the headers and the raw body that a file upload must carry.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import { createServer } from 'node:http';

import OpenGateAPI from '../../../opengate-api-npm';

let server;
let origin;
let seen;
let answer;

beforeAll(async () => {
    server = createServer((req, res) => {
        const chunks = [];
        req.on('data', chunk => chunks.push(chunk));
        req.on('end', () => {
            const url = new URL(req.url, 'http://x');
            seen.push({
                method: req.method,
                pathname: url.pathname,
                query: Object.fromEntries(url.searchParams),
                rawQuery: url.search,
                headers: req.headers,
                body: Buffer.concat(chunks)
            });
            const { status, type, body, headers, delay } = answer(req);
            setTimeout(() => {
                if (res.destroyed) return;
                res.writeHead(status, Object.assign(type ? { 'Content-Type': type } : {}, headers || {}));
                res.end(req.method === 'HEAD' ? undefined : body);
            }, delay || 0);
        });
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    origin = `http://127.0.0.1:${server.address().port}`;
});

afterAll(() => new Promise(resolve => server.close(resolve)));

beforeEach(() => {
    seen = [];
    answer = () => ({ status: 200, type: 'application/json', body: '{}' });
});

const client = extra => new OpenGateAPI({ url: origin, apiKey: 'k', timeout: 2000, south: { url: origin }, ...extra });
const json = (status, value) => () => ({ status, type: 'application/json', body: JSON.stringify(value) });

describe('the space of a request', () => {
    it('reaches a section of an organization, the Data Lab folder and a global space', async () => {
        const ogapi = client();
        await ogapi.newFileServerFinder().inOrganization('my-org', 'shared').findFolder('a');
        await ogapi.newFileServerFinder().inLab().findFolder('a');
        await ogapi.newFileServerFinder().inGlobal('lib-fe').findFolder('a');
        expect(seen.map(r => r.pathname)).toEqual([
            '/file-server/orgs/my-org/data/shared',
            '/file-server/lab',
            '/file-server/global/lib-fe'
        ]);
    });

    it('sends the path as a query parameter, with its slashes', async () => {
        await client().newFileServerFinder().inLab().findFolder('reports/2026 Q3/');
        expect(seen[0].query).toEqual({ path: 'reports/2026 Q3/' });
    });

    it('leaves the path out for the root', async () => {
        await client().newFileServerFinder().inLab().findFolder();
        expect(seen[0].rawQuery).toBe('');
    });

    it('refuses a request before a space is chosen', () => {
        expect(() => client().newFileServerFinder().findFolder('a')).toThrow(/inOrganization/);
        expect(seen).toEqual([]);
    });

    it('refuses an organization or a section with a slash', () => {
        expect(() => client().newFileServerFinder().inOrganization('a/b', 'shared')).toThrow(/organization/);
        expect(() => client().newFileServerFinder().inGlobal('')).toThrow(/section/);
    });

    it('builds the URL with the path inside, for what a browser loads', () => {
        const finder = client().newFileServerFinder().inOrganization('my-org', 'lib-fe');
        expect(finder.urlOf('/widgets/my chart.js')).toBe(origin + '/file-server/orgs/my-org/data/lib-fe/widgets/my%20chart.js');
        expect(client().newFileServerFinder().inLab().urlOf()).toBe(origin + '/file-server/lab');
    });
});

describe('FileServerFinder', () => {
    it('lists a folder with its filters, sort and page', async () => {
        const listing = { page: { number: 2, size: 10 }, summary: { files: 1, dirs: 0 }, entries: [] };
        answer = json(200, listing);
        const result = await client()
            .newFileServerFinder()
            .inOrganization('my-org', 'ai')
            .withName('ventas')
            .withType('file')
            .withModifiedFrom(new Date('2026-01-01T00:00:00Z'))
            .withModifiedTo('2026-02-01T00:00:00Z')
            .withSort('modified', 'desc')
            .withDirsFirst(false)
            .withPage(2)
            .withSize(10)
            .findFolder('datasets');

        expect(result).toEqual({ data: listing, statusCode: 200 });
        expect(seen[0].query).toEqual({
            path: 'datasets',
            name: 'ventas',
            type: 'file',
            modifiedFrom: '2026-01-01T00:00:00.000Z',
            modifiedTo: '2026-02-01T00:00:00Z',
            sort: 'modified',
            order: 'desc',
            dirsFirst: 'false',
            page: '2',
            size: '10'
        });
    });

    it('rejects filter values the server does not accept', () => {
        const finder = client().newFileServerFinder();
        expect(() => finder.withType('link')).toThrow(/file, dir/);
        expect(() => finder.withSort('owner')).toThrow(/name, size, modified/);
        expect(() => finder.withSort('name', 'up')).toThrow(/asc, desc/);
        expect(() => finder.withPage(0)).toThrow(/page/);
        expect(() => finder.withModifiedFrom(new Date('nope'))).toThrow(/invalid Date/);
    });

    it('lists as CSV without pages', async () => {
        answer = () => ({ status: 200, type: 'text/csv', body: 'name,type,size,modified\n' });
        const result = await client().newFileServerFinder().inLab().withName('a').withPage(3).withSize(5).findFolderAsCsv('x');
        expect(seen[0].headers.accept).toBe('text/csv');
        expect(seen[0].query).toEqual({ path: 'x', name: 'a' });
        expect(result).toEqual({ data: 'name,type,size,modified\n', statusCode: 200 });
    });

    it('reads the metadata of a file, without the listing filters', async () => {
        const meta = { name: 'q3.pdf', size: 3, modified: '2026-11-04T10:00:00Z', mimetype: 'application/pdf' };
        answer = json(200, meta);
        const result = await client().newFileServerFinder().inLab().withName('ignored').findMetadata('q3.pdf');
        expect(seen[0].query).toEqual({ path: 'q3.pdf', meta: 'true' });
        expect(result.data).toEqual(meta);
    });

    it('downloads a file as bytes, with Range and If-None-Match', async () => {
        answer = () => ({ status: 206, type: 'application/pdf', body: Buffer.from([1, 2, 3]), headers: { ETag: 'W/"1"' } });
        const result = await client()
            .newFileServerFinder()
            .inOrganization('o', 'shared')
            .download('q3.pdf', { range: 'bytes=0-2', ifNoneMatch: 'W/"0"' });
        expect(seen[0].headers.range).toBe('bytes=0-2');
        expect(seen[0].headers['if-none-match']).toBe('W/"0"');
        expect(result.statusCode).toBe(206);
        expect(Buffer.from(result.data)).toEqual(Buffer.from([1, 2, 3]));
        expect(result.headers.etag).toBe('W/"1"');
    });

    it('resolves a 304 rather than rejecting it', async () => {
        answer = () => ({ status: 304, headers: { ETag: 'W/"1"' } });
        const result = await client().newFileServerFinder().inLab().download('a.txt', { ifNoneMatch: 'W/"1"' });
        expect(result).toEqual({ data: undefined, statusCode: 304, headers: expect.objectContaining({ etag: 'W/"1"' }) });
    });

    it('downloads a folder as a zip', async () => {
        answer = () => ({ status: 200, type: 'application/zip', body: Buffer.from('PK') });
        const result = await client().newFileServerFinder().inLab().downloadZip('runs');
        expect(seen[0].query).toEqual({ path: 'runs', download: 'true' });
        expect(seen[0].headers.accept).toBe('application/zip');
        expect(Buffer.from(result.data).toString()).toBe('PK');
    });

    it('tells whether a path exists with a HEAD, and 404 is false', async () => {
        answer = req => ({ status: req.url.includes('missing') ? 404 : 200, type: 'application/json', body: '' });
        const finder = client().newFileServerFinder().inGlobal('shared');
        expect(await finder.exists('here')).toBe(true);
        expect(await finder.exists('missing')).toBe(false);
        expect(seen.map(r => r.method)).toEqual(['HEAD', 'HEAD']);
    });

    it('lets other errors of exists reject', async () => {
        answer = json(403, { errors: [{ code: '0x1650', message: 'not allowed' }] });
        await expect(client().newFileServerFinder().inLab().exists('a')).rejects.toMatchObject({ statusCode: 403 });
    });

    it('lists the global spaces without a space chosen', async () => {
        answer = json(200, [{ section: 'lib-fe', write: false }]);
        const result = await client().newFileServerFinder().findGlobalSpaces();
        expect(seen[0].pathname).toBe('/file-server/global');
        expect(result).toEqual({ data: [{ section: 'lib-fe', write: false }], statusCode: 200 });
    });

    it('works on a read-only client, HEAD included', async () => {
        const finder = client({ readOnly: true }).newFileServerFinder().inLab();
        await finder.findFolder('a');
        await finder.exists('a');
        expect(seen.map(r => r.method)).toEqual(['GET', 'HEAD']);
    });
});

describe('FileServer', () => {
    const uploaded = { path: 'a/b.csv', size: 3, md5: 'x', mimetype: 'text/csv' };

    it('uploads a string as the raw body, letting the server take the type from the extension', async () => {
        answer = json(201, uploaded);
        const result = await client().fileServerBuilder().inOrganization('my-org', 'shared').upload('a/b.csv', 'a,b');
        expect(seen[0]).toMatchObject({ method: 'POST', pathname: '/file-server/orgs/my-org/data/shared', query: { path: 'a/b.csv' } });
        expect(seen[0].headers['content-type']).toBe('application/octet-stream');
        expect(seen[0].body.toString()).toBe('a,b');
        expect(result).toEqual({ data: uploaded, statusCode: 201 });
    });

    it('uploads bytes untouched, with the given type', async () => {
        answer = json(201, uploaded);
        const bytes = Buffer.from([0, 255, 10, 13]);
        await client().fileServerBuilder().inLab().upload('img.png', bytes, 'image/png');
        expect(seen[0].headers['content-type']).toBe('image/png');
        expect(seen[0].body).toEqual(bytes);
    });

    it('uploads a Blob', async () => {
        answer = json(201, uploaded);
        await client()
            .fileServerBuilder()
            .inLab()
            .upload('a.txt', new Blob(['hello']));
        expect(seen[0].body.toString()).toBe('hello');
    });

    it('replaces with PUT, keeping the given type instead of JSON', async () => {
        answer = json(200, uploaded);
        await client().fileServerBuilder().inGlobal('lib-be').replace('lib/x.py', 'print(1)', 'text/x-python');
        expect(seen[0]).toMatchObject({ method: 'PUT', pathname: '/file-server/global/lib-be', query: { path: 'lib/x.py' } });
        expect(seen[0].headers['content-type']).toBe('text/x-python');
        expect(seen[0].body.toString()).toBe('print(1)');
    });

    it('refuses content that is not a string, a Blob or bytes, and a root path', () => {
        const builder = client().fileServerBuilder().inLab();
        expect(() => builder.upload('a.json', { a: 1 })).toThrow(/content must be/);
        expect(() => builder.upload('/', 'x')).toThrow(/not the root/);
        expect(() => builder.extract('x', 'not an archive')).toThrow(/archive must be/);
        expect(seen).toEqual([]);
    });

    it('creates a folder without a body', async () => {
        answer = () => ({ status: 201, body: '' });
        await client().fileServerBuilder().inLab().createFolder('a/b');
        expect(seen[0]).toMatchObject({ method: 'POST', query: { path: 'a/b', mkdir: 'true' } });
        expect(seen[0].body.length).toBe(0);
    });

    it('extracts an archive with POST, and over a folder with PUT, also at the root', async () => {
        answer = json(201, { path: '', files: 2, bytes: 10 });
        const zip = Buffer.from('PK\u0003\u0004');
        const builder = client().fileServerBuilder().inOrganization('o', 'lib-fe');
        const result = await builder.extract(undefined, zip);
        await builder.extractOver('widgets', zip);
        expect(seen.map(r => [r.method, r.query])).toEqual([
            ['POST', { path: '', extract: 'true' }],
            ['PUT', { path: 'widgets', extract: 'true' }]
        ]);
        expect(seen[0].body).toEqual(zip);
        expect(result.data).toEqual({ path: '', files: 2, bytes: 10 });
    });

    it('deletes a file, and a folder only when asked to recurse, always sending recursive', async () => {
        answer = () => ({ status: 204, body: '' });
        const builder = client().fileServerBuilder().inLab();
        const result = await builder.delete('a.txt');
        await builder.delete('b.txt', { recursive: false });
        await builder.delete('runs', { recursive: true });
        expect(seen.map(r => [r.method, r.query])).toEqual([
            ['DELETE', { path: 'a.txt', recursive: 'false' }],
            ['DELETE', { path: 'b.txt', recursive: 'false' }],
            ['DELETE', { path: 'runs', recursive: 'true' }]
        ]);
        expect(result.statusCode).toBe(204);
    });

    it('refuses a recursive that is not a boolean', () => {
        expect(() => client().fileServerBuilder().inLab().delete('runs', { recursive: 'yes' })).toThrow(/recursive must be a boolean/);
        expect(seen).toEqual([]);
    });

    it('moves within the section of the builder', async () => {
        answer = json(200, { path: 'informes/2026/final.pdf' });
        const result = await client()
            .fileServerBuilder()
            .inOrganization('my-org', 'shared')
            .move('informes/borrador.pdf', 'informes/2026/final.pdf');
        expect(seen[0]).toMatchObject({ method: 'POST', pathname: '/file-server/orgs/my-org/ops/move' });
        expect(JSON.parse(seen[0].body)).toEqual({
            from: { section: 'shared', path: 'informes/borrador.pdf' },
            to: { path: 'informes/2026/final.pdf' }
        });
        expect(result).toEqual({ data: { path: 'informes/2026/final.pdf' }, statusCode: 200 });
    });

    it('copies to another space, sending the ends that are objects as they are', async () => {
        answer = json(201, { path: 'datos/ventas.csv', files: 1, bytes: 9 });
        await client()
            .fileServerBuilder()
            .inOrganization('my-org', 'shared')
            .copy({ space: 'global', section: 'lib-fe', path: 'x.js' }, { space: 'lab', path: 'datos/ventas.csv' });
        expect(seen[0].pathname).toBe('/file-server/orgs/my-org/ops/copy');
        expect(JSON.parse(seen[0].body)).toEqual({
            from: { space: 'global', section: 'lib-fe', path: 'x.js' },
            to: { space: 'lab', path: 'datos/ventas.csv' }
        });
    });

    it('fills the section of an origin object that names neither space nor section', async () => {
        answer = json(201, {});
        await client().fileServerBuilder().inOrganization('o', 'ai').copy({ path: 'a' }, { org: 'other', path: 'a' });
        expect(JSON.parse(seen[0].body).from).toEqual({ section: 'ai', path: 'a' });
    });

    it('needs an organization to move or copy', () => {
        expect(() => client().fileServerBuilder().inLab().move('a', 'b')).toThrow(/inOrganization/);
    });

    it('is refused by a read-only client before it leaves', async () => {
        const builder = client({ readOnly: true }).fileServerBuilder().inLab();
        await expect(builder.upload('a.txt', 'x')).rejects.toMatchObject({ statusCode: 403, reason: 'read-only' });
        await expect(builder.delete('a.txt')).rejects.toMatchObject({ statusCode: 403, reason: 'read-only' });
        expect(seen).toEqual([]);
    });

    it('passes the server errors through', async () => {
        answer = json(409, { errors: [{ code: '0x1634', message: 'exists' }] });
        await expect(client().fileServerBuilder().inLab().upload('a.txt', 'x')).rejects.toMatchObject({
            statusCode: 409,
            data: { errors: [{ code: '0x1634' }] }
        });
    });

    it('uses its own timeout', async () => {
        answer = () => ({ status: 201, type: 'application/json', body: '{}', delay: 300 });
        await expect(client().fileServerBuilder().withTimeout(50).inLab().upload('a.txt', 'x')).rejects.toMatchObject({
            reason: 'timeout'
        });
    });
});

describe('the browser session', () => {
    const cookie = 'fs_session=abc; Path=/file-server/; HttpOnly; Secure; SameSite=Lax';

    it('opens with the JWT as Bearer, with the credentials of the browser, and no space chosen', async () => {
        answer = () => ({ status: 204, headers: { 'Set-Cookie': cookie } });
        const fetchSpy = vi.spyOn(globalThis, 'fetch');
        try {
            const result = await client({ apiKey: undefined, jwt: 'token' }).fileServerBuilder().openSession();
            expect(result).toEqual({ data: undefined, statusCode: 204 });
            expect(fetchSpy.mock.calls[0][1].credentials).toBe('include');
        } finally {
            fetchSpy.mockRestore();
        }
        expect(seen[0]).toMatchObject({ method: 'POST', pathname: '/file-server/session' });
        expect(seen[0].headers.authorization).toBe('Bearer token');
        expect(seen[0].headers['x-apikey']).toBeUndefined();
    });

    it('refuses to open without a JWT, since the server never takes an API key', () => {
        expect(() => client().fileServerBuilder().openSession()).toThrow(/jwt/);
        expect(seen).toEqual([]);
    });

    it('closes with a DELETE, with the credentials of the browser', async () => {
        answer = () => ({ status: 204 });
        const fetchSpy = vi.spyOn(globalThis, 'fetch');
        try {
            const result = await client().fileServerBuilder().closeSession();
            expect(result.statusCode).toBe(204);
            expect(fetchSpy.mock.calls[0][1].credentials).toBe('include');
        } finally {
            fetchSpy.mockRestore();
        }
        expect(seen[0]).toMatchObject({ method: 'DELETE', pathname: '/file-server/session' });
    });

    it('is open to a read-only client, which needs it to show files', async () => {
        answer = () => ({ status: 204 });
        const builder = client({ readOnly: true, jwt: 'token' }).fileServerBuilder();
        await builder.openSession();
        await builder.closeSession();
        expect(seen.map(r => r.method)).toEqual(['POST', 'DELETE']);
    });

    it('opens again with the renewed token', async () => {
        answer = () => ({ status: 204 });
        const ogapi = client({ jwt: 'old' });
        ogapi.setCredentials({ jwt: 'new' });
        await ogapi.fileServerBuilder().openSession();
        expect(seen[0].headers.authorization).toBe('Bearer new');
    });

    it('passes a 401 of the server through', async () => {
        answer = json(401, {
            errors: [{ code: '0x1602', message: 'invalid credentials', context: [{ name: 'cause', value: 'invalid token' }] }]
        });
        await expect(client({ jwt: 'expired' }).fileServerBuilder().openSession()).rejects.toMatchObject({
            statusCode: 401,
            data: { errors: [{ code: '0x1602' }] }
        });
    });
});
