import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

const BASE_STUN: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun2.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
  { urls: 'stun:global.relay.metered.ca:80' },
];

export async function GET() {
  const iceServers: RTCIceServer[] = [...BASE_STUN];
  let hasTurn = false;

  // 1. Optional Cloudflare Realtime TURN (1,000 GB/mo free tier)
  const cfKeyId = process.env.CLOUDFLARE_TURN_KEY_ID;
  const cfToken = process.env.CLOUDFLARE_TURN_API_TOKEN;
  if (cfKeyId && cfToken) {
    try {
      const res = await fetch(
        `https://rtc.live.cloudflare.com/v1/turn/keys/${cfKeyId}/credentials/generate-ice-servers`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${cfToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ ttl: 3600 }),
          cache: 'no-store',
        }
      );
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data?.iceServers) && data.iceServers.length > 0) {
          iceServers.unshift(...data.iceServers);
          hasTurn = true;
        }
      }
    } catch {
      // fall through
    }
  }

  // 2. Optional Metered.ca TURN (20 GB/mo free tier)
  const meteredDomain = process.env.METERED_DOMAIN;
  const meteredKey = process.env.METERED_API_KEY;
  if (!hasTurn && meteredDomain && meteredKey) {
    try {
      const cleanDomain = meteredDomain.replace(/^https?:\/\//, '').replace(/\/+$/, '');
      const res = await fetch(
        `https://${cleanDomain}/api/v1/turn/credentials?apiKey=${encodeURIComponent(meteredKey)}`,
        { cache: 'no-store' }
      );
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data) && data.length > 0) {
          iceServers.unshift(...data);
          hasTurn = true;
        }
      }
    } catch {
      // fall through
    }
  }

  // 3. Optional custom Coturn env vars
  const customTurnUrl = process.env.TURN_SERVER_URL;
  const customTurnUser = process.env.TURN_SERVER_USERNAME;
  const customTurnPass = process.env.TURN_SERVER_CREDENTIAL;
  if (!hasTurn && customTurnUrl && customTurnUser && customTurnPass) {
    iceServers.unshift({
      urls: customTurnUrl.split(',').map((u) => u.trim()).filter(Boolean),
      username: customTurnUser,
      credential: customTurnPass,
    });
    hasTurn = true;
  }

  return NextResponse.json(
    { iceServers, hasTurn },
    {
      headers: {
        'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
      },
    }
  );
}
