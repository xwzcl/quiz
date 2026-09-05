// api/chat.js (Vercel Serverless Function)
export default async function handler(req, res) {
  // CORS ruxsati
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ reply: 'Faqat POST so‘rovlar qabul qilinadi' });
  }

  try {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return res.status(500).json({ reply: 'Serverda GEMINI_API_KEY topilmadi. Vercel Environment Variables’ga kalitni kiriting.' });
    }

    const { message } = req.body || {};
    if (!message) {
      return res.status(400).json({ reply: 'Xabar bo‘sh bo‘lishi mumkin emas.' });
    }

    // Google Gemini 1.5 / 2.0 Flash API chaqiruvi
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
          parts: [{ text: "Siz Quizai.uz saytining aqlli va xushmuomala yordamchisisiz. Foydalanuvchiga o'zbek tilida qisqa, aniq va do'stona javob bering." }]
        }
      })
    });

    const data = await response.json();

    if (data.candidates && data.candidates[0]?.content?.parts[0]?.text) {
      const botReply = data.candidates[0].content.parts[0].text;
      return res.status(200).json({ reply: botReply });
    } else {
      return res.status(200).json({ reply: 'Gemini javob bera olmadi. Iltimos, qaytadan urinib ko‘ring.' });
    }
  } catch (error) {
    console.error('Gemini xatosi:', error);
    return res.status(500).json({ reply: 'Serverda kutilmagan xatolik yuz berdi.' });
  }
}
