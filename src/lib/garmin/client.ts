import 'server-only';

// Garmin's official, read-only Connect Personal API.
// The key is created by the athlete in Garmin Connect → Settings → Personal API key
// and lives only in the GARMIN_PERSONAL_API_KEY env var (Vercel, marked Sensitive).
const API = 'https://personal.connectapi.garmin.com';
const TOKEN_PATH = '/personalapitoken-service/personal-api/personal-api-key/token';

let cached: { token: string; exp: number } | null = null;

export const garminConfigured = () => !!process.env.GARMIN_PERSONAL_API_KEY;

function jwtExp(jwt: string) {
  try {
    const p = JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url').toString());
    return typeof p.exp === 'number' ? p.exp * 1000 : Date.now() + 3600e3;
  } catch {
    return Date.now() + 3600e3;
  }
}

async function token() {
  if (cached && cached.exp - Date.now() > 3600e3) return cached.token;
  const key = process.env.GARMIN_PERSONAL_API_KEY;
  if (!key) throw new Error('GARMIN_PERSONAL_API_KEY is not set');
  const r = await fetch(API + TOKEN_PATH, { method: 'POST', headers: { Authorization: `ApiKey ${key}`, Accept: '*/*' }, cache: 'no-store' });
  if (!r.ok) throw new Error(`garmin token ${r.status}`);
  const body = (await r.text()).trim();
  let t = body;
  if (body.startsWith('{')) t = JSON.parse(body).access_token;
  if (!t) throw new Error('garmin token: empty');
  cached = { token: t, exp: jwtExp(t) };
  return t;
}

export async function garminGet<T = unknown>(path: string, query: Record<string, string> = {}): Promise<T | null> {
  const qs = new URLSearchParams(query).toString();
  const url = `${API}${path}${qs ? `?${qs}` : ''}`;
  for (let attempt = 0; attempt < 2; attempt++) {
    const r = await fetch(url, { headers: { Authorization: `Bearer ${await token()}`, Accept: 'application/json' }, cache: 'no-store' });
    if (r.status === 401 && attempt === 0) {
      cached = null;
      continue;
    }
    if (r.status === 204 || r.status === 404) return null;
    if (!r.ok) throw new Error(`garmin ${path} ${r.status}`);
    const text = await r.text();
    return text ? (JSON.parse(text) as T) : null;
  }
  return null;
}
