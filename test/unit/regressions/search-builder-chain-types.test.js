/**
 * Chained search builder methods keep the subclass type.
 *
 * The chainable methods return `this` at run time, but their JSDoc said `@return {SearchBuilder}` (or
 * the name of the class declaring them). The TypeScript declarations are generated from that JSDoc,
 * so after `filter()`, `limit()` or any other inherited method a consumer's type collapsed to the base
 * class: `entitiesSearchBuilder().filter({}).flattened()` ran fine and failed to type-check with
 * TS2339 "Property 'flattened' does not exist on type 'SearchBuilder'". Found by og-cli type-checking
 * a customWidget against 16.0.0.
 *
 * Pinned by compiling a consumer against the JSDoc in src/, the same source `yarn apidoc:types` reads.
 */
import { describe, it, expect } from 'vitest';
import path from 'node:path';
import ts from 'typescript';

const ROOT = path.resolve(__dirname, '../../..');

const CONSUMER = `
import OpenGateAPI from './opengate-api-npm.js';
declare const api: OpenGateAPI;
api.entitiesSearchBuilder().filter({}).flattened().limit(10).addSortAscendingBy('x').disableDefaultSorted().build();
api.devicesSearchBuilder().withTimeout(1).summary().group({}).build();
api.organizationsSearchBuilder().limit(5).select({}).flattened().build();
api.ticketsSearchBuilder().addSortDescendingBy('y').group({}).summary().build();
api.datapointsSearchBuilder().filter({}).select({}).withDeviceId('d').build();
api.assetsSearchBuilder().removeSortBy('z').summary().select({}).build();
`;

function diagnosticsOf(source) {
    const file = path.join(ROOT, '__chain_consumer__.ts');
    const options = {
        allowJs: true,
        checkJs: false,
        noEmit: true,
        strict: true,
        skipLibCheck: true,
        target: ts.ScriptTarget.ES2020,
        module: ts.ModuleKind.ESNext,
        moduleResolution: ts.ModuleResolutionKind.Bundler
    };
    const host = ts.createCompilerHost(options);
    const readFile = host.readFile;
    host.readFile = name => (path.resolve(name) === file ? source : readFile(name));
    const fileExists = host.fileExists;
    host.fileExists = name => path.resolve(name) === file || fileExists(name);
    const getSourceFile = host.getSourceFile;
    host.getSourceFile = (name, version) =>
        path.resolve(name) === file ? ts.createSourceFile(name, source, version) : getSourceFile(name, version);

    const program = ts.createProgram([file], options, host);
    return ts.getPreEmitDiagnostics(program, program.getSourceFile(file)).map(d => ts.flattenDiagnosticMessageText(d.messageText, '\n'));
}

describe('search builder chain types', () => {
    it('keeps the subclass type through inherited chainable methods', () => {
        expect(diagnosticsOf(CONSUMER)).toEqual([]);
    }, 60000);
});
