'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { inspect } = require('node:util');

const { PopNowClient, PopNowError } = require('../lib/client');
const registerConfig = require('../nodes/popnow-config');
const registerPopNow = require('../nodes/popnow');

function makeJsonResponse(body, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    async text() {
      return JSON.stringify(body);
    },
  };
}

function createMockRed() {
  const types = new Map();
  const nodes = new Map();
  return {
    types,
    nodes: {
      createNode(instance, config) {
        instance.id = config.id || 'n1';
        instance._handlers = {};
        instance.statuses = [];
        instance.on = (evt, fn) => {
          instance._handlers[evt] = fn;
        };
        instance.status = (s) => {
          instance.statuses.push(s);
        };
      },
      registerType(name, ctor, opts) {
        types.set(name, { ctor, opts });
      },
      getNode(id) {
        return nodes.get(id);
      },
      _addNode(id, node) {
        nodes.set(id, node);
      },
    },
  };
}

test('PopNowClient quote, createTask with Idempotency-Key, and waitForTask', async () => {
  let polls = 0;
  const fetchMock = async (url, init) => {
    assert.equal(init.headers.Authorization, 'Bearer sk-popnow-test');
    if (url.endsWith('/api/v1/jobs/quote')) {
      const body = JSON.parse(init.body);
      assert.equal(body.model, 'kling/3.0/text-to-video');
      assert.equal(body.maxChargeUsd, '1.00');
      return makeJsonResponse({
        code: 200,
        msg: 'ok',
        data: { quoteId: 'q-1', estimatedCostUsd: '0.4200' },
      });
    }
    if (url.endsWith('/api/v1/jobs/createTask')) {
      assert.equal(init.headers['Idempotency-Key'], 'idem-nr-1');
      return makeJsonResponse({
        code: 200,
        msg: 'ok',
        data: { taskId: 'task-55', state: 'pending' },
      });
    }
    if (url.includes('/api/v1/jobs/recordInfo?taskId=task-55')) {
      polls += 1;
      const state = polls < 2 ? 'running' : 'succeeded';
      return makeJsonResponse({
        code: 200,
        msg: 'ok',
        data: {
          taskId: 'task-55',
          state,
          costUsd: state === 'succeeded' ? '0.4200' : null,
          output: { url: 'https://cdn.popnow.ai/out.mp4' },
        },
      });
    }
    return makeJsonResponse({ code: 404, msg: 'not found' }, 404);
  };

  const client = new PopNowClient({ apiKey: 'sk-popnow-test', fetchImpl: fetchMock });
  const quote = await client.quoteJob({
    model: 'kling/3.0/text-to-video',
    input: { prompt: 'Ocean waves' },
    maxChargeUsd: '1.00',
  });
  assert.equal(quote.estimatedCostUsd, '0.4200');

  const created = await client.createTask({
    model: 'kling/3.0/text-to-video',
    input: { prompt: 'Ocean waves' },
    quoteId: quote.quoteId,
    expectedCostUsd: quote.estimatedCostUsd,
    idempotencyKey: 'idem-nr-1',
  });
  assert.equal(created.taskId, 'task-55');

  const record = await client.waitForTask('task-55', { pollIntervalMs: 5, timeoutMs: 2000 });
  assert.equal(polls, 2);
  assert.equal(record.state, 'succeeded');
  assert.equal(record.output.url, 'https://cdn.popnow.ai/out.mp4');
});

test('PopNowClient throws PopNowError on non-200 envelope code', async () => {
  const client = new PopNowClient({
    apiKey: 'sk-popnow-test',
    fetchImpl: async () =>
      makeJsonResponse({
        code: 402,
        msg: 'Insufficient USD API balance',
        request_id: 'req-402',
      }),
  });

  await assert.rejects(
    () => client.getUsage(),
    (err) => err instanceof PopNowError && err.code === 402 && err.requestId === 'req-402',
  );
});

