// src/services/glpiService.js
const axios = require('axios');
const { GLPI_API_URL, GLPI_APP_TOKEN, GLPI_USER_TOKEN } = require('../config');

let sessionToken = null;

async function initSession() {
  const url = `${GLPI_API_URL}/initSession`;
  try {
    const response = await axios.get(url, {
      params: { 'user_token': GLPI_USER_TOKEN },
      headers: { 'App-Token': GLPI_APP_TOKEN }
    });
    if (response.data?.session_token) {
      sessionToken = response.data.session_token;
      console.log("✅ Sesión con GLPI iniciada correctamente.");
      return sessionToken;
    }
    throw new Error("La respuesta de GLPI no contiene un session_token.");
  } catch (error) {
    sessionToken = null;
    const status = error.response ? error.response.status : 'N/A';
    const data = error.response ? JSON.stringify(error.response.data) : error.message;
    console.error(`❌ Error fatal al iniciar sesión en GLPI (Status: ${status}): ${data}`);
    throw new Error(`Request failed with status code ${status}`);
  }
}

async function glpiRequest(requestFunction) {
  try {
    if (!sessionToken) await initSession();
    return await requestFunction(sessionToken);
  } catch (error) {
    const isInvalidToken = error.response?.data?.includes('ERROR_SESSION_TOKEN_INVALID');
    if (isInvalidToken) {
      console.warn("Token de sesión inválido. Refrescando y reintentando...");
      await initSession();
      return await requestFunction(sessionToken);
    }
    throw error;
  }
}

async function findUserByEmail(email) {
  return glpiRequest(async (token) => {
    const searchUrl = `${GLPI_API_URL}/search/User`;
    const response = await axios.get(searchUrl, {
      headers: { 'App-Token': GLPI_APP_TOKEN },
      params: {
        'session_token': token,
        'criteria[0][field]': '5', 'criteria[0][searchtype]': 'contains', 'criteria[0][value]': email,
        'forcedisplay[0]': '2'
      }
    });
    const data = response.data?.data || [];
    if (data.length > 0) {
      const userId = data[0]["2"];
      console.log(`Usuario encontrado para el email ${email}: ID ${userId}`);
      return userId;
    }
    console.log(`No se encontró usuario para el email ${email}.`);
    return null;
  });
}

// --- LÓGICA DE BÚSQUEDA DE TU BOT ANTIGUO ---

async function getAllOpenTickets(token) {
  const searchUrl = `${GLPI_API_URL}/search/Ticket`;
  const response = await axios.get(searchUrl, {
    headers: { 'App-Token': GLPI_APP_TOKEN },
    params: {
      'session_token': token,
      'range': '0-200',
      'criteria[0][field]': '12',
      'criteria[0][searchtype]': 'equals',
      'criteria[0][value]': 'notold'
    }
  });
  return response.data?.data || [];
}

async function getTicketUsers(ticketId, token) {
  const url = `${GLPI_API_URL}/Ticket/${ticketId}/Ticket_User`;
  const response = await axios.get(url, {
    headers: { 'App-Token': GLPI_APP_TOKEN },
    params: { 'session_token': token }
  });
  return response.data || [];
}

async function getOpenTicketsByEmail(email) {
  const userId = await findUserByEmail(email);

  return glpiRequest(async (token) => {
    const allOpenTickets = await getAllOpenTickets(token);
    const matchedTickets = [];
    for (const ticket of allOpenTickets) {
      const ticketId = ticket["2"];
      const ticketUsers = await getTicketUsers(ticketId, token);
      for (const user of ticketUsers) {
        if (user.type === 1) {
          if (userId && user.users_id === parseInt(userId, 10)) {
            matchedTickets.push(ticket);
            break;
          }
          if (!userId && user.alternative_email && user.alternative_email.toLowerCase() === email.toLowerCase()) {
            matchedTickets.push(ticket);
            break;
          }
        }
      }
    }
    console.log(`Encontrados ${matchedTickets.length} tickets abiertos para ${email}.`);
    return matchedTickets;
  });
}

// --- FUNCIONES PARA NOTIFICACIONES (RESTAURADAS Y CORREGIDAS) ---

