'use strict';
/* =========================================================================
   GitHub API orqali doimiy saqlash (data/quizzes/*.json, data/users.json).
   Render qayta ishga tushganda disk tozalanadi, lekin GitHub repozitoriyasiga
   saqlangan fayllar keyingi deployda ham saqlanib qoladi va hech qachon
   yo'qolmaydi (hatto Supabase o'chib qolsa ham).
   ========================================================================= */

const GITHUB_REPO = process.env.GITHUB_REPO || 'xwzcl/quiz';
const GITHUB_BRANCH = process.env.GITHUB_BRANCH || 'main';

// Bir vaqtda bir nechta fayl yozilsa GitHub branch SHA to'qnashuvi (409)
// yuzaga kelmasligi uchun barcha so'rovlarni ketma-ket navbat bilan yuboramiz.
let queue = Promise.resolve();

function enqueue(fn) {
  const next = queue.then(fn, fn);
  queue = next.catch(() => {});
  return next;
}

function getToken() {
  return process.env.GITHUB_TOKEN || '';
}

function apiHeaders(token) {
  return {
    Authorization: 'token ' + token,
    'User-Agent': 'QuizaiServer',
    Accept: 'application/vnd.github.v3+json',
    'Content-Type': 'application/json'
  };
}

/**
 * GitHub repozitoriyasiga fayl yozadi yoki yangilaydi.
 * @param {string} repoPath - masalan: "data/quizzes/7-sinf-test.json"
 * @param {Buffer|string} content
 * @param {string} message
 */
function putFile(repoPath, content, message) {
  const token = getToken();
  if (!token) return Promise.resolve(false);

  return enqueue(async () => {
    try {
      const url = `https://api.github.com/repos/${GITHUB_REPO}/contents/${repoPath}`;
      const headers = apiHeaders(token);
      const buf = Buffer.isBuffer(content) ? content : Buffer.from(String(content), 'utf8');
      const b64 = buf.toString('base64');

      let sha = null;
      try {
        const getRes = await fetch(`${url}?ref=${encodeURIComponent(GITHUB_BRANCH)}`, { headers });
        if (getRes.ok) {
          const data = await getRes.json();
          sha = data.sha || null;
        }
      } catch (_) {}

      const payload = {
        message: message || `chore: sync ${repoPath}`,
        content: b64,
        branch: GITHUB_BRANCH
      };
      if (sha) payload.sha = sha;

      const putRes = await fetch(url, {
        method: 'PUT',
        headers,
        body: JSON.stringify(payload)
      });
      if (!putRes.ok) {
        const txt = await putRes.text().catch(() => '');
        console.error('[githubSync.putFile]', repoPath, putRes.status, txt.slice(0, 200));
        return false;
      }
      return true;
    } catch (e) {
      console.error('[githubSync.putFile]', repoPath, e.message);
      return false;
    }
  });
}

/**
 * GitHub repozitoriyasidan faylni o'chiradi.
 * @param {string} repoPath
 * @param {string} message
 */
function deleteFile(repoPath, message) {
  const token = getToken();
  if (!token) return Promise.resolve(false);

  return enqueue(async () => {
    try {
      const url = `https://api.github.com/repos/${GITHUB_REPO}/contents/${repoPath}`;
      const headers = apiHeaders(token);

      const getRes = await fetch(`${url}?ref=${encodeURIComponent(GITHUB_BRANCH)}`, { headers });
      if (!getRes.ok) return false;
      const data = await getRes.json();
      if (!data || !data.sha) return false;

      const delRes = await fetch(url, {
        method: 'DELETE',
        headers,
        body: JSON.stringify({
          message: message || `chore: delete ${repoPath}`,
          sha: data.sha,
          branch: GITHUB_BRANCH
        })
      });
      if (!delRes.ok) {
        const txt = await delRes.text().catch(() => '');
        console.error('[githubSync.deleteFile]', repoPath, delRes.status, txt.slice(0, 200));
        return false;
      }
      return true;
    } catch (e) {
      console.error('[githubSync.deleteFile]', repoPath, e.message);
      return false;
    }
  });
}

module.exports = { putFile, deleteFile };
