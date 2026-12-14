import 'server-only';
import { parseYmd, ymd } from '@/lib/plan/dates';
import { createAdminClient } from '@/lib/supabase/admin';
import { garminGet } from './client';

type Row = { sleep_score?: number; sleep_hours?: number; hrv?: number; resting_hr?: number; weight_kg?: number; vo2max?: number };

const osloToday = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Oslo' }).format(new Date());
const shift = (date: string, days: number) => {
  const d = parseYmd(date);
  return ymd(new Date(d.getFullYear(), d.getMonth(), d.getDate() + days));
};
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
const list = (v: unknown): any[] => (Array.isArray(v) ? v : Array.isArray((v as any)?.data) ? (v as any).data : []);

/** The single athlete in this app (GARMIN_ATHLETE_ID wins if set). */
export async function garminAthleteId() {
  if (process.env.GARMIN_ATHLETE_ID) return process.env.GARMIN_ATHLETE_ID;
  const { data } = await createAdminClient().from('profiles').select('id').eq('role', 'athlete').limit(2);
  if (!data || data.length !== 1) throw new Error('garmin: set GARMIN_ATHLETE_ID (found ' + (data?.length ?? 0) + ' athletes)');
  return data[0].id as string;
}

/**
 * Pulls sleep, HRV, resting HR, weight and VO2 max for the last `days` days (max 28)
 * into checkins with source='garmin'. Manual values still win on the same day.
 * Returns the number of days written.
 */
export async function syncGarmin(athleteId: string, days = 7) {
  days = Math.max(1, Math.min(28, days));
  const end = osloToday();
  const start = shift(end, -(days - 1));
  const rows: Record<string, Row> = {};
  const put = (date: unknown, k: keyof Row, v: number | undefined) => {
    if (typeof date !== 'string' || v == null) return;
    (rows[date] ??= {})[k] = v;
  };

  const [sleep, hrv, summaries, weight, vo2] = await Promise.all([
    garminGet('/sleep-service/sleep/dailySleepSummariesByDate', { startDate: start, endDate: end }),
    garminGet<any>(`/hrv-service/hrv/daily/${start}/${end}`),
    garminGet<any>('/usersummary-service/v2/dailysummaries', { startDate: start, endDate: end }),
    garminGet<any>(`/weight-service/weight/range/${start}/${end}`, { includeAll: 'true' }),
    garminGet(`/metrics-service/metrics/maxmet/daily/${start}/${end}`),
  ]);

  for (const s of list(sleep)) {
    const score = num(s?.sleepScores?.overall?.value);
    put(s?.calendarDate, 'sleep_score', score != null && score >= 1 && score <= 100 ? score : undefined);
    const secs = num(s?.sleepTimeSeconds);
    put(s?.calendarDate, 'sleep_hours', secs ? Math.round(secs / 360) / 10 : undefined);
  }
  for (const h of list(hrv?.hrvSummaries)) {
    const v = num(h?.lastNightAvg);
    put(h?.calendarDate, 'hrv', v != null ? Math.round(v) : undefined);
  }
  for (const d of list(summaries)) put(d?.calendarDate, 'resting_hr', num(d?.heartRate?.restingValue));
  for (const w of list(weight?.dailyWeightSummaries)) {
    const g = num(w?.latestWeight?.weight);
    put(w?.summaryDate, 'weight_kg', g ? Math.round(g / 100) / 10 : undefined);
  }
  for (const m of list(vo2)) {
    const e = m?.generic ?? m?.cycling;
    put(e?.calendarDate, 'vo2max', num(e?.vo2MaxPreciseValue) ?? num(e?.vo2MaxValue));
  }

  const upserts = Object.entries(rows).map(([date, r]) => ({ athlete_id: athleteId, date, source: 'garmin', ...r }));
  const db = createAdminClient();
  if (upserts.length) {
    const { error } = await db.from('checkins').upsert(upserts, { onConflict: 'athlete_id,date,source' });
    if (error) throw error;
  }
  return upserts.length;
}

export async function setGarminStatus(athleteId: string, status: 'ok' | 'failed') {
  await createAdminClient().from('settings').update({ garmin_status: status }).eq('athlete_id', athleteId);
}
