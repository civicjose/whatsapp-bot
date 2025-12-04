// src/config.js
require('dotenv').config();

module.exports = {
  // Configuración de GLPI
  GLPI_API_URL: process.env.GLPI_API_URL,
  GLPI_APP_TOKEN: process.env.GLPI_APP_TOKEN,
  GLPI_USER_TOKEN: process.env.GLPI_USER_TOKEN,
};