import { NextResponse } from 'next/server';
import { garminConfigured } from '@/lib/garmin/client';
import { garminAthleteId, setGarminStatus, syncGarmin } from '@/lib/garmin/sync';

export const maxDuration = 60;
export const dynamic = 'force-dynamic';

// Vercel Cron (vercel.json). Vercel sends "Authorization: Bearer $CRON_SECRET".
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get('authorization') !== `Bearer ${secret}`) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  if (!garminConfigured()) return NextResponse.json({ skipped: 'GARMIN_PERSONAL_API_KEY not set' });
  let id: string | null = null;
  try {
    id = await garminAthleteId();
    const days = await syncGarmin(id, 3);
    await setGarminStatus(id, 'ok');
    return NextResponse.json({ days });
  } catch (e) {
    console.error('garmin cron', e);
    if (id) await setGarminStatus(id, 'failed');
    return NextResponse.json({ error: 'sync' }, { status: 502 });
  }
}
