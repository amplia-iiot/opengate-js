/**
 * `DeviceBuilder.create()` always settles.
 *
 * Its promise chain resolves a `q` deferred by hand, and its outer `.catch` read `err.data.errors`
 * unconditionally. Anything that was not an HTTP error with that shape threw again inside the
 * handler, the throw went nowhere, and the returned promise stayed pending for ever: the caller's
 * `.then` and `.catch` never ran. Two ways in:
 *
 * - no `provision.device.identifier`: the chain dereferenced the absent key (`_key._value`);
 * - a 400 with no body: the inner `.catch` read `errores.data.errors` and threw into the outer one.
 *
 * Every other entity builder already refuses a missing key with OGAPI_ENTITY_KEY_REQUIRED
 * (see entity-key-required.test.js); `create()` on devices now does the same, before any request.
 */
import { describe, it, expect, vi } from 'vitest';

import OpenGateAPI from '../../../opengate-api-npm';

const KEY = 'provision.device.identifier';

async function deviceBuilder() {
    const ogapi = new OpenGateAPI({ url: 'https://offline.invalid', apiKey: 'k', logger: false });
    const { default: DeviceBuilder } = await import('../../../src/provision/entities/DeviceBuilder');
    const builder = new DeviceBuilder(ogapi, 'org', [{ identifier: KEY }], { [KEY]: { value: {} } }, { validate: () => true });
    return { ogapi, builder };
}

/** Resolves to how the promise ended, or to 'pending' if it has not ended within the wait. */
function outcome(promise, ms = 1000) {
    return Promise.race([
        promise.then(
            value => ({ state: 'resolved', value }),
            reason => ({ state: 'rejected', reason })
        ),
        new Promise(resolve => setTimeout(() => resolve({ state: 'pending' }), ms))
    ]);
}

describe('DeviceBuilder.create()', () => {
    it('refuses a device without identifier before sending anything', async () => {
        const { ogapi, builder } = await deviceBuilder();
        const post = vi.spyOn(ogapi.Napi, 'post');

        let thrown;
        try {
            builder.create();
        } catch (error) {
            thrown = error;
        }

        expect(thrown).toBeInstanceOf(Error);
        expect(thrown.message).toBe('OGAPI_ENTITY_KEY_REQUIRED');
        expect(thrown.parameter).toBe(KEY);
        expect(post).not.toHaveBeenCalled();
    });

    it('rejects, instead of hanging, when the server answers 400 with no body', async () => {
        const { ogapi, builder } = await deviceBuilder();
        builder.with(KEY, 'dev-1');
        vi.spyOn(ogapi.Napi, 'post').mockRejectedValue({ statusCode: 400 });
        vi.spyOn(ogapi.Napi, 'delete').mockResolvedValue({ statusCode: 200 });

        const result = await outcome(builder.create());

        expect(result.state).toBe('rejected');
        expect(result.reason.statusCode).toBe(400);
    });

    it('resolves with the location when the device is created', async () => {
        const { ogapi, builder } = await deviceBuilder();
        builder.with(KEY, 'dev-1');
        vi.spyOn(ogapi.Napi, 'post').mockResolvedValue({ statusCode: 201, header: { location: '/devices/dev-1' } });

        const result = await outcome(builder.create());

        expect(result).toEqual({ state: 'resolved', value: { statusCode: 201, location: '/devices/dev-1' } });
    });
});
