import { NextResponse } from 'next/server';
import { athleteId, sameOrigin } from '@/lib/strava/auth';
import { garminConfigured } from '@/lib/garmin/client';
import { setGarminStatus, syncGarmin } from '@/lib/garmin/sync';

export const maxDuration = 60;

// "Synk nå" in Innstillinger: last 28 days.
export async function POST(req: Request) {
  if (!sameOrigin(req)) return NextResponse.json({ error: 'forbidden' }, { status: 403 });
  const id = await athleteId();
  if (!id) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  if (!garminConfigured()) return NextResponse.json({ error: 'not_configured' }, { status: 409 });
  try {
    const days = await syncGarmin(id, 28);
    await setGarminStatus(id, 'ok');
    return NextResponse.json({ days });
  } catch (e) {
    console.error('garmin sync', e);
    await setGarminStatus(id, 'failed');
    return NextResponse.json({ error: 'sync' }, { status: 502 });
  }
}
