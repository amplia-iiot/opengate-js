/**
 * A header set twice in different cases, as `send()` sets `Content-Type` for a string and a caller
 * then passes `content-type`, kept both names and the wire carried the two values joined:
 * `application/x-www-form-urlencoded, text/csv`.
 */
import { describe, it, expect } from 'vitest';

import RequestSpec from '../../../src/util/http/RequestSpec';

describe('RequestSpec.set in another case', () => {
    it('replaces the header instead of adding a second one', () => {
        const req = new RequestSpec('PUT', 'http://x').send('a,b').set('content-type', 'text/csv');
        expect(req.header).toEqual({ 'content-type': 'text/csv' });
        expect(req.get('Content-Type')).toBe('text/csv');
    });
});
