import { NextRequest, NextResponse } from 'next/server';

const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN || '';

function resolveAppUrl(req: NextRequest): string {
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

const APP_VERSION = '3.8';

async function sendTelegramMessage(chatId: number, text: string, appUrl: string) {
  if (!BOT_TOKEN) return;
  const webAppUrl = appUrl.includes('?') ? appUrl : `${appUrl}/?v=${APP_VERSION}`;
  await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chat_id: chatId,
      text,
      parse_mode: 'HTML',
      reply_markup: {
        inline_keyboard: [
          [
            {
              text: 'Открыть AvtoYordam Tashkent',
              web_app: { url: webAppUrl },
            },
          ],
        ],
      },
    }),
  });
}

export async function POST(req: NextRequest) {
  try {
    if (!BOT_TOKEN) {
      return NextResponse.json(
        { ok: false, error: 'TELEGRAM_BOT_TOKEN не задан в переменных окружения' },
        { status: 500 }
      );
    }

    const update = await req.json();
    const message = update?.message;
    if (!message?.chat?.id) {
      return NextResponse.json({ ok: true });
    }

    const chatId: number = message.chat.id;
    const firstName: string = message.from?.first_name || 'друг';
    const text: string = String(message.text || '').trim();
    const appUrl = resolveAppUrl(req);

    if (text.startsWith('/help')) {
      await sendTelegramMessage(
        chatId,
        `<b>RoadAssist Tashkent — Помощь 24/7</b>\n\n` +
          `• Эвакуатор, выездной механик, автоэлектрик, запуск АКБ, шиномонтаж и подвоз топлива.\n` +
          `• Карта всех автосервисов (СТО) Ташкента.\n` +
          `• Срочный вызов или бронирование на удобное время.\n` +
          `• Чат с фото + живые аудио и видеозвонки с мастером.\n\n` +
          `Нажмите кнопку ниже, чтобы открыть приложение:`,
        appUrl
      );
    } else {
      await sendTelegramMessage(
        chatId,
        `Ассалому алайкум, <b>${firstName}</b>!\n\n` +
          `<b>RoadAssist Tashkent</b> — экстренная автопомощь и выездные мастера по всему Ташкенту за 10–15 минут.\n\n` +
          `Войдите как <b>Водитель</b> или <b>Мастер</b> внутри Mini App:`,
        appUrl
      );
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error('Telegram webhook error:', err);
    return NextResponse.json({ ok: true });
  }
}

export async function GET() {
  return NextResponse.json({
    ok: true,
    service: 'RoadAssist Tashkent Telegram Webhook',
    configured: Boolean(BOT_TOKEN),
  });
}
