// Vercel serverless-функція: проксі між index.html і Gemini API.
// Ключ лежить лише у змінній середовища Vercel і ніколи не потрапляє в браузер.
//
// Vercel → Project → Settings → Environment Variables:
//   GEMINI_API_KEY   (обов'язково)  ключ з https://aistudio.google.com/apikey
//   GEMINI_MODEL     (необов'язково) за замовчуванням gemini-flash-latest
//   ALLOWED_ORIGIN   (необов'язково) напр. https://my-habits.vercel.app — щоб чужі сайти не палили твою квоту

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

  // Модель задає сервер, а не клієнт. Параметри temperature/top_p/top_k не передаємо —
  // у нових моделях Gemini вони застаріли.
  const model = process.env.GEMINI_MODEL || 'gemini-flash-latest';
  const url = 'https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(model) + ':generateContent';

  try {
    const r = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({
        contents,
        systemInstruction,
        tools,
        toolConfig: { functionCallingConfig: { mode: 'AUTO' } }
      })
    });
    const data = await r.json().catch(() => ({}));
    return res.status(r.status).json(data);
  } catch (e) {
    return res.status(502).json({ error: 'Не вдалося достукатися до Gemini' });
  }
};
