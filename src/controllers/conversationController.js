// src/controllers/conversationController.js
const { getSession, resetSession } = require('../session/sessionStore');
const glpiService = require('../services/glpiService');

const showConfirmation = (session) => {
  session.state = 'awaiting_confirmation';
  const summary = `
Por favor, confirma que toda la información es correcta:

- *1. Nombre Completo:* ${session.ticketData.name}
- *2. Email:* ${session.ticketData.email}
- *3. Teléfono:* ${session.ticketData.phone}
- *4. Lugar de Trabajo:* ${session.ticketData.workplace}
- *5. Problema:* ${session.ticketData.problem}

Escribe *si* para crear el ticket.
Si algo es incorrecto, escribe el *número* del dato que quieres corregir (ej: "2" para cambiar el email).
O escribe *cancelar* para empezar de nuevo.
  `;
  return summary;
};

const handleIncomingMessage = async (msg) => {
  const session = getSession(msg.from);
  const userText = msg.body.trim();
  const lowerUserText = userText.toLowerCase();

  if (lowerUserText === 'cancelar') {
    resetSession(msg.from);
    return msg.reply("Operación cancelada. Escribe 'ticket' cuando quieras empezar de nuevo.");
  }

  // Flujo de Corrección de Datos
  if (session.state === 'awaiting_confirmation') {
    const choice = parseInt(userText, 10);
    if (!isNaN(choice) && choice >= 1 && choice <= 5) {
      session.isCorrecting = true;
      switch (choice) {
        case 1: session.state = 'awaiting_name'; return msg.reply("De acuerdo, dime de nuevo tu nombre completo.");
        case 2: session.state = 'awaiting_email'; return msg.reply("Entendido, introduce el correo electrónico correcto.");
        case 3: session.state = 'awaiting_phone'; return msg.reply("Vale, dime de nuevo tu número de teléfono.");
        case 4: session.state = 'awaiting_workplace'; return msg.reply("De acuerdo, ¿cuál es el centro o lugar de trabajo correcto?");
        case 5: session.state = 'awaiting_problem'; return msg.reply("Entendido, describe nuevamente el problema o la incidencia.");
      }
    }
  }

  // Máquina de Estados Principal
  switch (session.state) {
    case 'awaiting_start':
      if (lowerUserText === 'ticket') {
        session.state = 'awaiting_email_for_check';
        return msg.reply("¡Hola! Para ayudarte mejor, primero dime tu correo electrónico. Así podré ver si ya tienes alguna incidencia abierta.");
      }
      return msg.reply("Bienvenido al asistente de soporte de Macrosad. Escribe *ticket* para crear una nueva incidencia.");

    case 'awaiting_email_for_check':
      if (!userText.includes('@') || !userText.includes('.')) {
        return msg.reply("El correo electrónico no parece válido. Por favor, inténtalo de nuevo.");
      }
      session.ticketData.email = userText;
      session.userEmail = userText; // Guardamos el email principal en la sesión
      await msg.reply(`Gracias. Déjame comprobar si tienes tickets abiertos para *${userText}*...`);
      
      try {
        const openTickets = await glpiService.getOpenTicketsByEmail(userText);
        if (openTickets.length > 0) {
          session.foundOpenTickets = openTickets;
          session.state = 'handling_open_tickets';
          let reply = "He encontrado estas incidencias abiertas a tu nombre:\n\n";
          openTickets.forEach(ticket => {
            reply += `*Ticket #${ticket["2"]}:* ${ticket["1"]}\n`;
          });
          reply += "\nEscribe el *número* del ticket al que quieres añadir información, o escribe *nueva* para crear una incidencia desde cero.";
          return msg.reply(reply);
        } else {
          await msg.reply("No he encontrado ninguna incidencia abierta a tu nombre. ¡Vamos a crear una nueva!");
          session.state = 'awaiting_name';
          return msg.reply("Para empezar, por favor, indícame tu *nombre completo*. Es importante para poder buscarte en nuestra base de datos.");
        }
      } catch (error) {
        console.error("Error buscando tickets abiertos:", error.message);
        await msg.reply("Lo siento, tuve un problema al buscar tus tickets. Vamos a continuar creando uno nuevo.");
        session.state = 'awaiting_name';
        return msg.reply("Para empezar, por favor, indícame tu *nombre completo*.");
      }

    case 'handling_open_tickets':
      if (lowerUserText.includes('nueva')) {
        await msg.reply("Entendido, creemos una nueva incidencia.");
        session.state = 'awaiting_name';
        return msg.reply("Por favor, indícame tu *nombre completo* (ya tengo tu email guardado).");
      }
      
      const ticketNumberMatch = userText.match(/\d+/);
      if (ticketNumberMatch) {
          const ticketId = parseInt(ticketNumberMatch[0], 10);
          const isValidTicket = session.foundOpenTickets.some(t => t["2"] == ticketId);

          if (isValidTicket) {
              session.ticketIdToUpdate = ticketId;
              session.state = 'awaiting_followup_message';
              return msg.reply(`Perfecto. ¿Qué información o comentario quieres añadir al ticket *#${ticketId}*?`);
          }
      }
      return msg.reply("Por favor, escribe el número de uno de los tickets que te mostré, o escribe 'nueva' para crear una incidencia desde cero.");

    case 'awaiting_followup_message':
      try {
        await msg.reply("Añadiendo tu comentario al ticket, un momento...");
        await glpiService.addFollowup(session.ticketIdToUpdate, userText);
        
        const successMessage = `✅ ¡Hecho! He añadido tu comentario al ticket *#${session.ticketIdToUpdate}*.`;
        resetSession(msg.from);
        return msg.reply(successMessage);
      } catch (error) {
        console.error("❌ Error al añadir el seguimiento:", error.message);
        resetSession(msg.from);
        return msg.reply("Lo siento, ha ocurrido un error y no he podido añadir tu comentario. Por favor, envía tu incidencia directamente al correo: *cau@macrosad.com*");
      }

    case 'awaiting_name':
      session.ticketData.name = userText;
      if (session.isCorrecting) { session.isCorrecting = false; return msg.reply(showConfirmation(session)); }
      session.state = 'awaiting_phone';
      return msg.reply("Gracias. Ahora, introduce tu *número de teléfono*. Si la incidencia persiste es posible que necesitemos llamarte.");

    case 'awaiting_phone':
      session.ticketData.phone = userText;
      if (session.isCorrecting) { session.isCorrecting = false; return msg.reply(showConfirmation(session)); }
      session.state = 'awaiting_workplace';
      return msg.reply("Perfecto. ¿Cuál es tu centro o lugar de trabajo?");

    case 'awaiting_workplace':
      session.ticketData.workplace = userText;
      if (session.isCorrecting) { session.isCorrecting = false; return msg.reply(showConfirmation(session)); }
      session.state = 'awaiting_problem';
      return msg.reply("Gracias. Por último, describe el problema o la incidencia que estás teniendo.");

    case 'awaiting_problem':
      session.ticketData.problem = userText;
      return msg.reply(showConfirmation(session));

    case 'awaiting_confirmation':
      if (lowerUserText === 'si') {
        try {
          await msg.reply("Confirmado. Un momento mientras genero tu ticket en el sistema...");
          const ticketId = await glpiService.createTicket(session.ticketData);
          const successMessage = `✅ ¡Ticket creado con éxito! Tu número de incidencia es el *${ticketId}*. El equipo de soporte técnico lo revisará lo antes posible.`;
          resetSession(msg.from);
          return msg.reply(successMessage);
        } catch (error) {
          console.error("❌ Error al intentar crear el ticket en GLPI:", error.message);
          resetSession(msg.from);
          return msg.reply("Lo siento, ha ocurrido un error y no se ha podido generar tu ticket. Por favor, envía tu incidencia directamente al correo: *cau@macrosad.com*");
        }
      } else {
        return msg.reply(showConfirmation(session));
      }
      
    default:
        resetSession(msg.from);
        return msg.reply("Ha ocurrido un error inesperado en la conversación. Empecemos de nuevo. Escribe 'ticket' para iniciar.");
  }
};

module.exports = { handleIncomingMessage };