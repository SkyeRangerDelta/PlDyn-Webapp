import { Router, RouterContext } from '@oak/oak';

const router = new Router();

router.post('/logout', (ctx: RouterContext<string>) => {
  const host = ctx.request.url.hostname;
  const isSecure = host !== 'localhost' && host !== '127.0.0.1';

  // Set-Cookie is built manually for the same reason as in authenticate.ts:
  // Oak refuses to set a secure cookie behind a TLS-terminating proxy.
  let cookie = 'pldyn-auth=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0';
  if (isSecure) cookie += '; Secure';
  ctx.response.headers.append('Set-Cookie', cookie);

  ctx.response.status = 200;
  ctx.response.body = { message: 'Logged out' };
});

export default {
  name: 'Logout',
  router: router
};
