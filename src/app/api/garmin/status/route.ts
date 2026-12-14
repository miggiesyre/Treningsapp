import { NextResponse } from 'next/server';
import { athleteId } from '@/lib/strava/auth';
import { garminConfigured } from '@/lib/garmin/client';

export async function GET() {
  const id = await athleteId();
  return NextResponse.json({ connected: !!id && garminConfigured(), athlete: !!id }, { headers: { 'cache-control': 'no-store' } });
}
