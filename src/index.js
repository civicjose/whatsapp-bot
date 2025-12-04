// src/index.js
const { Client, LocalAuth } = require('whatsapp-web.js');
const qrcode = require('qrcode-terminal');
const { handleIncomingMessage } = require('./controllers/conversationController');
const { checkAndSendNotifications, loadNotifiedIds } = require('./services/notificationService');
const { loadSessions, saveSessions } = require('./session/sessionStore');

console.log("Iniciando bot...");
loadSessions(); // Carga las sesiones de usuario
loadNotifiedIds(); // Carga los IDs de los tickets ya notificados

const client = new Client({
  authStrategy: new LocalAuth(),
  puppeteer: {
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox']
  },
  webVersionCache: {
    type: 'remote',
    remotePath: 'https://raw.githubusercontent.com/wppconnect-team/wa-version/main/html/2.2412.54.html'
  }
});

client.on('qr', (qr) => {
  console.log("¡Escanea este código QR con tu WhatsApp!");
  qrcode.generate(qr, { small: true });
});

client.on('ready', () => {
  console.log("✅ ¡Bot conectado y listo para trabajar!");

  // --- INICIAMOS EL VIGILANTE DE NOTIFICACIONES ---
  // Revisará cada 5 minutos (300000 milisegundos)
  console.log("📢 Servicio de notificaciones activado. Revisando cada 5 minutos.");
  checkAndSendNotifications(client); // Una revisión inmediata al arrancar
  setInterval(() => checkAndSendNotifications(client), 300000);
});

client.on('message', async (msg) => {
  if (msg.from.endsWith('@g.us') || msg.fromMe) return;

  try {
    await handleIncomingMessage(msg);
  } catch (error) {
    console.error("Ha ocurrido un error inesperado al manejar el mensaje:", error);
    await msg.reply("Lo siento, algo salió muy mal. Por favor, intenta de nuevo.");
  } finally {
    // Guardamos el estado de la sesión después de cada mensaje
    saveSessions();
  }
});

client.initialize().catch(error => {
    console.error("❌ Error fatal durante la inicialización del cliente:", error);
});