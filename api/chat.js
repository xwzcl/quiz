// api/chat.js - To'liq Xotirali (Memory) Gemini
export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ reply: 'Faqat POST' });

  // 1. API KALIT
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return res.status(200).json({ reply: 'Serverda GEMINI_API_KEY topilmadi.' });
  }

  // 2. 👇 MANA SHU YERGA XOHLAGAN MODELINGIZNI QO'YISHINGIZ MUMKIN:
  // Masalan: 'gemini-2.5-flash', 'gemini-2.0-flash', yoki 'gemini-2.5-flash-lite'
  const MODEL_NAME = 'gemini-3.5-flash-lite';

  const { history } = req.body || {};
  if (!history || !Array.isArray(history) || history.length === 0) {
    return res.status(200).json({ reply: 'Xabarlar tarixi bo‘sh.' });
  }

  try {
    const geminiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${MODEL_NAME}:generateContent?key=${apiKey}`;

    const response = await fetch(geminiUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: history, // Yordamchining butun xotirasi (Chat history)
        systemInstruction: {
          parts: [{ text: "Siz Quizai.uz saytining o'zbekcha aqlli yordamchisisiz. Avvalgi gaplarni eslab qoling. Juda tez, do'stona va qisqa javob bering." }]
        },
        generationConfig: {
          maxOutputTokens: 250,
          thinkingConfig: {
            thinkingBudget: 0 // Tez ishlashi uchun
          }
        }
      })
    });

    const data = await response.json();

    if (data.candidates && data.candidates[0]?.content?.parts[0]?.text) {
      return res.status(200).json({
        reply: data.candidates[0].content.parts[0].text
      });
    }

    if (data.error) {
      return res.status(200).json({ reply: `Xatolik: ${data.error.message}` });
    }

    return res.status(200).json({ reply: 'Javob ololmadi.' });

  } catch (error) {
    return res.status(200).json({ reply: `Server xatosi: ${error.message}` });
  }
}
