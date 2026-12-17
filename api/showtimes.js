import app from '../server/index.js';

export const config = { runtime: 'edge' };

/**
 * Serverless Edge Function for Vercel Edge / Cloudflare Workers.
 * Delegates to Hono's /api/showtimes handler so MovieGlu secrets
 * (MOVIEGLU_CLIENT, MOVIEGLU_API_KEY, MOVIEGLU_AUTHORIZATION) stay strictly server-side.
 */
export default async function handler(request, env) {
  if (env && typeof process !== 'undefined' && process.env) {
    for (const key of ['MOVIEGLU_CLIENT', 'MOVIEGLU_API_KEY', 'MOVIEGLU_AUTHORIZATION', 'MOVIEGLU_TERRITORY']) {
      if (env[key] && !process.env[key]) process.env[key] = env[key];
    }
  }
  const url = new URL(request.url);
  if (!url.pathname.endsWith('/api/showtimes')) {
    url.pathname = '/api/showtimes';
  }
  const proxied = new Request(url.toString(), request);
  return app.fetch(proxied);
}
