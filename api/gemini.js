// Vercel serverless-функція: проксі між index.html і Gemini API.
// Ключ лежить лише у змінній середовища Vercel і ніколи не потрапляє в браузер.
//
// Vercel → Project → Settings → Environment Variables:
//   GEMINI_API_KEY   (обов'язково)  ключ з https://aistudio.google.com/apikey
//   GEMINI_MODEL     (необов'язково) головна модель, за замовчуванням gemini-2.5-flash
//   ALLOWED_ORIGIN   (необов'язково) напр. https://my-habits.vercel.app — щоб чужі сайти не палили твою квоту
//
// Якщо модель перевантажена (503/429/500), функція сама пробує наступну зі списку.

const sleep = ms => new Promise(r => setTimeout(r, ms));
const RETRY_STATUSES = [429, 500, 502, 503, 504];

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Лише POST' });
  }

  const key = process.env.GEMINI_API_KEY;
  if (!key) {
    return res.status(500).json({ error: 'На сервері не задано GEMINI_API_KEY (Vercel → Settings → Environment Variables)' });
  }

  const allowed = process.env.ALLOWED_ORIGIN;
  if (allowed && req.headers.origin && req.headers.origin !== allowed) {
    return res.status(403).json({ error: 'Заборонений origin' });
  }

  const body = req.body || {};
  const { contents, systemInstruction, tools } = body;

  if (!Array.isArray(contents) || contents.length === 0 || contents.length > 60) {
    return res.status(400).json({ error: 'Некоректний contents' });
  }
  if (JSON.stringify(body).length > 120000) {
    return res.status(413).json({ error: 'Запит завеликий' });
  }

  // Модель задає сервер, а не клієнт. Спершу головна, потім запасні.
  const primary = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
  const models = [...new Set([primary, 'gemini-2.5-flash', 'gemini-2.5-flash-lite', 'gemini-flash-latest'])];

  const payload = JSON.stringify({
    contents,
    systemInstruction,
    tools,
    toolConfig: { functionCallingConfig: { mode: 'AUTO' } }
  });

  let last = { status: 502, data: { error: 'Не вдалося достукатися до Gemini' } };

  // Два проходи по списку моделей, між ними коротка пауза
  for (let pass = 0; pass < 2; pass++) {
    for (const model of models) {
      const url = 'https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(model) + ':generateContent';
      try {
        const r = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
          body: payload
        });
        const data = await r.json().catch(() => ({}));
        if (r.ok) return res.status(200).json(data);
        last = { status: r.status, data };
        // Помилка запиту або ключа — інша модель не допоможе
        if (!RETRY_STATUSES.includes(r.status) && r.status !== 404) {
          return res.status(r.status).json(data);
        }
      } catch (e) {
        last = { status: 502, data: { error: 'Не вдалося достукатися до Gemini' } };
      }
    }
    if (pass === 0) await sleep(1200);
  }

  return res.status(last.status).json(last.data);
};
