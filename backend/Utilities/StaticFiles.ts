/**
 * Serves the built Angular app.
 */

import { Middleware } from '@oak/oak';

/**
 * Serve files from `root`, and the app itself for page addresses such as
 * /music-editor. Those exist only in Angular's router, so without this a
 * reload or a direct link would return 404. Unknown API routes and missing
 * files still fall through to the 404 handler.
 */
export function serveFrontend(root: string): Middleware {
  return async (ctx, next) => {
    try {
      await ctx.send({ root, index: 'index.html' });
      return;
    } catch { /* not a file */ }

    const { method, url: { pathname } } = ctx.request;
    const isApi = pathname === '/api' || pathname.startsWith('/api/');
    const isFile = pathname.split('/').pop()!.includes('.');

    if ((method === 'GET' || method === 'HEAD') && !isApi && !isFile) {
      try {
        await ctx.send({ root, path: 'index.html' });
        return;
      } catch { /* frontend not built */ }
    }

    await next();
  };
}
