// api/chat.js
export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ reply: 'Faqat POST' });

  const apiKey = process.env.GEMINI_API_KEY;

  if (!apiKey) {
    return res.status(200).json({
      reply: '⚠️ Serverda GEMINI_API_KEY topilmadi! Vercel Environment Variables’ga kalitni kiriting.'
    });
  }

  const { message } = req.body || {};
  if (!message) {
    return res.status(200).json({ reply: 'Xabar yozilmadi.' });
  }

  // Google AI Studio'dagi eng so'nggi Flash modellar ro'yxati
  const modelsToTry = [
    'gemini-3.5-flash',
    'gemini-2.5-flash',
    'gemini-3.5-flash-lite',
    'gemini-1.5-flash-latest'
  ];

  let lastError = null;

  for (const model of modelsToTry) {
    try {
      const geminiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;

      const response = await fetch(geminiUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: message }] }],
          systemInstruction: {
            parts: [{ text: "Siz Quizai.uz saytining o'zbekcha yordamchisisiz. Savollarga qisqa, aniq va xushmuomala javob bering." }]
          }
        })
      });

      const data = await response.json();

      // Agar model topilmasa, keyingi modelni sinab ko'radi
      if (data.error) {
        lastError = data.error.message;
        continue;
      }

      if (data.candidates && data.candidates[0]?.content?.parts[0]?.text) {
        return res.status(200).json({
          reply: data.candidates[0].content.parts[0].text
        });
      }
    } catch (err) {
      lastError = err.message;
    }
  }

  return res.status(200).json({
    reply: `Google API xatosi: ${lastError || 'Barcha modellarda xatolik yuz berdi.'}`
  });
}
