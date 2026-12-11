'use strict';
const { examples } = require('../lib/handler');
module.exports = (req, res) => res.status(200).json(examples());
