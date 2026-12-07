import 'fake-indexeddb/auto';
import { beforeEach } from 'vitest';
import { useDatabase } from '../lib/db';

let n = 0;
beforeEach(() => {
  useDatabase(`test-${Date.now()}-${n++}`);
});
