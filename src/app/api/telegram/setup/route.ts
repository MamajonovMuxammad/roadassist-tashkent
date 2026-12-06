import { NextRequest, NextResponse } from 'next/server';

const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN || '';

function resolveAppUrl(req: NextRequest): string {
  const custom = req.nextUrl.searchParams.get('url');
  if (custom) return custom.replace(/\/+$/, '');
  if (process.env.NEXT_PUBLIC_APP_URL) {
    return process.env.NEXT_PUBLIC_APP_URL.replace(/\/+$/, '');
  }
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) {
    return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL.replace(/^https?:\/\//, '').replace(/\/+$/, '')}`;
  }
  const host = req.headers.get('x-forwarded-host') || req.headers.get('host');
  if (host && !host.includes('localhost')) {
    return `https://${host}`;
  }
  return 'https://roadassist-tashkent.vercel.app';
}

export async function GET(req: NextRequest) {
  if (!BOT_TOKEN) {
    return NextResponse.json(
      {
        ok: false,
        error: 'Добавьте TELEGRAM_BOT_TOKEN в .env.local или Environment Variables в Vercel',
      },
      { status: 400 }
    );
  }

  const appUrl = resolveAppUrl(req);
  if (!appUrl.startsWith('https://')) {
    return NextResponse.json(
      {
        ok: false,
        error: 'Telegram требует HTTPS-ссылку. Задеплойте проект на Vercel или передайте ?url=https://...',
        detectedUrl: appUrl,
      },
      { status: 400 }
    );
  }

  const baseUrl = appUrl.split('?')[0].replace(/\/+$/, '');
  const webAppUrl = appUrl.includes('?') ? appUrl : `${baseUrl}/?v=3.8`;
  const webhookUrl = `${baseUrl}/api/telegram/webhook`;

  const [whRes, menuRes, cmdRes] = await Promise.all([
    fetch(`https://api.telegram.org/bot${BOT_TOKEN}/setWebhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: webhookUrl }),
    }).then((r) => r.json()),

    fetch(`https://api.telegram.org/bot${BOT_TOKEN}/setChatMenuButton`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        menu_button: {
          type: 'web_app',
          text: 'AvtoYordam',
          web_app: { url: webAppUrl },
        },
      }),
    }).then((r) => r.json()),

    fetch(`https://api.telegram.org/bot${BOT_TOKEN}/setMyCommands`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        commands: [
          { command: 'start', description: 'Открыть RoadAssist Mini App' },
          { command: 'help', description: 'О сервисе и контакты 24/7' },
        ],
      }),
    }).then((r) => r.json()),
  ]);

  return NextResponse.json({
    ok: Boolean(whRes?.ok && menuRes?.ok),
    appUrl,
    webhookUrl,
    telegram: {
      webhook: whRes,
      menuButton: menuRes,
      commands: cmdRes,
    },
  });
}
