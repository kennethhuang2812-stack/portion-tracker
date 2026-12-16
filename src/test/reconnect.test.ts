import { describe, expect, it } from 'vitest';
import * as store from '../lib/db';

describe('database reconnect (iOS drops IndexedDB connections in the background)', () => {
  it('saves after the connection was closed underneath the app', async () => {
    await store.setMeta('x', 1);
    (await store.db()).close(); // simulate iOS killing the connection
    await store.setMeta('x', 2);
    expect(await store.getMeta('x')).toBe(2);
    (await store.db()).close();
    expect((await store.all('targets')).length).toBe(0);
  });
});
