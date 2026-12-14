import { getPool } from '../server/db.js';

/**
 * GET /api/health → { ok, version, checks: { neon: "ok" | "degraded" | "fail" } }.
 *
 * Read by App Control Tower (budhap-dev/AppControlTower) every few minutes. Public, so it says
 * only whether the database answers `select 1`, never why not. If HEALTH_TOKEN is set, callers
 * must send it as the x-health-token header.
 */
const SLOW_MS = 3000; // Neon wakes from scale-to-zero in a second or two; only slower than this is "degraded".
const TIMEOUT_MS = 6000;

type Verdict = 'ok' | 'degraded' | 'fail';

async function database(): Promise<Verdict> {
  if (!process.env.DATABASE_URL) return 'fail';
  const started = Date.now();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const pool = await getPool();
    await Promise.race([
      pool.query('select 1'),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('timeout')), TIMEOUT_MS);
      }),
    ]);
    return Date.now() - started > SLOW_MS ? 'degraded' : 'ok';
  } catch {
    return 'fail';
  } finally {
    clearTimeout(timer);
  }
}

export const GET = async (request: Request): Promise<Response> => {
  const headers = { 'cache-control': 'no-store' };
  const expected = process.env.HEALTH_TOKEN;
  if (expected && request.headers.get('x-health-token') !== expected) {
    return Response.json({ ok: false }, { status: 401, headers });
  }
  const neon = await database();
  return Response.json(
    {
      ok: neon !== 'fail',
      version: process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) ?? null,
      checks: { neon },
    },
    { headers },
  );
};
