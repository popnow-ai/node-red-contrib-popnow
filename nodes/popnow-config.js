'use strict';

const { DEFAULT_BASE_URL } = require('../lib/client');

module.exports = function registerPopNowConfig(RED) {
  function PopNowConfigNode(config) {
    RED.nodes.createNode(this, config);
    this.name = config.name || 'PopNow API';
    this.baseUrl = (config.baseUrl || DEFAULT_BASE_URL).trim();

    this.getApiKey = () => {
      const credKey = this.credentials && this.credentials.apiKey ? String(this.credentials.apiKey).trim() : '';
      if (credKey) return credKey;
      return (process.env.POPNOW_API_KEY || '').trim();
    };
  }

  RED.nodes.registerType('popnow-config', PopNowConfigNode, {
    credentials: {
      apiKey: { type: 'password' },
    },
  });
};