async function getRecentlySolvedTickets() {
  return glpiRequest(async (token) => {
    const searchUrl = `${GLPI_API_URL}/search/Ticket`;
    
    // CORRECCIÓN: Usamos el valor de tiempo relativo '-15MINUTE' que GLPI entiende.
    const params = {
      'session_token': token,
      'is_deleted': '0',
      'criteria[0][field]': '12', // Status
      'criteria[0][searchtype]': 'equals',
      'criteria[0][value]': '5', // 5 = Resuelto
      'criteria[1][link]': 'AND',
      'criteria[1][field]': '17', // Fecha de resolución
      'criteria[1][searchtype]': 'morethan',
      'criteria[1][value]': '-15MINUTE' // La clave está aquí
    };

    const response = await axios.get(searchUrl, { headers: { 'App-Token': GLPI_APP_TOKEN }, params: params });
    const solvedTicketsRaw = response.data?.data || [];
    const solvedTicketsInfo = [];

    // Para cada ticket resuelto, necesitamos encontrar el email del solicitante.
    for (const ticket of solvedTicketsRaw) {
        const ticketId = ticket["2"];
        const ticketUsers = await getTicketUsers(ticketId, token);
        let requesterEmail = null;

        for (const user of ticketUsers) {
            if (user.type === 1) { // Si es el solicitante
                if (user.users_id > 0) {
                    requesterEmail = await getUserEmailById(user.users_id, token);
                } else if (user.alternative_email) {
                    requesterEmail = user.alternative_email;
                }
                break;
            }
        }
        
        if (requesterEmail) {
            solvedTicketsInfo.push({
                id: ticketId,
                title: ticket["1"],
                email: requesterEmail
            });
        }
    }
    return solvedTicketsInfo;
  });
}

async function getUserEmailById(userId, token) {
    const url = `${GLPI_API_URL}/User/${userId}/UserEmail`;
    const response = await axios.get(url, {
        headers: { 'App-Token': GLPI_APP_TOKEN, 'Session-Token': token }
    });
    // Devuelve el primer email que encuentre.
    if (response.data && response.data.length > 0) {
        return response.data[0].email;
    }
    return null;
}

async function getTicketSolution(ticketId) {
  return glpiRequest(async (token) => {
    const url = `${GLPI_API_URL}/Ticket/${ticketId}/ITILSolution`;
    const response = await axios.get(url, { headers: { 'App-Token': GLPI_APP_TOKEN, 'Session-Token': token } });
    if (response.data && response.data.length > 0) {
      return response.data[0].content;
    }
    return null;
  });
}

// --- FUNCIONES DE CREACIÓN Y ACTUALIZACIÓN ---

async function createTicket(ticketData) {
  const userId = await findUserByEmail(ticketData.email);
  return glpiRequest(async (token) => {
    const url = `${GLPI_API_URL}/Ticket`;
    const title = `Problema: ${ticketData.problem.substring(0, 40)}`;
    const content = `<p><b>INCIDENCIA REGISTRADA A TRAVÉS DEL ASISTENTE DE WHATSAPP</b></p><hr><p><b>DATOS DEL SOLICITANTE:</b></p><ul><li><b>Nombre:</b> ${ticketData.name}</li><li><b>Email:</b> ${ticketData.email}</li><li><b>Teléfono:</b> ${ticketData.phone}</li><li><b>Centro de Trabajo:</b> ${ticketData.workplace}</li></ul><hr><p><b>DESCRIPCIÓN DE LA INCIDENCIA:</b></p><p>${ticketData.problem.replace(/\n/g, '<br>')}</p>`;
    const ticketInput = { name: title, content: content, "type": 2, "requesttypes_id": 6 };
    if (userId) {
      ticketInput._users_id_requester = userId;
    } else {
      ticketInput._users_id_requester = 0;
      ticketInput._users_id_requester_notif = { use_notification: 1, alternative_email: [ticketData.email] };
    }
    const payload = { input: ticketInput };
    const response = await axios.post(url, payload, { headers: { 'Session-Token': token, 'App-Token': GLPI_APP_TOKEN } });
    return response.data.id;
  });
}

async function addFollowup(ticketId, content) {
  return glpiRequest(async (token) => {
    const url = `${GLPI_API_URL}/TicketFollowup`;
    const followupInput = { tickets_id: ticketId, content: content, is_private: 0 };
    const payload = { input: followupInput };
    const response = await axios.post(url, payload, { headers: { 'Session-Token': token, 'App-Token': GLPI_APP_TOKEN } });
    return response.data;
  });
}

module.exports = {
  createTicket,
  getOpenTicketsByEmail,
  addFollowup,
  getRecentlySolvedTickets,
  getTicketSolution
};