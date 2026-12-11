'use strict';
// Adapter serverless Vercel: logika sama dengan server.js (lib/handler.js).
// Set COINGECKO_API_KEY di Environment Variables Vercel, bukan di repo.
const { checkInput } = require('../lib/handler');

module.exports = async (req, res) => {
  const { status, body } = await checkInput(req.query.input || req.query.address);
  res.status(status).json(body);
};
