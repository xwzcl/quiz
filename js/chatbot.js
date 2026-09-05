document.addEventListener('DOMContentLoaded', () => {
  const widgetHtml = `
    <button id="ai-chat-bubble" title="AI Yordamchi">💬</button>
    <div id="ai-chat-window">
      <div id="ai-chat-header">
        <div class="chat-title-box">
          <div class="chat-status-dot"></div>
          <span>Quizai Yordamchi</span>
        </div>
        <span id="ai-chat-close">✕</span>
      </div>
      <div id="ai-chat-messages">
        <div class="chat-msg bot">Salom! Men Quizai yordamchisiman. Savolingiz bormi? Yoki DOCX faylingizni PDF qilib beraymi?</div>
      </div>
      <div id="ai-chat-footer">
        <input type="file" id="ai-file-input" accept=".docx" style="display:none;" />
        <button class="chat-icon-btn" id="ai-attach-btn" title="DOCX fayl">📎</button>
        <input type="text" id="ai-chat-input" placeholder="Xabar yozing..." />
        <button id="ai-chat-send">➤</button>
      </div>
    </div>
  `;
  document.body.insertAdjacentHTML('beforeend', widgetHtml);

  const bubble = document.getElementById('ai-chat-bubble');
  const chatWindow = document.getElementById('ai-chat-window');
  const closeBtn = document.getElementById('ai-chat-close');
  const sendBtn = document.getElementById('ai-chat-send');
  const input = document.getElementById('ai-chat-input');
  const fileInput = document.getElementById('ai-file-input');
  const attachBtn = document.getElementById('ai-attach-btn');
  const messages = document.getElementById('ai-chat-messages');

  bubble.onclick = () => {
    chatWindow.style.display = chatWindow.style.display === 'flex' ? 'none' : 'flex';
  };
  closeBtn.onclick = () => { chatWindow.style.display = 'none'; };
  attachBtn.onclick = () => { fileInput.click(); };

  function addMessage(text, sender = 'bot', downloadUrl = null) {
    const div = document.createElement('div');
    div.className = `chat-msg ${sender}`;
    div.innerHTML = text;
    if (downloadUrl) {
      div.innerHTML += `<br><a href="${downloadUrl}" target="_blank" style="display:inline-block; margin-top:8px; color:#2dd4bf; font-weight:bold; text-decoration:underline;">📥 PDF-ni yuklab olish</a>`;
    }
    messages.appendChild(div);
    messages.scrollTop = messages.scrollHeight;
  }

  async function handleSend() {
    const text = input.value.trim();
    const file = fileInput.files[0];

    if (!text && !file) return;

    if (file) {
      addMessage(`Fayl yuklandi: <b>${file.name}</b>`, 'user');
      addMessage(`Hozirda DOCX konvertatsiya jarayoni faollashtirilmoqda...`, 'bot');
      fileInput.value = '';
      return;
    }

    addMessage(text, 'user');
    input.value = '';

    const loadingDiv = document.createElement('div');
    loadingDiv.className = 'chat-msg bot';
    loadingDiv.textContent = 'O‘ylamoqda...';
    messages.appendChild(loadingDiv);
    messages.scrollTop = messages.scrollHeight;

    try {
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: text })
      });
      const data = await res.json();
      loadingDiv.remove();
      addMessage(data.reply || 'Javob olindi.', 'bot');
    } catch (err) {
      loadingDiv.remove();
      addMessage('Xatolik yuz berdi. Server bilan aloqa yo‘q.', 'bot');
    }
  }

  sendBtn.onclick = handleSend;
  input.addEventListener('keypress', (e) => {
    if (e.key === 'Enter') handleSend();
  });
});
