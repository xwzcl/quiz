document.addEventListener('DOMContentLoaded', () => {
  // 1. Chatbot HTML tuzilmasini sahifaga avtomatik qo'shish
  const widgetHtml = `
    <button id="ai-chat-bubble" title="AI Yordamchi">💬</button>
    <div id="ai-chat-window">
      <div id="ai-chat-header">
        <span>✨ Gemini AI & Konvertor</span>
        <span id="ai-chat-close">✕</span>
      </div>
      <div id="ai-chat-messages">
        <div class="chat-msg bot">Salom! Men sizga savollaringizga javob berishim yoki <b>DOCX</b> fayllaringizni <b>PDF</b> qilib berishim mumkin. 📎 tugmasi orqali fayl yuklashingiz mumkin.</div>
      </div>
      <div id="ai-chat-footer">
        <input type="file" id="ai-file-input" accept=".docx" style="display:none;" />
        <button class="chat-icon-btn" id="ai-attach-btn" title="DOCX fayl yuklash">📎</button>
        <input type="text" id="ai-chat-input" placeholder="Xabar yozing..." />
        <button id="ai-chat-send">➤</button>
      </div>
    </div>
  `;
  document.body.insertAdjacentHTML('beforeend', widgetHtml);

  // Elementlar
  const bubble = document.getElementById('ai-chat-bubble');
  const chatWindow = document.getElementById('ai-chat-window');
  const closeBtn = document.getElementById('ai-chat-close');
  const sendBtn = document.getElementById('ai-chat-send');
  const input = document.getElementById('ai-chat-input');
  const fileInput = document.getElementById('ai-file-input');
  const attachBtn = document.getElementById('ai-attach-btn');
  const messages = document.getElementById('ai-chat-messages');

  // Oyna ochish / yopish
  bubble.onclick = () => {
    chatWindow.style.display = chatWindow.style.display === 'flex' ? 'none' : 'flex';
  };
  closeBtn.onclick = () => { chatWindow.style.display = 'none'; };
  attachBtn.onclick = () => { fileInput.click(); };

  // Xabar qo'shish funksiyasi
  function addMessage(text, sender = 'bot', downloadUrl = null) {
    const div = document.createElement('div');
    div.className = `chat-msg ${sender}`;
    div.innerHTML = text;
    if (downloadUrl) {
      div.innerHTML += `<br><a href="${downloadUrl}" target="_blank" style="display:inline-block; margin-top:6px; color:#10b981; font-weight:bold; text-decoration:underline;">📥 PDF-ni yuklab olish</a>`;
    }
    messages.appendChild(div);
    messages.scrollTop = messages.scrollHeight;
  }

  // Yuborish funksiyasi
  async function handleSend() {
    const text = input.value.trim();
    const file = fileInput.files[0];

    if (!text && !file) return;

    if (file) {
      addMessage(`Fayl: ${file.name}`, 'user');
    } else {
      addMessage(text, 'user');
    }

    input.value = '';
    
    // Yuklanmoqda animatsiyasi
    const loadingDiv = document.createElement('div');
    loadingDiv.className = 'chat-msg bot';
    loadingDiv.textContent = 'Javob tayyorlanmoqda...';
    messages.appendChild(loadingDiv);
    messages.scrollTop = messages.scrollHeight;

    const formData = new FormData();
    if (text) formData.append('message', text);
    if (file) formData.append('file', file);
    fileInput.value = ''; // tozalash

    try {
      // Backend manzili (/api/chat)
      const res = await fetch('/api/chat', {
        method: 'POST',
        body: formData
      });
      const data = await res.json();
      
      loadingDiv.remove();
      addMessage(data.reply || 'Tayyor!', 'bot', data.downloadUrl);
    } catch (err) {
      loadingDiv.remove();
      addMessage('Xatolik yuz berdi. Server bilan aloqa yo‘q.', 'bot');
    }
  }

  sendBtn.onclick = handleSend;
  input.addEventListener('keypress', (e) => {
    if (e.key === 'Enter') handleSend();
  });

  fileInput.addEventListener('change', () => {
    if (fileInput.files.length > 0) {
      handleSend();
    }
  });
});
