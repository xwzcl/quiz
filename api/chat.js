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
      reply: '⚠️ Serverda GEMINI_API_KEY topilmadi! Iltimos, Vercel Settings -> Environment Variables bo‘limiga kalitni kiriting.'
    });
  }

  const { message } = req.body || {};
  if (!message) {
    return res.status(200).json({ reply: 'Xabar yozilmadi.' });
  }

  try {
    // Gemini 1.5 Flash rasmiy API manzili
    const geminiUrl = `https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent?key=${apiKey}`;

    const response = await fetch(geminiUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [
          {
            parts: [{ text: message }]
          }
        ],
        systemInstruction: {
          parts: [{ text: "Siz Quizai.uz saytining do'stona, qisqa va aniq javob beruvchi yordamchisisiz." }]
        }
      })
    });

    const data = await response.json();

    // Agar Google biror xatolik qaytarsa (masalan API key xato bo'lsa)
    if (data.error) {
      return res.status(200).json({ 
        reply: `Google API xatosi: ${data.error.message || 'Noma\'lum xatolik'}` 
      });
    }

    if (data.candidates && data.candidates[0]?.content?.parts[0]?.text) {
      return res.status(200).json({ reply: data.candidates[0].content.parts[0].text });
    }

    return res.status(200).json({ reply: 'Gemini javob matnini shakllantira olmadi.' });

  } catch (error) {
    return res.status(200).json({ reply: `Server xatosi: ${error.message}` });
  }
}
