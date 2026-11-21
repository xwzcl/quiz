'use strict';
/* =========================================================================
   Ovoz (TTS) — matnni mp3 ga aylantiradi.
   Faqat o'yin oxirida natijalarni e'lon qilish uchun ishlatiladi
   (savollar ovoz chiqarib o'qilmaydi).

   Uch provayder:
     edge   — Microsoft Edge TTS (bepul, API kalitsiz, uz-UZ-SardorNeural)
     azure  — Azure Speech, o'zbekcha ovoz (uz-UZ-SardorNeural / MadinaNeural)
     navoiy — navoiy-ai.uz yoki shunga o'xshash endpoint (URL .env'da)
   ========================================================================= */

const config = require('./config');

const MAX_CHARS = 600;

function xmlEscape(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/* ------------------------------------------------------------- Edge TTS */
// Microsoft Edge bepul TTS servisi — hech qanday API kalit talab qilmaydi.
// uz-UZ-SardorNeural va uz-UZ-MadinaNeural ovozlarini tabiiy o'qiydi.
async function edgeSpeak(text, voiceOverride) {
  const v = (voiceOverride || (config.tts.edge && config.tts.edge.voice) || 'uz-UZ-SardorNeural').trim();

  // 1-usul: msedge-tts (Node.js npm kutubxonasi orqali toza JS)
  try {
    const { MsEdgeTTS, OUTPUT_FORMAT } = require('msedge-tts');
    const tts = new MsEdgeTTS();
    await tts.setMetadata(v, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);
    const { audioStream } = tts.toStream(text);
    const chunks = [];
    for await (const chunk of audioStream) {
      chunks.push(chunk);
    }
    const buf = Buffer.concat(chunks);
    if (buf && buf.length > 500) return buf;
  } catch (e) {
    // msedge-tts o'rnatilmagan bo'lsa yoki xato bersa, Python zaxirasiga o'tamiz
  }

  // 2-usul: Python edge-tts (zaxira: agar tizimda python va edge-tts bo'lsa)
  return new Promise((resolve, reject) => {
    const { spawn } = require('child_process');
    const pyCode = [
      'import asyncio, sys, edge_tts',
      'async def run():',
      '    c = edge_tts.Communicate(sys.argv[1], sys.argv[2])',
      '    async for chunk in c.stream():',
      '        if chunk.get("type") == "audio":',
      '            sys.stdout.buffer.write(chunk["data"])',
      'asyncio.run(run())'
    ].join('\n');

    const proc = spawn('python', ['-c', pyCode, text, v], {
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe']
    });

    const chunks = [];
    let err = '';
    proc.stdout.on('data', (d) => chunks.push(d));
    proc.stderr.on('data', (d) => { err += d.toString(); });
    proc.on('error', (err) => reject(new Error('edge_tts_exec_error: ' + err.message)));
    proc.on('close', (code) => {
      if (code === 0 && chunks.length) {
        const buf = Buffer.concat(chunks);
        if (buf.length > 200) return resolve(buf);
      }
      reject(new Error('edge_tts_failed: ' + (err || ('code ' + code))));
    });
  });
}

/* --------------------------------------------------------------- Azure */
async function azureSpeak(text, voiceOverride) {
  const { key, region, voice } = config.tts.azure;
  const v = (voiceOverride || voice).trim();
  const lang = v.split('-').slice(0, 2).join('-') || 'uz-UZ';
  // Natijalarni "baqirib", hayajon bilan e'lon qilish uchun: ovoz baland,
  // pastroq (yo'g'onroq) va tantanavor bo'lsin.
  const ssml =
    '<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" ' +
    'xmlns:mstts="https://www.w3.org/2001/mstts" xml:lang="' + lang + '">' +
    '<voice name="' + xmlEscape(v) + '">' +
    '<prosody rate="+2%" pitch="-12%" volume="+60%">' +
    xmlEscape(text) +
    '</prosody></voice></speak>';

  const res = await fetch('https://' + region + '.tts.speech.microsoft.com/cognitiveservices/v1', {
    method: 'POST',
    headers: {
      'Ocp-Apim-Subscription-Key': key,
      'Content-Type': 'application/ssml+xml',
      'X-Microsoft-OutputFormat': 'audio-24khz-48kbitrate-mono-mp3',
      'User-Agent': 'quizzy-live'
    },
    body: ssml
  });
  if (!res.ok) throw new Error('azure_' + res.status + '_' + (await res.text()).slice(0, 200));
  return Buffer.from(await res.arrayBuffer());
}

/* -------------------------------------------------------------- navoiy */
// navoiy-ai.uz API shakli har xil bo'lishi mumkin, shuning uchun javob
// audio bo'lsa ham, JSON ({audio: base64} yoki {url: "..."}) bo'lsa ham
// tushunadigan qilib yozilgan.
async function navoiySpeak(text, voiceOverride) {
  const { url, key, voice } = config.tts.navoiy;
  const headers = { 'Content-Type': 'application/json' };
  if (key) {
    headers.Authorization = 'Bearer ' + key;
    headers['X-API-KEY'] = key;
  }
  const res = await fetch(url, {
    method: 'POST',
    headers: headers,
    body: JSON.stringify({ text: text, voice: voiceOverride || voice, format: 'mp3' })
  });
  if (!res.ok) throw new Error('navoiy_' + res.status + '_' + (await res.text()).slice(0, 200));

  const ctype = String(res.headers.get('content-type') || '');
  if (ctype.indexOf('audio') === 0 || ctype.indexOf('octet-stream') >= 0) {
    return Buffer.from(await res.arrayBuffer());
  }
  const data = await res.json().catch(() => null);
  if (!data) throw new Error('navoiy_bad_response');
  const b64 = data.audio || data.audioContent || data.data || (data.result && data.result.audio);
  if (typeof b64 === 'string' && b64.length > 100) {
    return Buffer.from(b64.replace(/^data:[^,]+,/, ''), 'base64');
  }
  const link = data.url || data.audio_url || (data.result && data.result.url);
  if (typeof link === 'string' && /^https?:/.test(link)) {
    const a = await fetch(link);
    if (!a.ok) throw new Error('navoiy_audio_' + a.status);
    return Buffer.from(await a.arrayBuffer());
  }
  throw new Error('navoiy_no_audio');
}

// Kirill alifbosidagi matnlarni o'zbek lotin alifbosiga o'girish:
// Kirillcha yozilgan o'yinchi ismlari, savollar yoki natijalar ovoz sintezatori
// (Edge/Azure TTS) tomonidan toza, ravon va sof o'zbek tilida o'qilishi uchun.
function cyrillicToLatin(s) {
  if (!s || !/[\u0400-\u04FF]/.test(s)) return String(s || '');
  const map = {
    'А':'A','а':'a','Б':'B','б':'b','В':'V','в':'v','Г':'G','г':'g',
    'Д':'D','д':'d','Е':'E','е':'e','Ё':'Yo','ё':'yo','Ж':'J','ж':'j',
    'З':'Z','з':'z','И':'I','и':'i','Й':'Y','й':'y','К':'K','к':'k',
    'Л':'L','л':'l','М':'M','м':'m','Н':'N','н':'n','О':'O','о':'o',
    'П':'P','п':'p','Р':'R','р':'r','С':'S','с':'s','Т':'T','т':'t',
    'У':'U','у':'u','Ф':'F','ф':'f','Х':'X','х':'x','Ц':'Ts','ц':'ts',
    'Ч':'Ch','ч':'ch','Ш':'Sh','ш':'sh','Щ':'Sh','щ':'sh','Ъ':'\'','ъ':'\'',
    'Ь':'','ь':'','Э':'E','э':'e','Ю':'Yu','ю':'yu','Я':'Ya','я':'ya',
    'Ў':'O‘','ў':'o‘','Қ':'Q','қ':'q','Ғ':'G‘','ғ':'g‘','Ҳ':'H','ҳ':'h'
  };
  // So'z boshida yoki unlilardan keyin kelgan 'Е/е' -> 'Ye/ye'
  let str = String(s)
    .replace(/(^|[\s\p{P}])Е/gu, '$1Ye')
    .replace(/(^|[\s\p{P}])е/gu, '$1ye')
    .replace(/([АЕЁИОУЎЭЮЯаеёиоуўэюя])Е/g, '$1Ye')
    .replace(/([АЕЁИОУЎЭЮЯаеёиоуўэюя])е/g, '$1ye');
  return str.replace(/[\u0400-\u04FF]/g, (ch) => (map[ch] !== undefined ? map[ch] : ch));
}

// O'zbek lotin alifbosidagi o‘ va g‘ harflarini to'g'ri o'qish va
// TTS ovoz sintezatori xatolarini (masalan "sovg'a" -> "sovfag", "1-o'rin" -> "birinchi bir")
// oldini olish uchun matnni fonetik tozalaymiz.
function fixUzbekApostrophe(s) {
  let str = cyrillicToLatin(s);
  // O'zbek lotin o‘ va g‘ harflari
  str = str.replace(/([oOgG])[ʻ'‘`]/g, '$1ʻ');
  // Edge TTS'da "sovg'a" / "sovg'amiz" so'zi buzilib "sovfagmiz" bo'lib qoladi — uni mukofot bilan almashtiramiz
  str = str.replace(/sovg[ʻ'‘`]a(miz)?/gi, 'mukofot$1');
  // Raqamli "1-o'rin", "2-o'rin", "3-o'rin" kelib qolsa, "birinchi bir" deb aytmasligi uchun to'liq so'zga o'giramiz
  str = str.replace(/\b1-(o[ʻ'‘`]rin)?/gi, 'birinchi $1');
  str = str.replace(/\b2-(o[ʻ'‘`]rin)?/gi, 'ikkinchi $1');
  str = str.replace(/\b3-(o[ʻ'‘`]rin)?/gi, 'uchinchi $1');
  return str;
}

/* ----------------------------------------------------------------- API */
async function speak(text, voice) {
  if (!config.tts.enabled) throw new Error('tts_not_configured');
  const clean = fixUzbekApostrophe(String(text || '').replace(/\s+/g, ' ').trim().slice(0, MAX_CHARS));
  if (!clean) throw new Error('no_text');
  if (config.tts.provider === 'edge') return edgeSpeak(clean, voice);
  if (config.tts.provider === 'azure') return azureSpeak(clean, voice);
  if (config.tts.provider === 'navoiy') return navoiySpeak(clean, voice);
  throw new Error('tts_not_configured');
}

function info() {
  let voice = 'uz-UZ-SardorNeural';
  if (config.tts.provider === 'azure') voice = config.tts.azure.voice;
  else if (config.tts.provider === 'navoiy') voice = config.tts.navoiy.voice;
  else if (config.tts.provider === 'edge') voice = (config.tts.edge && config.tts.edge.voice) || 'uz-UZ-SardorNeural';
  return {
    enabled: config.tts.enabled,
    provider: config.tts.provider,
    voice: voice
  };
}

module.exports = { speak, info };
