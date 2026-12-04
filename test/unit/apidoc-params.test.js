import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { describe, it, expect, beforeAll } from 'vitest';

// The published reference and the .d.ts are both generated from the @param tags, so a tag that names
// a parameter the code does not have, or a public parameter with no tag, ships wrong documentation
// and wrong types. 16.6.4 fixed 62 of the first kind and 76 of the second.

const ROOT = path.resolve(__dirname, '../..');

// Correct JSDoc the extractor cannot match by name.
const ALLOWED = {
    // reads `arguments`; `@param {...*} args` is how JSDoc documents that
    'RequestSpec.emit': true,
    // destructured second parameter, documented by position
    'GeoclusterFinder.findFeatures': true
};

let members;

beforeAll(() => {
    const json = execFileSync(process.execPath, [path.join(ROOT, 'tools/apidoc/extract.mjs')], { cwd: ROOT, maxBuffer: 64 * 1024 * 1024 });
    members = JSON.parse(json).classes.flatMap(c => c.members.map(m => ({ ...m, id: `${c.name}.${m.name}`, isPrivate: c.name.startsWith('_') })));
}, 120000);

const documented = m => [...new Set((m.params || []).map(p => p.name.split('.')[0]))];

describe('JSDoc @param tags', () => {
    it('name the parameters of the signature, in order', () => {
        const wrong = members
            .filter(m => m.signatureParams && !ALLOWED[m.id])
            .filter(m => documented(m).length && documented(m).join() !== m.signatureParams.join())
            .map(m => `${m.id}(${m.signatureParams.join(', ')}) documents (${documented(m).join(', ')})`);
        expect(wrong).toEqual([]);
    });

    it('exist on every public member that takes parameters', () => {
        const missing = members
            .filter(m => m.signatureParams && m.signatureParams.length && !documented(m).length)
            .filter(m => !m.name.startsWith('_') && !m.isPrivate)
            .map(m => `${m.id}(${m.signatureParams.join(', ')})`);
        expect(missing).toEqual([]);
    });
});
