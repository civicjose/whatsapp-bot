// src/services/notificationService.js
const fs = require('fs');
const path = require('path');
const glpiService = require('./glpiService');
const { findUserNumberByEmail } = require('../session/sessionStore');

const NOTIFIED_FILE = path.join(__dirname, '../../notified_tickets.json');
let notifiedIds = [];

function loadNotifiedIds() {
    try {
        if (fs.existsSync(NOTIFIED_FILE)) {
            const rawData = fs.readFileSync(NOTIFIED_FILE, 'utf8');
            notifiedIds = JSON.parse(rawData);
        }
    } catch (err) {
        console.error("Error cargando notified_tickets.json", err);
        notifiedIds = [];
    }
}

function saveNotifiedIds() {
    try {
        fs.writeFileSync(NOTIFIED_FILE, JSON.stringify(notifiedIds, null, 2), 'utf8');
    } catch (err) {
        console.error("Error guardando notified_tickets.json", err);
    }
}

async function checkAndSendNotifications(client) {
    console.log("📢 Buscando tickets resueltos para notificar...");
    
    try {
        const solvedTickets = await glpiService.getRecentlySolvedTickets();
        
        if (solvedTickets.length === 0) {
            console.log("📢 No hay nuevos tickets resueltos.");
            return;
        }

        for (const ticket of solvedTickets) {
            const ticketId = ticket.id;
            const userEmail = ticket.email;
            const ticketTitle = ticket.title;
            const ticketIdStr = String(ticketId);

            if (notifiedIds.includes(ticketIdStr)) {
                continue;
            }

            const userNumber = findUserNumberByEmail(userEmail);
            if (!userNumber) {
                console.warn(`No se encontró número de WhatsApp para el email ${userEmail} del ticket #${ticketId}`);
                continue;
            }

            const solution = await glpiService.getTicketSolution(ticketId);
            if (!solution) {
                console.warn(`No se encontró texto de solución para el ticket #${ticketId}.`);
                continue;
            }
            
            // --- CORRECCIÓN AQUÍ ---
            // 1. Decodificamos las entidades HTML a caracteres normales (ej: &#60; -> <)
            const decodedSolution = solution
                .replace(/&#60;/g, '<')
                .replace(/&#62;/g, '>')
                .replace(/&lt;/g, '<')
                .replace(/&gt;/g, '>')
                .replace(/&amp;/g, '&')
                .replace(/&quot;/g, '"')
                .replace(/&#39;/g, "'");

            // 2. Ahora que es HTML válido, eliminamos todas las etiquetas.
            const cleanSolution = decodedSolution.replace(/<[^>]*>/g, '').trim();
            // --- FIN DE LA CORRECCIÓN ---

            const message = `
*¡Buenas noticias!* 😊

Tu ticket *#${ticketId}* (${ticketTitle}) ha sido marcado como *RESUELTO*.

*Solución aplicada por el técnico:*
-----------------------------------
${cleanSolution}
-----------------------------------

Si el problema persiste, por favor, contacta de nuevo con nosotros.
            `;
            
            await client.sendMessage(userNumber, message.trim());
            console.log(`✅ Notificación de solución enviada a ${userNumber} para el ticket #${ticketId}.`);
            
            notifiedIds.push(ticketIdStr);
        }

    } catch (error) {
        console.error("❌ Error en el servicio de notificaciones:", error.message);
    } finally {
        saveNotifiedIds();
    }
}

module.exports = { checkAndSendNotifications, loadNotifiedIds };