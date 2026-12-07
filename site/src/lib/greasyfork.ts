// One shared request per page for the Greasy Fork stats of both scripts:
// the About counter and the Reviews bar read the same JSON.
export const GF_SCRIPT_IDS = [537017, 537433] as const;

const CACHE_KEY = "gf_stats_v2_537017_537433";
const CACHE_TTL_MS = 12 * 3600 * 1000;

export interface GreasyForkStats {
  good: number;
  ok: number;
  bad: number;
  installs: number;
}

const EMPTY: GreasyForkStats = { good: 0, ok: 0, bad: 0, installs: 0 };

function readCache(): GreasyForkStats | null {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { ts?: number; data?: GreasyForkStats };
    if (
      parsed?.data &&
      typeof parsed.ts === "number" &&
      Date.now() - parsed.ts < CACHE_TTL_MS
    ) {
      return parsed.data;
    }
  } catch {
    /* ignore */
  }
  return null;
}

function num(value: unknown): number {
  const n = Number(value ?? 0);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/** One script's stats, or null when its request failed (never zeros). */
async function fetchScript(id: number): Promise<GreasyForkStats | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4500);
  try {
    const res = await fetch(`https://api.greasyfork.org/en/scripts/${id}.json`, {
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const data = (await res.json()) as Record<string, unknown>;
    const stats = {
      good: num(data.good_ratings),
      ok: num(data.ok_ratings),
      bad: num(data.bad_ratings),
      installs: num(data.total_installs),
    };
    return stats.installs > 0 ? stats : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Both scripts summed, or null unless every request succeeded: a partial
 * total must never pass (or be cached) as the full one.
 */
async function fetchAll(): Promise<GreasyForkStats | null> {
  const list = await Promise.all(GF_SCRIPT_IDS.map(fetchScript));
  if (list.some((s) => s === null)) return null;
  return (list as GreasyForkStats[]).reduce<GreasyForkStats>(
    (acc, s) => ({
      good: acc.good + s.good,
      ok: acc.ok + s.ok,
      bad: acc.bad + s.bad,
      installs: acc.installs + s.installs,
    }),
    EMPTY
  );
}

let pending: Promise<GreasyForkStats | null> | null = null;

/** Summed stats of both scripts, or null when Greasy Fork is unreachable. */
export function loadGreasyForkStats(): Promise<GreasyForkStats | null> {
  if (typeof window === "undefined") return Promise.resolve(null);
  if (pending) return pending;

  const cached = readCache();
  if (cached) {
    pending = Promise.resolve(cached);
    return pending;
  }

  pending = fetchAll().then((sum) => {
    if (!sum) return null;
    try {
      localStorage.setItem(CACHE_KEY, JSON.stringify({ ts: Date.now(), data: sum }));
    } catch {
      /* ignore */
    }
    return sum;
  });
  return pending;
}

let buildPending: Promise<GreasyForkStats | null> | null = null;

/** Build-time snapshot baked into the HTML; the client refreshes it later. */
export function fetchGreasyForkStatsAtBuild(): Promise<GreasyForkStats | null> {
  buildPending ??= fetchAll();
  return buildPending;
}
