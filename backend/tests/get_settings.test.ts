import { assertEquals } from '@std/assert';
import { Router } from '@oak/oak';
import getSettings from '../Routes/v1/API/GetSettings.ts';
import { testRequest } from './test_helpers.ts';

function makeRouter(record: unknown): Router {
  const router = new Router();
  router.use(async (ctx, next) => {
    ctx.state.userId = 'user-1';
    ctx.state.Mongo = { selectOneByFilter: () => Promise.resolve(record) };
    await next();
  });
  router.use(getSettings.router.routes());
  return router;
}

Deno.test('GetSettings returns only the client settings from the stored record', async () => {
  const record = { _id: 'x', jfId: 'user-1', clientSettings: { lastUsedEditor: 'Music' } };
  const { status, body } = await testRequest(makeRouter(record), '/GetSettings', { method: 'POST' });

  assertEquals(status, 200);
  assertEquals(body?.settings, { lastUsedEditor: 'Music' });
});

Deno.test('GetSettings returns null settings when the user has no record', async () => {
  const { status, body } = await testRequest(makeRouter(undefined), '/GetSettings', { method: 'POST' });

  assertEquals(status, 200);
  assertEquals(body?.settings, null);
});