test('Node-RED nodes register and execute generate and chat operations', async () => {
  const RED = createMockRed();
  registerConfig(RED);
  registerPopNow(RED);

  assert.ok(RED.types.has('popnow-config'));
  assert.ok(RED.types.has('popnow'));

  const ConfigCtor = RED.types.get('popnow-config').ctor;
  const serverNode = new ConfigCtor({ id: 'cfg1', name: 'Prod', baseUrl: 'https://api.popnow.ai' });
  serverNode.credentials = { apiKey: 'sk-popnow-nr' };
  RED.nodes._addNode('cfg1', serverNode);

  const NodeCtor = RED.types.get('popnow').ctor;
  const popNode = new NodeCtor({
    id: 'n1',
    server: 'cfg1',
    operation: 'generate',
    model: 'alibaba/z-image-turbo/text-to-image',
    pollIntervalMs: 5,
    timeoutMs: 2000,
  });

  popNode._fetchImpl = async (url) => {
    if (url.endsWith('/api/v1/jobs/createTask')) {
      return makeJsonResponse({ code: 200, msg: 'ok', data: { taskId: 't-nr', state: 'pending' } });
    }
    if (url.includes('/api/v1/jobs/recordInfo?taskId=t-nr')) {
      return makeJsonResponse({
        code: 200,
        msg: 'ok',
        data: { taskId: 't-nr', state: 'succeeded', costUsd: '0.0200' },
      });
    }
    if (url.endsWith('/v1/chat/completions')) {
      return makeJsonResponse({
        id: 'chatcmpl-nr',
        model: 'anthropic/claude-haiku-5.5/chat',
        choices: [{ index: 0, message: { role: 'assistant', content: 'Hello Node-RED' } }],
      });
    }
    return makeJsonResponse({ msg: 'unexpected' }, 404);
  };

  let sentMsg = null;
  let doneErr = null;
  await popNode._handlers.input(
    { payload: 'A sunlit greenhouse' },
    (m) => {
      sentMsg = m;
    },
    (err) => {
      doneErr = err;
    },
  );
  assert.equal(doneErr, undefined);
  assert.equal(sentMsg.payload.state, 'succeeded');
  assert.equal(sentMsg.payload.costUsd, '0.0200');

  let chatMsg = null;
  await popNode._handlers.input(
    { operation: 'chat', model: 'anthropic/claude-haiku-5.5/chat', payload: 'Hi' },
    (m) => {
      chatMsg = m;
    },
    (err) => {
      doneErr = err;
    },
  );
  assert.equal(doneErr, undefined);
  assert.equal(chatMsg.payload.choices[0].message.content, 'Hello Node-RED');
});

test('normalizes a proxy prefix and sends one bearer header without putting the key in the URL', async () => {
  const apiKey = 'fixture-key';
  let sent;
  const client = new PopNowClient({
    apiKey: `  ${apiKey}  `,
    baseUrl: ' https://example.test/proxy/// ',
    fetchImpl: async (url, init) => {
      sent = { url, init };
      return makeJsonResponse({ code: 200, data: [] });
    },
  });
  await client.listModels({ provider: 'A+B & C', modality: '' });
  assert.equal(sent.url, 'https://example.test/proxy/api/v1/models?provider=A%2BB+%26+C');
  assert.equal(sent.init.headers.Authorization, `Bearer ${apiKey}`);
  assert.equal(sent.init.redirect, 'manual');
  assert.ok(!inspect(client).includes(apiKey) && !JSON.stringify(client).includes(apiKey));
});

