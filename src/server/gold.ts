/** Usage: npm run gold. Prints where gold came from and went, and compares that with the gold that exists. */
import pg from 'pg';
import { LOCAL_DATABASE_URL } from './local-database.ts';

export interface GoldReport {
  reasons: { reason: string; created: number; destroyed: number }[];
  logged: number;
  existing: number;
}

/** In one statement, so that no snapshot falls between the two totals. */
export async function reportGold(client: pg.Client): Promise<GoldReport> {
  const { rows } = await client.query<{ report: GoldReport }>(`
    SELECT json_build_object(
      'reasons', (SELECT coalesce(json_agg(r ORDER BY r.reason), '[]') FROM (
        SELECT reason, coalesce(sum(amount) FILTER (WHERE amount > 0), 0) AS created,
          coalesce(-sum(amount) FILTER (WHERE amount < 0), 0) AS destroyed
        FROM gold_log GROUP BY reason) r),
      'logged', (SELECT coalesce(sum(amount), 0) FROM gold_log),
      'existing', (SELECT coalesce(sum(amount), 0) FROM items WHERE kind = 'gold')
    ) AS report`);
  return rows[0]!.report;
}

if (import.meta.main) {
  const client = new pg.Client(process.env.DATABASE_URL ?? LOCAL_DATABASE_URL);
  await client.connect();
  const { reasons, logged, existing } = await reportGold(client);
  await client.end();
  console.table(reasons);
  console.log(`The log says ${logged} and ${existing} exist: ${logged === existing ? 'they agree' : 'THEY DIFFER'}.`);
  process.exitCode = logged === existing ? 0 : 1;
}
