# Loyiha Qoidalari va Xotirasi (Memory & Guidelines)

Ushbu qoidalar har bir yangi chatda avtomatik yuklanadi. Har doim qat'iy amal qilinishi shart!

## 1. Loyiha Haqida Xotira (Kontekst)
- **Loyiha nomi va maqsadi:** [Quizai.uz](https://quizai.uz) — O‘zbekiston maktab darsliklari, fanlar, boblar va umumiy intellektual bilimlar bo‘yicha real-vaqtda interaktiv o‘yinlar (Kahoot/Quizizz analogi), onlayn testlar hamda AI yordamida avtomatik test tuzish platformasi.
- **Asosiy yo‘nalishlari:**
  - Jonli xonalar (Lobby/Room) va WebSocket orqali ko‘p o‘yinchili musobaqalar (yakkalik va guruhli jang).
  - Fan, sinf va boblar bo‘yicha testlar banki (darsliklar asosida).
  - Telegram bot (@quizaiuzbot) orqali avtomatik test tuzish, to‘lov kvitansiyalarini qabul qilish va avatarlar boshqaruvi.
  - Admin paneli orqali foydalanuvchilar kirishi, ta'rif muddati, saqlangan testlar va avatarlarni boshqarish.
- **Ishlatilgan texnologiyalar:**
  - **Backend:** Node.js (Vanilla HTTP + WebSocket server, `server/server.js`, `server/rooms.js`).
  - **Frontend:** HTML5, CSS3 (`styles.css`), Vanilla JavaScript (`js/app.js`, `js/play.js`, `js/editor.js`, `js/admin.js`, `js/avatars.js`).
  - **Ma'lumotlar bazasi:** Supabase (PostgreSQL) — foydalanuvchilar, kirish ruxsatlari, limitlar va to‘lovlar.
  - **Fayllar va Media:** Mahalliy `avatar/` papkasi + GitHub API orqali doimiy sinxronizatsiya (`xwzcl/quiz`).
  - **Server/Deploy:** Render Cloud Hosting (`quizai-uz`, domens: `https://quizai.uz`).
- **Asosiy boshqaruv va muhim qoidalar:**
  - Supabase jadvallari (`users`, `profiles`, `payments`) tuzilmasi va mavjud foydalanuvchilar balansiga to‘g‘ridan-to‘g‘ri tegilmaydi.
  - Ishlayotgan WebSocket mexanizmi, ball hisoblash tizimi va o‘yin mantig‘i ehtiyotkorlik bilan saqlanadi.

## 2. Limit va Tokenlarni Tejash (Qat'iy qoidalar)
1. **Katta kod fayllarini to'liq o'qimaslik:** Fayllarni boshidan oxirigacha o'qish qat'iyan man etiladi. Faqat aniq kerakli qatorlar (`StartLine`/`EndLine`) o'qilsin.
2. **Qisqa va lo'nda javob berish:** Tushuntirishlar o'zbek tilida, qisqa, aniq, ortiqcha takrorlarsiz va to'g'ridan-to'g'ri amaliy yechim bilan berilsin.
3. **Subagentlarni tejash:** Brauzer, qidiruv yoki boshqa og'ir yordamchi agentlar o'zboshimchalik bilan chaqirilmaydi. Faqat foydalanuvchi to'g'ridan-to'g'ri buyursagina ishlatilsin.
4. **Javobda butun kodni qaytarmaslik:** Javoblarda butun fayl kodi qayta yozib chiqarilmaydi. Faqat o'zgargan aniq blok yoki funksiya ko'rsatilsin.
5. **Terminal chiqishini cheklash:** Buyruqlar natijasi ulkan bo'lsa (loglar, ro'yxatlar), hammasi birdaniga o'qilmaydi, filtrlanadi yoki limitlanadi (`head`, `tail`, `grep`, `Select-Object`).
6. **Katta papkalarni chetlab o'tish:** Qidiruv paytida `node_modules`, `.git`, `venv`, `build` kabi og'ir papkalar ichiga kirmaslik.

## 3. Kod Xavfsizligi va Test Qoidasi
1. **Kodni buzmaslik:** Mavjud ishlayotgan boshqa kodlarga tegilmaydi. Faqat foydalanuvchi so'ragan aniq joy o'zgartiriladi.
2. **O'zboshimchalik bilan test qilmaslik (QAT'IY QOIDA):** Kod yozilgach yoki tuzatilgach, o'zboshimchalik bilan test/tekshiruv o'tkazilmaydi. Agar test zarur bo'lsa, AVVAL foydalanuvchidan ruxsat so'raladi: *"Tekshirib ko'raymi?"*. Foydalanuvchi *"ha"* demaguncha mutlaqo test qilinmaydi.