test('rejects ambiguous base URLs and invalid keys without echoing them', () => {
  const apiKey = 'fixture-invalid';
  for (const baseUrl of ['relative', 'http://example.test', 'http://127.example.test',
    `https://user:${apiKey}@example.test`, 'https://example.test?q=1', 'https://example.test#fragment']) {
    assert.throws(() => new PopNowClient({ apiKey, baseUrl }), (err) => !inspect(err).includes(apiKey));
  }
  assert.throws(() => new PopNowClient({ apiKey: `${apiKey}\r\nx` }), /Invalid characters/);
  assert.throws(() => new PopNowClient({ apiKey, timeoutMs: Infinity }), /timeout/);
  assert.equal(new PopNowClient({ apiKey, baseUrl: 'http://[::1]:9000/' }).baseUrl, 'http://[::1]:9000');
});

test('HTTP and envelope errors redact echoed keys while keeping safe diagnostics', async () => {
  const apiKey = 'fixture-echo';
  for (const [status, body] of [
    [401, { error: { message: `Bearer ${apiKey} rejected ${apiKey}` } }],
    [200, { msg: `Bearer ${apiKey} rejected` }],
  ]) {
    const client = new PopNowClient({
      apiKey,
      fetchImpl: async () => makeJsonResponse({ ...body, code: 401, request_id: `req-${apiKey}` }, status),
    });
    await assert.rejects(client.getUsage(), (err) => {
      assert.ok(err instanceof PopNowError);
      assert.equal(err.statusCode, status === 200 ? null : status);
      assert.equal(err.code, 401);
      assert.match(err.message, /rejected/);
      assert.ok(!inspect(err).includes(apiKey) && !JSON.stringify(err).includes(apiKey));
      return true;
    });
  }
});

test('a non-JSON 503 does not replay a task creation or expose the raw key', async () => {
  let calls = 0;
  const client = new PopNowClient({
    apiKey: 'fixture-gateway',
    fetchImpl: async (_, { headers }) => {
      calls++;
      return new Response(`unavailable ${headers.Authorization}`, { status: 503 });
    },
  });
  await assert.rejects(client.createTask({ model: 'test', input: {} }),
    (err) => err.statusCode === 503 && !inspect(err).includes('fixture-gateway'));
  assert.equal(calls, 1);
});

test('request timeout aborts a stalled response body and does not retry', async () => {
  let attempts = 0;
  const client = new PopNowClient({
    apiKey: 'fixture-timeout',
    timeoutMs: 10,
    fetchImpl: async (_, { signal, headers }) => {
      attempts++;
      return {
        text: () => new Promise((_, reject) => {
          signal.addEventListener('abort', () => reject(new Error(headers.Authorization)), { once: true });
        }),
      };
    },
  });
  await assert.rejects(client.getTask('t'), (err) =>
    err instanceof PopNowError && /timed out/.test(err.message) && !inspect(err).includes('fixture-timeout'));
  assert.equal(attempts, 1);
});

test('an expired poll budget never starts another request', async () => {
  let calls = 0;
  const client = new PopNowClient({
    apiKey: 'fixture-deadline',
    fetchImpl: async () => {
      calls++;
      return makeJsonResponse({ code: 200, data: { state: 'running' } });
    },
  });
  await assert.rejects(client.waitForTask('t', { timeoutMs: 0 }), /Timed out/);
  assert.equal(calls, 0);
});

test('the Node-RED error callback never receives a transport error containing credentials', async () => {
  const RED = createMockRed();
  registerPopNow(RED);
  RED.nodes._addNode('cfg', { getApiKey: () => 'fixture-transport' });
  const Node = RED.types.get('popnow').ctor;
  const node = new Node({ server: 'cfg', operation: 'getUsage' });
  node._fetchImpl = async (_, { headers }) => {
    throw new Error('network failure', { cause: new Error(headers.Authorization) });
  };
  let failure;
  await node._handlers.input({}, () => assert.fail('no output expected'), (err) => { failure = err; });
  assert.ok(failure instanceof PopNowError);
  assert.equal(node.statuses.at(-1).text, 'error');
  assert.ok(!inspect([failure, node.statuses], { depth: null }).includes('fixture-transport'));
});
