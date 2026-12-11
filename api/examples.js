'use strict';
const { examples, EXAMPLES_CACHE_CONTROL } = require('../lib/handler');
module.exports = (req, res) => {
  res.setHeader('cache-control', EXAMPLES_CACHE_CONTROL);
  res.status(200).json(examples());
};
