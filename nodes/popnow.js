'use strict';

const { PopNowClient } = require('../lib/client');

module.exports = function registerPopNowNode(RED) {
  function PopNowNode(config) {
    RED.nodes.createNode(this, config);
    const node = this;

    node.server = RED.nodes.getNode(config.server);
    node.operation = config.operation || 'generate';
    node.model = config.model || 'alibaba/z-image-turbo/text-to-image';
    node.pollIntervalMs = Number(config.pollIntervalMs) || 2000;
    node.timeoutMs = Number(config.timeoutMs) || 600000;

    node.on('input', async (msg, send, done) => {
      const sendFn = send || ((m) => node.send(m));
      const doneFn = done || ((err) => {
        if (err) node.error(err, msg);
      });

      try {
        const apiKey = node.server ? node.server.getApiKey() : (process.env.POPNOW_API_KEY || '').trim();
        const baseUrl = node.server ? node.server.baseUrl : undefined;
        const client = new PopNowClient({
          apiKey,
          baseUrl,
          fetchImpl: node._fetchImpl || globalThis.fetch,
        });

        const operation = msg.operation || node.operation;
        const model = msg.model || node.model;

        let inputObj = msg.input;
        if (!inputObj && msg.payload && typeof msg.payload === 'object' && !Array.isArray(msg.payload)) {
          inputObj = msg.payload;
        } else if (!inputObj && typeof msg.payload === 'string') {
          inputObj = { prompt: msg.payload };
        }

        node.status({ fill: 'blue', shape: 'ring', text: `${operation}...` });

        let result;
        switch (operation) {
          case 'generate': {
            const created = await client.createTask({
              model,
              input: inputObj || {},
              quoteId: msg.quoteId,
              expectedCostUsd: msg.expectedCostUsd,
              callbackUrl: msg.callbackUrl,
              idempotencyKey: msg.idempotencyKey,
            });
            result = await client.waitForTask(created.taskId, {
              pollIntervalMs: msg.pollIntervalMs || node.pollIntervalMs,
              timeoutMs: msg.timeoutMs || node.timeoutMs,
            });
            break;
          }
          case 'quote': {
            result = await client.quoteJob({
              model,
              input: inputObj || {},
              maxChargeUsd: msg.maxChargeUsd,
            });
            break;
          }
          case 'createTask': {
            result = await client.createTask({
              model,
              input: inputObj || {},
              quoteId: msg.quoteId,
              expectedCostUsd: msg.expectedCostUsd,
              callbackUrl: msg.callbackUrl,
              idempotencyKey: msg.idempotencyKey,
            });
            break;
          }
          case 'getTask': {
            const taskId = msg.taskId || (typeof msg.payload === 'string' ? msg.payload : '');
            if (!taskId) {
              throw new Error('msg.taskId is required for getTask operation');
            }
            result = await client.getTask(taskId);
            break;
          }
          case 'listModels': {
            result = await client.listModels({
              modality: msg.modality,
              provider: msg.provider,
            });
            break;
          }
          case 'getUsage': {
            result = await client.getUsage({ from: msg.from, to: msg.to });
            break;
          }
          case 'chat': {
            const messages = Array.isArray(msg.messages)
              ? msg.messages
              : [{ role: 'user', content: String(msg.payload || '') }];
            result = await client.chatCompletions({
              model,
              messages,
              temperature: msg.temperature,
              maxTokens: msg.maxTokens,
            });
            break;
          }
          default:
            throw new Error(`Unsupported PopNow operation: ${operation}`);
        }

        msg.payload = result;
        node.status({ fill: 'green', shape: 'dot', text: 'done' });
        sendFn(msg);
        doneFn();
      } catch (err) {
        node.status({ fill: 'red', shape: 'ring', text: 'error' });
        doneFn(err);
      }
    });
  }

  RED.nodes.registerType('popnow', PopNowNode);
};
