// js/chatbot.js - 3D Quizai UI + Xotira + DOCX to PDF
document.addEventListener('DOMContentLoaded', () => {
  function loadScript(src) {
    return new Promise((resolve) => {
      if (document.querySelector(`script[src="${src}"]`)) return resolve();
      const s = document.createElement('script');
      s.src = src;
      s.onload = resolve;
      document.head.appendChild(s);
    });
  }

  loadScript('https://cdnjs.cloudflare.com/ajax/libs/mammoth/1.6.0/mammoth.browser.min.js');
  loadScript('https://cdnjs.cloudflare.com/ajax/libs/html2pdf.js/0.10.1/html2pdf.bundle.min.js');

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
        <div class="chat-msg bot">Salom! Men Quizai yordamchisiman. Menga DOCX fayl tashlasangiz, uni darhol PDF qilib beraman yoki savollaringizga javob beraman.</div>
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

  const bubble = document.getElementById('ai-chat-bubble');
  const chatWindow = document.getElementById('ai-chat-window');
  const closeBtn = document.getElementById('ai-chat-close');
  const sendBtn = document.getElementById('ai-chat-send');
  const input = document.getElementById('ai-chat-input');
  const fileInput = document.getElementById('ai-file-input');
  const attachBtn = document.getElementById('ai-attach-btn');
  const messages = document.getElementById('ai-chat-messages');

  let chatHistory = [];

  bubble.onclick = () => {
    chatWindow.style.display = chatWindow.style.display === 'flex' ? 'none' : 'flex';
  };
  closeBtn.onclick = () => { chatWindow.style.display = 'none'; };
  attachBtn.onclick = () => { fileInput.click(); };

  function addMessage(htmlText, sender = 'bot') {
    const div = document.createElement('div');
    div.className = `chat-msg ${sender}`;
    div.innerHTML = htmlText;
    messages.appendChild(div);
    messages.scrollTop = messages.scrollHeight;
    return div;
  }

  // DOCX -> PDF Konvertatsiya
  async function convertDocxToPdf(file) {
    addMessage(`Fayl qabul qilindi: <b>${file.name}</b>`, 'user');
    chatHistory.push({ role: 'user', parts: [{ text: `Men ${file.name} nomli DOCX fayl yukladim.` }] });

    const statusDiv = addMessage(`⚙️ <b>${file.name}</b> PDF formatiga o‘tkazilmoqda...`, 'bot');

    try {
      const reader = new FileReader();
      reader.onload = async function(event) {
        const arrayBuffer = event.target.result;

        if (!window.mammoth || !window.html2pdf) {
          statusDiv.innerHTML = 'Kutubxonalar yuklanmoqda, iltimos 3 soniyadan keyin qayta tashlang.';
          return;
        }

        const result = await window.mammoth.convertToHtml({ arrayBuffer: arrayBuffer });
        const htmlContent = result.value;

        const element = document.createElement('div');
        element.style.padding = '20px';
        element.style.color = '#000';
        element.style.fontFamily = 'Arial, sans-serif';
        element.innerHTML = htmlContent;

        const opt = {
          margin: 10,
          filename: file.name.replace('.docx', '.pdf'),
          image: { type: 'jpeg', quality: 0.98 },
          html2canvas: { scale: 2 },
          jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' }
        };

        window.html2pdf().set(opt).from(element).outputPdf('blob').then((pdfBlob) => {
          const pdfUrl = URL.createObjectURL(pdfBlob);
          const pdfName = file.name.replace('.docx', '.pdf');

          // 3D Bosiladigan Tugma (.ai-3d-btn)
          statusDiv.innerHTML = `
            ✅ <b>${pdfName}</b> tayyor bo‘ldi!<br>
            <a href="${pdfUrl}" download="${pdfName}" class="ai-3d-btn">
              📥 PDF faylni yuklab olish
            </a>
          `;

          chatHistory.push({ role: 'model', parts: [{ text: `Foydalanuvchining ${file.name} fayli muvaffaqiyatli PDF qilindi.` }] });
        });
      };
      reader.readAsArrayBuffer(file);
    } catch (err) {
      statusDiv.innerHTML = 'Faylni konvertatsiya qilishda xatolik yuz berdi.';
    }
  }

  // Matn yuborish
  async function handleSend() {
    const text = input.value.trim();
    if (!text) return;

    addMessage(text, 'user');
    input.value = '';

    chatHistory.push({ role: 'user', parts: [{ text: text }] });

    const loadingDiv = addMessage('...', 'bot');

    try {
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ history: chatHistory })
      });
      const data = await res.json();
      loadingDiv.remove();

      const reply = data.reply || 'Javob olindi.';
      addMessage(reply, 'bot');

      chatHistory.push({ role: 'model', parts: [{ text: reply }] });
    } catch (err) {
      loadingDiv.remove();
      addMessage('Server bilan aloqa uzildi.', 'bot');
    }
  }

  sendBtn.onclick = handleSend;
  input.addEventListener('keypress', (e) => {
    if (e.key === 'Enter') handleSend();
  });

  fileInput.addEventListener('change', () => {
    if (fileInput.files.length > 0) {
      convertDocxToPdf(fileInput.files[0]);
      fileInput.value = '';
    }
  });
});
