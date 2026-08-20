# Quizzy Live — jonli quiz platformasi

Ko'k-yashil, minimalistik uslubdagi real vaqtli quiz sayti: host quiz tuzadi,
o'yinchilar 6 xonali kod bilan qo'shiladi, har savol **1000 balldan 0 gacha**
tushadigan hisoblagich bilan o'ynaladi.

---

## 1. Ishga tushirish

```bash
npm install --prefix server
```

```bash
npm start --prefix server
```

So'ng brauzerda: <http://localhost:8000>

> Server ham API, ham WebSocket, ham saytning o'zini (statik fayllar) beradi —
> alohida frontend server kerak emas.

---

## 2. Kalitlarni ulash (`server/.env`)

`server/.env.example` faylidan nusxa oling:

```bash
cp server/.env.example server/.env
```

### 2.1. Google OAuth (host uchun yagona kirish usuli)

1. <https://console.cloud.google.com/apis/credentials>
2. **Create Credentials → OAuth client ID → Web application**
3. **Authorized JavaScript origins**:
   - `http://localhost:8000`
   - va ishlab turgan domeningiz, masalan `https://quiz.example.uz`
4. Olingan **Client ID** ni `.env` ga yozing:

```
GOOGLE_CLIENT_ID=1234567890-abc123.apps.googleusercontent.com
```

Ixtiyoriy — faqat ma'lum o'qituvchilar host bo'lsin:

```
HOST_ALLOWLIST=ustoz@maktab.uz,direktor@maktab.uz
```

> Token brauzerda emas, **serverda** Google'ning ochiq kalitlari bilan
> tekshiriladi (`server/auth.js`), `aud` va `iss` solishtiriladi.

### 2.2. AI kaliti

Standart provayder — Google Gemini:

```
AI_PROVIDER=gemini
GEMINI_API_KEY=...        # https://aistudio.google.com/apikey
GEMINI_MODEL=gemini-3.6-flash
```

Muqobil variantlar (bittasini tanlang):

```
AI_PROVIDER=anthropic
ANTHROPIC_API_KEY=...
ANTHROPIC_MODEL=claude-sonnet-5
```

```
AI_PROVIDER=openai
OPENAI_API_KEY=...
OPENAI_MODEL=gpt-4o-mini
```

> PDF ni to'g'ridan-to'g'ri modelga yuborish **gemini** va **anthropic** da
> ishlaydi. Boshqa provayderda PDF matni brauzerda (pdf.js orqali) ajratib
> olinadi va matn sifatida yuboriladi.

### 2.3. Test kirishi

`.env` da `ALLOW_DEV_LOGIN=1` bo'lsa, Google Client ID bo'lmasa ham
"Test rejimida kirish" ishlaydi. **Saytni e'lon qilishdan oldin `0` qiling.**

---

## 3. Savol turlari

| Tur | Nomi | Tavsifi |
|---|---|---|
| `buttons` | Tugmalar | Bitta to'g'ri javob |
| `checkboxes` | Tasdiqlash katakchalari | Bir nechta to'g'ri javob (qisman ball) |
| `reorder` | Ketma-ketlik | To'g'ri tartibga joylash (qisman ball) |
| `range` | Oraliq / slayder | Shkala bo'yicha taxmin, ruxsat etilgan farq bilan |
| `location` | Joylashuv | Xaritada (OpenStreetMap) nuqta belgilash |
| `pinpoint` | Aniq nuqta | Rasm ustida aniq joyni ko'rsatish |
| `type` | Javobni yozish | Matnli javob (imlo xatosiga chidamli) |
| `info` | Ma'lumot slaydi | Savolsiz ma'lumot paneli |
| `match` | **Moslashtirish (FINAL)** | 4 juftlik — doim oxirgi savol |

**AI yordami** — alohida savol turi emas, balki generator: mavzu, matn yoki
PDF dan yuqoridagi turlarni avtomatik yaratadi va oxiriga final moslashtirish
savolini qo'shadi. Yaratilgan savollarning **hammasini qo'lda tahrirlash mumkin**.

---

## 4. Ball tizimi

- Har savol **1000** balldan boshlanadi (host har savolga o'zgartira oladi).
- Vaqt o'tgani sari ball chiziqli ravishda **0** ga tushadi.
- O'yinchi javobni belgilagan lahzada hisoblagich **to'xtaydi** — o'sha ball muzlatiladi.
- Javob to'g'ri bo'lsa muzlatilgan ball qo'shiladi; qisman to'g'ri javoblarda
  (katakchalar, ketma-ketlik, moslashtirish, oraliq, joylashuv, nuqta) ulushga
  mos ball beriladi.
- To'g'ri javob **hisoblagich 0 ga tushganda** (yoki hamma javob berganda)
  ochiladi.
- Yakunda: podium (1-2-3 o'rin) va qolgan o'rinlar to'liq reytingda.

---

## 5. Fayllar tuzilishi

```
index.html            sahifa qobig'i (barcha ekranlar)
styles.css            ko'k-yashil minimalistik dizayn tokenlari va komponentlar
js/qtypes.js          savol turlari + ball hisoblash (brauzer va server birga ishlatadi)
js/i18n.js            UZ / RU / EN tarjimalari
js/app.js             qobiq: til, mavzu, ekranlar, Google kirish, WebSocket
js/editor.js          quiz muharriri + AI generatsiya paneli
js/play.js            o'yin ekranlari (host va o'yinchi), barcha turlar
js/avatars.js         SVG avatarlar
js/data.js            namuna savollar
js/hero3d.js          bosh sahifadagi 3D vizual
server/server.js      HTTP (statik + API) va WebSocket serveri
server/rooms.js       o'yin dvigateli (xonalar, savol oqimi, ball)
server/auth.js        Google ID token tekshiruvi + sessiyalar
server/ai.js          AI provayderlari va promptlar
server/config.js      .env o'qish
```

---

## 6. Ishlab chiqishda foydali

- Namuna quiz: dashboarddagi **Namuna** tugmasi.
- Qoralama avtomatik `localStorage` ga saqlanadi.
- Server konsolida Google/AI sozlamalari holati ko'rsatiladi.
