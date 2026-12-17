'use strict';

module.exports = {
  ...require('./graphql-client'),
  ...require('./catalog'),
  ...require('./audit'),
  ...require('./ai'),
  ...require('./checks'),
  ...require('./faq'),
  ...require('./text'),
  ...require('./drafts'),
};
