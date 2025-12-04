// src/session/sessionStore.js
const fs = require('fs');
const path = require('path');

const SESSIONS_FILE = path.join(__dirname, '../../sessions.json');
let sessions = {};

function loadSessions() {
    try {
        if (fs.existsSync(SESSIONS_FILE)) {
            const rawData = fs.readFileSync(SESSIONS_FILE, 'utf8');
            sessions = JSON.parse(rawData);
            console.log(`Sesiones cargadas desde ${SESSIONS_FILE}`);
        }
    } catch (err) {
        console.error('Error cargando sessions.json:', err);
        sessions = {};
    }
}

function saveSessions() {
    try {
        fs.writeFileSync(SESSIONS_FILE, JSON.stringify(sessions, null, 2), 'utf8');
    } catch (err) {
        console.error('Error guardando sessions.json:', err);
    }
}

function getSession(userNumber) {
  if (!sessions[userNumber]) {
    sessions[userNumber] = {
      state: 'awaiting_start',
      ticketData: {},
      isCorrecting: false,
      foundOpenTickets: [],
      ticketIdToUpdate: null,
      userEmail: null // Guardaremos el email del usuario aquí
    };
  }
  return sessions[userNumber];
};

function resetSession(userNumber) {
    const session = getSession(userNumber);
    const userEmail = session.userEmail; // Conservamos el email
    sessions[userNumber] = {
      state: 'awaiting_start',
      ticketData: {},
      isCorrecting: false,
      foundOpenTickets: [],
      ticketIdToUpdate: null,
      userEmail: userEmail
    };
}

/**
 * NUEVO: Busca en todas las sesiones para encontrar el número de WhatsApp
 * que corresponde a un email.
 */
function findUserNumberByEmail(email) {
    if (!email) return null;
    for (const userNumber in sessions) {
        if (sessions[userNumber].userEmail?.toLowerCase() === email.toLowerCase()) {
            return userNumber;
        }
    }
    return null;
}

module.exports = { getSession, resetSession, loadSessions, saveSessions, findUserNumberByEmail };