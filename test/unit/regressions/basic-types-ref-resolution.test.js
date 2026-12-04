/**
 * `basicTypesSearchBuilder()` resolves `$ref` exactly as it did with `jsonpath`.
 *
 * OUW-4887 (16.1.0) replaced `jsonpath` with `jsonpath-plus`, and with it the `$ref` resolution: a single
 * `jp.apply` pass became a loop of up to ten passes that deletes each `$ref` and merges the definition
 * into its parent. The live e2e check proved the path runs, not that it returns the same tree.
 *
 * Fixtures, both taken on 2026-12-04:
 * - `og_basic_types.raw.json`: `resources/schemaTypes/og_basic_types` as the platform serves it
 *   (95 definitions, 18 `$ref`).
 * - `og_basic_types.resolved.json`: that schema run through the pre-OUW-4887 code with `jsonpath@1.0.1`.
 *   The current code produced it byte for byte, key order included.
 */
import { describe, it, expect, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

import OpenGateAPI from '../../../opengate-api-npm';

const fixture = name => JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', name), 'utf8'));

async function execute(configure = builder => builder) {
    const ogapi = new OpenGateAPI({ url: 'https://offline.invalid', apiKey: 'k', logger: false });
    vi.spyOn(ogapi.Napi, 'get').mockResolvedValue({ statusCode: 200, body: fixture('og_basic_types.raw.json') });
    return configure(ogapi.basicTypesSearchBuilder()).build().execute();
}

describe('basicTypesSearchBuilder $ref resolution', () => {
    it('returns the tree the jsonpath implementation returned', async () => {
        const result = await execute();
        expect(result.statusCode).toBe(200);
        expect(JSON.stringify(result.data)).toBe(JSON.stringify(fixture('og_basic_types.resolved.json')));
    });

    it('leaves no $ref behind', async () => {
        const result = await execute();
        expect(JSON.stringify(result.data)).not.toContain('"$ref"');
    });

    it('resolves the $ref inside a definition picked with withPath', async () => {
        const result = await execute(builder => builder.withPath('datetime'));
        expect(result.data).toEqual(fixture('og_basic_types.resolved.json').definitions.datetime);
        expect(result.data.properties.date.format).toBe('date');
    });
});
