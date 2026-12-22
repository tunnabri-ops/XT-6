'use strict';

const { extract, extractUrl, extractMetadata } = require('./extract');
const { parseHtml, decodeEntities, textContent } = require('./parser');
const { toMarkdown, toPlainText } = require('./markdown');

module.exports = {
  extract,
  extractUrl,
  extractMetadata,
  parseHtml,
  decodeEntities,
  textContent,
  toMarkdown,
  toPlainText,
};
