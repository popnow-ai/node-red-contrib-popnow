'use strict';

const DEFAULT_BASE_URL = 'https://api.popnow.ai';
const TERMINAL_STATES = new Set(['succeeded', 'failed', 'expired']);

class PopNowError extends Error {
  constructor(message, { statusCode = null, code = null, requestId = null } = {}) {
    super(message);
    this.name = 'PopNowError';
    this.statusCode = statusCode;
    this.code = code;
    this.requestId = requestId;
  }
}

class PopNowClient {
  constructor({ apiKey, baseUrl = DEFAULT_BASE_URL, fetchImpl = globalThis.fetch, timeoutMs = 60000 } = {}) {
    const cleanKey = typeof apiKey === 'string' ? apiKey.trim() : '';
    if (!cleanKey) {
      throw new Error('PopNow API key is required (set in popnow-config or POPNOW_API_KEY)');
    }
    if (typeof fetchImpl !== 'function') {
      throw new Error('A Fetch API implementation is required (Node.js >= 20)');
    }
    this.apiKey = cleanKey;
    this.baseUrl = String(baseUrl || DEFAULT_BASE_URL).trim().replace(/\/+$/, '');
    this.fetchImpl = fetchImpl;
    this.timeoutMs = timeoutMs;
  }

  async _sendJson(method, path, { query = null, body = null, extraHeaders = null } = {}) {
    const url = new URL(this.baseUrl + path);
    if (query) {
      for (const [k, v] of Object.entries(query)) {
        if (v !== undefined && v !== null && String(v) !== '') {
          url.searchParams.set(k, String(v));
        }
      }
    }

    const headers = {
      Authorization: `Bearer ${this.apiKey}`,
      Accept: 'application/json',
      'User-Agent': 'node-red-contrib-popnow/0.1.0',
      ...(extraHeaders || {}),
    };

    const init = { method, headers };
    if (body !== undefined && body !== null) {
      headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(body);
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    init.signal = controller.signal;

    let response;
    let rawText;
    try {
      response = await this.fetchImpl(url.toString(), init);
      rawText = await response.text();
    } finally {
      clearTimeout(timer);
    }

    let parsed = null;
    if (rawText && rawText.trim().length > 0) {
      try {
        parsed = JSON.parse(rawText);
      } catch {
        parsed = null;
      }
    }

    if (!response.ok) {
      let msg = `HTTP ${response.status}`;
      let code = null;
      let requestId = null;
      if (parsed && typeof parsed === 'object') {
        requestId = parsed.request_id || null;
        if (typeof parsed.code === 'number') code = parsed.code;
        if (parsed.error && typeof parsed.error === 'object' && parsed.error.message) {
          msg = String(parsed.error.message);
        } else if (parsed.msg) {
          msg = String(parsed.msg);
        } else if (parsed.message) {
          msg = String(parsed.message);
        }
      } else if (rawText) {
        msg = rawText;
      }
      throw new PopNowError(msg, { statusCode: response.status, code, requestId });
    }

    if (parsed === null && rawText && rawText.trim().length > 0) {
      throw new PopNowError('Invalid JSON response from PopNow API', { statusCode: response.status });
    }
    return parsed;
  }

  async _requestNative(method, path, options = {}) {
    const envelope = await this._sendJson(method, path, options);
    if (!envelope || typeof envelope !== 'object') {
      throw new PopNowError('Expected JSON object envelope from PopNow API');
    }
    if (typeof envelope.code === 'number' && envelope.code !== 200) {
      throw new PopNowError(String(envelope.msg || 'PopNow API error'), {
        code: envelope.code,
        requestId: envelope.request_id || null,
      });
    }
    return envelope.data;
  }

  async listModels({ modality, provider } = {}) {
    return this._requestNative('GET', '/api/v1/models', { query: { modality, provider } });
  }

  async quoteJob({ model, input, maxChargeUsd } = {}) {
    const body = { model, input };
    if (maxChargeUsd !== undefined && maxChargeUsd !== null && String(maxChargeUsd) !== '') {
      body.maxChargeUsd = String(maxChargeUsd);
    }
    return this._requestNative('POST', '/api/v1/jobs/quote', { body });
  }

  async createTask({ model, input, quoteId, expectedCostUsd, callbackUrl, idempotencyKey } = {}) {
    const body = { model, input };
    if (quoteId) body.quoteId = quoteId;
    if (expectedCostUsd) body.expectedCostUsd = String(expectedCostUsd);
    if (callbackUrl) body.callBackUrl = callbackUrl;
    const extraHeaders = idempotencyKey ? { 'Idempotency-Key': String(idempotencyKey) } : null;
    return this._requestNative('POST', '/api/v1/jobs/createTask', { body, extraHeaders });
  }

  async getTask(taskId) {
    return this._requestNative('GET', '/api/v1/jobs/recordInfo', { query: { taskId } });
  }

  async waitForTask(taskId, { pollIntervalMs = 2000, timeoutMs = 600000 } = {}) {
    const deadline = Date.now() + timeoutMs;
    while (true) {
      const record = await this.getTask(taskId);
      const state = record && record.state ? String(record.state) : 'unknown';
      if (TERMINAL_STATES.has(state)) {
        return record;
      }
      const remaining = deadline - Date.now();
      if (remaining <= 0) {
        throw new PopNowError(`Timed out waiting for task ${taskId} (last state: ${state})`);
      }
      const waitMs = Math.min(Math.max(pollIntervalMs, 1), remaining);
      await new Promise((resolve) => setTimeout(resolve, waitMs));
    }
  }

  async getUsage({ from, to } = {}) {
    return this._requestNative('GET', '/api/v1/usage', { query: { from, to } });
  }

  async chatCompletions({ model, messages, temperature, maxTokens } = {}) {
    const body = { model, messages };
    if (temperature !== undefined && temperature !== null) body.temperature = Number(temperature);
    if (maxTokens !== undefined && maxTokens !== null) body.max_tokens = Number(maxTokens);
    return this._sendJson('POST', '/v1/chat/completions', { body });
  }
}

module.exports = {
  DEFAULT_BASE_URL,
  TERMINAL_STATES,
  PopNowClient,
  PopNowError,
};
