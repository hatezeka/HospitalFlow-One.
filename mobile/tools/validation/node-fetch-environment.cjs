const { TestEnvironment } = require('jest-environment-node');

module.exports = class extends TestEnvironment {
  constructor(config, context) {
    super(config, context);
    this.global.integrationFetch = globalThis.fetch.bind(globalThis);
  }
};
