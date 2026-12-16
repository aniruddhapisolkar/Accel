import { AsyncLocalStorage } from 'node:async_hooks';

export const usageScope = new AsyncLocalStorage();
function account(data) {
  const current = usageScope.getStore()?.at(-1);
  const u = data?.usage || data?.usageMetadata || data?.message?.usage;
  if (!current || !u) return;
  const count = n => Number.isSafeInteger(n) && n > 0 ? n : 0;
  current.input = Math.max(current.input, count(u.prompt_tokens ?? u.input_tokens ?? u.promptTokenCount)
    + count(u.cache_read_input_tokens) + count(u.cache_creation_input_tokens));
  current.output = Math.max(current.output, count(u.completion_tokens ?? u.output_tokens ?? u.candidatesTokenCount));
}

import { createHash, randomUUID } from 'node:crypto';
import { AppError, requiredText } from './storage.mjs';

import { localModel } from './cli.mjs';
const localProviders = new Set(['antigravity','claude-code']);
import { accountId, authorize, copilotHeaders, subscriptions } from './subscriptions.mjs';
const PROVIDERS = {
  ...subscriptions,
  'claude-code': {name:'Claude Code (local CLI)',url:''},
  antigravity: {name:'Antigravity (local CLI)',url:''},
  openai: { name: 'OpenAI', url: 'https://api.openai.com/v1' },
  anthropic: { name: 'Anthropic', url: 'https://api.anthropic.com/v1' },
  google: {
    name: 'Google Gemini',
    url: 'https://generativelanguage.googleapis.com/v1beta',
  },
  opencode: {
    name: 'OpenCode (pay-as-you-go)',
    url: 'https://opencode.ai/inference',
  },
  'opencode-go': {
    name: 'OpenCode Go',
    url: 'https://opencode.ai/inference/go',
  },
  custom: { name: 'OpenAI-compatible', url: 'http://localhost:11434/v1' },
};
const providerNames = Object.fromEntries(
  Object.entries(PROVIDERS).map(([key, p]) => [key, p.name]),
);

export function normalizeConnection(input, previous = null, needModel = true) {
  if (!input || !Object.hasOwn(PROVIDERS, input.provider))
    throw new AppError('Choose a supported provider.');
  const provider = input.provider;
  const rawKey = (localProviders.has(provider) || Object.hasOwn(subscriptions,provider)) ? null : input.apiKey === undefined ? previous?.apiKey : input.apiKey;
  const apiKey = typeof rawKey === 'string' ? rawKey.trim() : '';
  if (apiKey.length > 12000 || /[^\x20-\x7e]/.test(apiKey))
    throw new AppError('Invalid API key.');
  if (!Object.hasOwn(subscriptions,provider) && !localProviders.has(provider) && provider !== 'custom' && !apiKey)
    throw new AppError('Enter your API key.');
  let baseUrl = PROVIDERS[provider].url;
  if (provider === 'custom') {
    try {
      const url = new URL(input.baseUrl?.trim() || baseUrl);
      if (
        !['http:', 'https:'].includes(url.protocol) ||
        url.username ||
        url.password ||
        url.search ||
        url.hash
      )
        throw Error();
      if (url.pathname === '/') url.pathname = '/v1';
      baseUrl = url.href.replace(/\/+$/, '');
    } catch {
      throw new AppError(
        'Enter a valid HTTP or HTTPS API base URL, such as http://localhost:11434/v1.',
      );
    }
  }
  const model = needModel ? requiredText(input.model, 'Model', 300) : '';
  return {
    id: previous?.id || randomUUID(),
    provider,
    label:
      typeof input.label === 'string' && input.label.trim()
        ? input.label.trim().slice(0, 100)
        : PROVIDERS[provider].name,
    apiKey,
    baseUrl,
    model,
  };
}
function publicConnection(c) {
  const { apiKey, ...safe } = c;
  return { ...safe, hasKey: Boolean(apiKey) };
}
export function getConnections(storage) {
  const s = storage.settings();
  return {
    activeConnection: s.activeConnection,
    connections: s.connections.map(publicConnection),
    providers: providerNames,
  };
}
export function selectedConnection(storage) {
  const s = storage.settings();
  const c = s.connections.find((c) => c.id === s.activeConnection);
  if (!c)
    throw new AppError(
      'Connect an AI model in Settings before continuing.',
      409,
    );
  return c;
}
function nativeOpenCode(c) {
  return c.provider === 'opencode' || c.provider === 'opencode-go';
}
function isOpenCode(c) {
  // Also support existing custom connections to documented OpenCode URLs.
  // Never attach OpenCode-specific routing data to unrelated custom hosts.
  return (
    nativeOpenCode(c) ||
    (c.provider === 'custom' &&
      /^https:\/\/opencode\.ai\/(?:zen(?:\/go)?\/v1|inference(?:\/go)?\/openai\/v1)$/.test(
        c.baseUrl,
      ))
  );
}
function requestHeaders(c, conversationId) {
  if (c.apiKey && /[^\x20-\x7e]/.test(c.apiKey))
    throw new AppError('Invalid API key.');
  const h = { 'content-type': 'application/json' };
  if (c.provider === 'anthropic') {
    h['x-api-key'] = c.apiKey;
    h['anthropic-version'] = '2023-06-01';
  } else if (c.provider === 'google') h['x-goog-api-key'] = c.apiKey;
  else if (c.apiKey) h.authorization = `Bearer ${c.apiKey}`;
  if (c.provider === 'copilot') Object.assign(h,copilotHeaders);
  if (c.provider === 'chatgpt') Object.assign(h,{'chatgpt-account-id':accountId(c.apiKey),
    'OpenAI-Beta':'responses=experimental',accept:'text/event-stream'});
  if (isOpenCode(c)) {
    h['user-agent'] = 'accel/0.2.0';
    // Opaque, stable within this connection and conversation; no learner data
    // or raw project identifiers need to be sent as routing metadata.
    h['x-opencode-session'] = `ses_${createHash('sha256')
      .update(JSON.stringify([c.id, conversationId ?? randomUUID()]))
      .digest('hex')}`;
  }
  return h;
}
// Providers fail transiently: short rate limits, overloaded upstreams, and
// connections dropped mid-flight. Retrying the same request quietly is the
// difference between one send and five. Cancellation still wins immediately.
const RETRY_STATUS = new Set([408, 409, 425, 429, 500, 502, 503, 504, 522, 524, 529]);
const ATTEMPTS = 3;

function retryDelay(attempt, retryAfter) {
  const suggested = Number(retryAfter);
  if (Number.isFinite(suggested) && suggested > 0)
    return Math.min(suggested * 1000, 15000);
  return Math.min(600 * 2 ** attempt, 8000) + Math.floor(Math.random() * 300);
}

function pause(ms, signal) {
  return new Promise((resolve, reject) => {
    const cancelled = new AppError('Generation cancelled.', 499);
    if (signal?.aborted) return reject(cancelled);
    const done = () => {
      clearTimeout(timer);
      signal?.removeEventListener?.('abort', abort);
      resolve();
    };
    const abort = () => {
      clearTimeout(timer);
      reject(cancelled);
    };
    const timer = setTimeout(done, ms);
    signal?.addEventListener?.('abort', abort, { once: true });
  });
}

async function readStreamIdle(reader, signal, idleMs) {
  let timer;
  let onAbort;
  const idle = new Promise((_, reject) => {
    timer = setTimeout(
      () => reject(new AppError('The model did not respond in time.', 502)),
      idleMs,
    );
  });
  const abortPromise = signal
    ? new Promise((_, reject) => {
        if (signal.aborted) {
          reject(new AppError('Generation cancelled.', 499));
          return;
        }
        onAbort = () => reject(new AppError('Generation cancelled.', 499));
        signal.addEventListener('abort', onAbort, { once: true });
      })
    : null;
  try {
    return await (abortPromise
      ? Promise.race([reader.read(), idle, abortPromise])
      : Promise.race([reader.read(), idle]));
  } finally {
    clearTimeout(timer);
    if (signal && onAbort) signal.removeEventListener('abort', onAbort);
  }
}

function extractDeltaFromSSE(provider, payload) {
  if (provider === 'chatgpt') {
    if (['error','response.failed','response.incomplete'].includes(payload.type)) throw new AppError('Subscription response failed.',502);
    return payload.type === 'response.output_text.delta' ? payload.delta || '' : '';
  }
  if (!payload || typeof payload !== 'object') return '';
  if (provider === 'anthropic') {
    if (payload.type === 'error') {
      const msg = payload.error?.message || 'Provider streaming error.';
      throw new AppError(String(msg).slice(0, 600), 502);
    }
    if (
      payload.type === 'content_block_delta' &&
      payload.delta?.type === 'text_delta' &&
      typeof payload.delta.text === 'string'
    )
      return payload.delta.text;
    return '';
  }
  if (provider === 'google') {
    if (payload.error?.message)
      throw new AppError(String(payload.error.message).slice(0, 600), 502);
    const parts = payload.candidates?.[0]?.content?.parts;
    if (!Array.isArray(parts)) return '';
    return parts
      .filter((p) => !p.thought && typeof p.text === 'string')
      .map((p) => p.text)
      .join('');
  }
  if (payload.error?.message)
    throw new AppError(String(payload.error.message).slice(0, 600), 502);
  const delta = payload.choices?.[0]?.delta?.content;
  if (typeof delta === 'string') return delta;
  if (Array.isArray(delta))
    return delta
      .filter((p) => typeof p?.text === 'string')
      .map((p) => p.text)
      .join('');
  const full = payload.choices?.[0]?.message?.content;
  if (typeof full === 'string') return full;
  if (Array.isArray(full))
    return full
      .filter((p) => typeof p?.text === 'string')
      .map((p) => p.text)
      .join('\n');
  return '';
}

function extractAnswerFromJSON(provider, result) {
  if (provider === 'anthropic') {
    return result.content
      ?.filter((b) => b.type === 'text')
      .map((b) => b.text)
      .join('\n');
  }
  if (provider === 'google') {
    return result.candidates?.[0]?.content?.parts
      ?.filter((p) => !p.thought && typeof p.text === 'string')
      .map((p) => p.text)
      .join('\n');
  }
  const content = result.choices?.[0]?.message?.content;
  return Array.isArray(content)
    ? content
        .filter((p) => typeof p.text === 'string')
        .map((p) => p.text)
        .join('\n')
    : content;
}

async function readSSEAnswer(c, response, { signal, timeout, onDelta }) {
  if (!response.body)
    throw new AppError('The provider returned an empty stream.', 502);
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let full = '';
  const idleMs = Math.min(timeout, 90000);
  const consumeLine = (line) => {
    const trimmed = line.replace(/\r$/, '');
    if (!trimmed.startsWith('data:')) return false;
    const data = trimmed.slice(5).trimStart();
    if (!data || data === '[DONE]') return data === '[DONE]';
    let parsed;
    try {
      parsed = JSON.parse(data);
      account(parsed);
    } catch {
      return false;
    }
    if (c.provider === 'chatgpt' && parsed.type === 'response.completed') {
      account(parsed.response);
      if (!full) {
        full = (parsed.response?.output || []).flatMap(o=>o.content || []).filter(b=>b.type === 'output_text').map(b=>b.text).join('');
        if (full) onDelta?.(full);
      }
      return true;
    }
    const piece = extractDeltaFromSSE(c.provider, parsed);
    if (piece) {
      full += piece;
      onDelta?.(piece);
    }
    return false;
  };
  try {
    for (;;) {
      const { done, value } = await readStreamIdle(reader, signal, idleMs);
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let nl;
      while ((nl = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, nl);
        buffer = buffer.slice(nl + 1);
        if (consumeLine(line)) return full;
      }
    }
    buffer += decoder.decode();
    if (buffer) {
      for (const line of buffer.split('\n')) {
        if (consumeLine(line)) break;
      }
    }
    return full;
  } catch (error) {
    if (signal?.aborted) throw new AppError('Generation cancelled.', 499);
    if (error instanceof AppError) {
      if (c.apiKey)
        error.message = error.message.split(c.apiKey).join('[redacted]');
      if (!full) error.retryable = error.status === 502 && !/in time/.test(error.message);
      throw error;
    }
    const failure = new AppError(
      'The provider connection dropped before the response finished.',
      502,
    );
    failure.retryable = !full;
    throw failure;
  } finally {
    await reader.cancel().catch(() => {});
  }
}

async function requestOnce(
  c,
  endpoint,
  { body, signal, conversationId, timeout, onDelta },
) {
  let response;
  try {
    const effective = signal
      ? AbortSignal.any([signal, AbortSignal.timeout(timeout)])
      : AbortSignal.timeout(timeout);
    response = await fetch(c.baseUrl + endpoint, {
      method: body ? 'POST' : 'GET',
      headers: requestHeaders(c, conversationId),
      body: body ? JSON.stringify(body) : undefined,
      signal: effective,
      redirect: 'error',
    });
  } catch (error) {
    if (signal?.aborted) throw new AppError('Generation cancelled.', 499);
    if (error instanceof AppError) throw error;
    const timedOut = error.name === 'TimeoutError';
    const failure = new AppError(
      timedOut
        ? 'The model did not respond in time.'
        : 'Could not reach the provider. Check the API URL, key, and network connection.',
      502,
    );
    // A dropped connection is worth another try; a whole-request timeout is not.
    failure.retryable = !timedOut;
    throw failure;
  }
  const contentType = String(response.headers.get('content-type') || '').toLowerCase();
  const retryAfter = response.headers.get('retry-after');
  if (response.ok && onDelta && contentType.includes('text/event-stream')) {
    const streamed = await readSSEAnswer(c, response, {
      signal,
      timeout,
      onDelta,
    });
    return { __streamedText: streamed };
  }
  let text = '';
  try {
    text = await response.text();
  } catch {
    if (signal?.aborted) throw new AppError('Generation cancelled.', 499);
    const failure = new AppError(
      `The provider returned an unexpected response (${response.status}).`,
      502,
    );
    failure.retryable = true;
    throw failure;
  }
  let result = null;
  try {
    result = JSON.parse(text);
  } catch {
    result = null;
  }
  if (!response.ok) {
    let message = String(
      result?.error?.message ||
        result?.message ||
        `Provider returned HTTP ${response.status}.`,
    );
    if (c.apiKey) message = message.split(c.apiKey).join('[redacted]');
    const failure = new AppError(message.slice(0, 600), 502);
    failure.retryable = RETRY_STATUS.has(response.status);
    failure.retryAfter = retryAfter;
    throw failure;
  }
  if (!result) {
    const failure = new AppError(
      `The provider returned an unexpected response (${response.status}).`,
      502,
    );
    failure.retryable = RETRY_STATUS.has(response.status);
    failure.retryAfter = retryAfter;
    throw failure;
  }
  return result;
}

async function request(
  c,
  endpoint,
  { signal, timeout = 180000, attempts = ATTEMPTS, onReset, ...rest } = {},
) {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await requestOnce(c, endpoint, { ...rest, signal, timeout });
    } catch (error) {
      if (
        !error?.retryable ||
        attempt >= attempts - 1 ||
        signal?.aborted
      )
        throw error;
      onReset?.();
      await pause(retryDelay(attempt, error.retryAfter), signal);
    }
  }
}
export async function discoverModels(connection, signal) {
  if (Object.hasOwn(subscriptions,connection.provider)) {
    const fallback = subscriptions[connection.provider].models.map(id=>({id,name:id}));
    if (connection.provider === 'chatgpt') return fallback;
    try {
      const result = await request(connection,'/models',{signal,timeout:20000});
      const models = result.data.filter(m=>typeof m.id === 'string' && m.model_picker_enabled !== false && (!m.policy || m.policy.state === 'enabled')).map(m=>({id:m.id,name:m.name || m.id}));
      return models.length ? models : fallback;
    } catch (error) { if (signal?.aborted) throw error; return fallback; }
  }
  if (connection.provider === 'claude-code') return ['sonnet','opus','haiku'].map(id => ({id,name:id}));
  if (connection.provider === 'antigravity') return [{id:'default',name:'Antigravity default'}];
  let data;
  if (connection.provider === 'google') {
    data = await request(connection, '/models?pageSize=100', {
      signal,
      timeout: 20000,
    });
    return (data.models || [])
      .filter((m) => m.supportedGenerationMethods?.includes('generateContent'))
      .map((m) => ({
        id: m.name.replace(/^models\//, ''),
        name: m.displayName || m.name,
      }))
      .sort((a, b) => a.id.localeCompare(b.id));
  }
  data = await request(
    connection,
    nativeOpenCode(connection)
      ? '/v1/models'
      : connection.provider === 'anthropic'
        ? '/models?limit=100'
        : '/models',
    { signal, timeout: 20000 },
  );
  return (data.data || [])
    .filter(
      (m) =>
        typeof m.id === 'string' &&
        (!nativeOpenCode(connection) || !m.type || m.type === 'chat') &&
        !/embedding|moderation|whisper|^tts|dall-e|^gpt-image|audio|realtime|rerank/i.test(
          m.id,
        ),
    )
    .map((m) => ({
      id: m.id,
      name: m.display_name || (nativeOpenCode(connection) && m.name) || m.id,
    }))
    .sort((a, b) => a.id.localeCompare(b.id));
}

// Which providers can receive a PDF as a native document. Everything else gets
// the document's extracted text instead, so a selected file never makes a
// whole request fail: OpenAI-compatible servers, gateways, and OpenCode accept
// images but not PDF file parts.
const NATIVE_PDF = new Set(['openai', 'anthropic', 'google']);
export function acceptsNativePDF(c) {
  return NATIVE_PDF.has(c.provider);
}

// Provider-neutral messages. Binary references are explicitly selected by the learner.
function openAIContent(message) {
  if (!message.attachments?.length) return message.content;
  return [
    ...(message.content.trim()
      ? [{ type: 'text', text: message.content }]
      : []),
    ...message.attachments.map((f) => {
      const data = `data:${f.mime};base64,${f.data}`;
      if (f.mime === 'application/pdf')
        return { type: 'file', file: { filename: f.name, file_data: data } };
      return { type: 'image_url', image_url: { url: data } };
    }),
  ];
}
function anthropicContent(message) {
  if (!message.attachments?.length) return message.content;
  return [
    ...(message.content.trim()
      ? [{ type: 'text', text: message.content }]
      : []),
    ...message.attachments.map((f) => ({
      type: f.mime === 'application/pdf' ? 'document' : 'image',
      source: { type: 'base64', media_type: f.mime, data: f.data },
    })),
  ];
}
function geminiContent(message) {
  return {
    role: message.role === 'assistant' ? 'model' : 'user',
    parts: [
      { text: message.content },
      ...(message.attachments || []).map((f) => ({
        inlineData: { mimeType: f.mime, data: f.data },
      })),
    ],
  };
}

async function generateOnce(
  connection,
  system,
  messages,
  { signal, test = false, conversationId, onDelta, onReset } = {},
) {
  if (localProviders.has(connection.provider)) return localModel(connection,system,messages,signal);
  const model = connection.model;
  const stream = Boolean(onDelta) && !test;
  let result;
  if (connection.provider === 'chatgpt') {
    const input = [{role:'developer',content:system}, ...messages.map(m=>({
      role:m.role,content:m.attachments?.length ? [{type:'input_text',text:m.content},
        ...m.attachments.map(a=>({type:'input_image',image_url:`data:${a.mime};base64,${a.data}`}))] : m.content,
    }))];
    result = await request(connection,'/responses',{signal,timeout:180000,onDelta:onDelta || (()=>{}),onReset,
      body:{model,store:false,stream:true,input,include:['reasoning.encrypted_content']}});
  } else if (connection.provider === 'anthropic') {
    result = await request(connection, '/messages', {
      signal,
      onDelta: stream ? onDelta : undefined,
      onReset: stream ? onReset : undefined,
      body: {
        model,
        system,
        max_tokens: test ? 128 : 8192,
        ...(stream ? { stream: true } : {}),
        messages: messages.map((m) => ({
          role: m.role,
          content: anthropicContent(m),
        })),
      },
    });
  } else if (connection.provider === 'google') {
    const methodName = stream ? 'streamGenerateContent?alt=sse' : 'generateContent';
    result = await request(
      connection,
      `/models/${encodeURIComponent(model.replace(/^models\//, ''))}:${methodName}`,
      {
        signal,
        onDelta: stream ? onDelta : undefined,
        onReset: stream ? onReset : undefined,
        body: {
          systemInstruction: { parts: [{ text: system }] },
          contents: messages.map(geminiContent),
          generationConfig: { maxOutputTokens: test ? 512 : 8192 },
        },
      },
    );
  } else {
    const endpoint = nativeOpenCode(connection)
      ? '/openai/v1/chat/completions'
      : '/chat/completions';
    result = await request(connection, endpoint, {
      signal,
      conversationId,
      onDelta: stream ? onDelta : undefined,
      onReset: stream ? onReset : undefined,
      body: {
        model,
        ...(stream ? { stream: true } : {}),
        ...(stream && connection.provider === 'openai' ? {stream_options:{include_usage:true}} : {}),
        messages: [
          { role: 'system', content: system },
          ...messages.map((m) => ({ role: m.role, content: openAIContent(m) })),
        ],
        ...(test
          ? connection.provider === 'openai'
            ? { max_completion_tokens: 512 }
            : { max_tokens: isOpenCode(connection) ? 1024 : 128 }
          : {}),
      },
    });
  }
  account(result);
  let answer;
  if (typeof result?.__streamedText === 'string') {
    answer = result.__streamedText;
  } else {
    answer = extractAnswerFromJSON(connection.provider, result);
    if (stream && typeof answer === 'string' && answer.trim()) {
      onDelta?.(answer);
    }
  }
  if (typeof answer !== 'string' || !answer.trim())
    throw new AppError(
      'The model returned an empty response. Check that the selected model supports text generation.',
      502,
    );
  return answer.trim();
}

const EMPTY_ANSWER = /^The model returned an empty response/;

// Reasoning models occasionally spend their whole budget internally and answer
// with nothing. Retrying once turns that one-off into a normal reply instead of
// an error the learner has to notice and resend.
export async function generate(connection, system, messages, options = {}) {
  usageScope.getStore()?.push({input:0,output:0});
  try {
    return await generateOnce(connection, system, messages, options);
  } catch (error) {
    const retryable =
      error instanceof AppError &&
      EMPTY_ANSWER.test(error.message) &&
      !options.test &&
      !options.signal?.aborted;
    if (!retryable) throw error;
    options.onReset?.();
    return generateOnce(connection, system, messages, options);
  }
}

export async function connect(storage, input, signal) {
  const settings = storage.settings();
  const previous = input.id
    ? settings.connections.find((c) => c.id === input.id)
    : null;
  if (input.id && !previous) throw new AppError('Connection not found.', 404);
  const c = normalizeConnection(input, previous);
  const authorized = await authorize(storage,c);
  if (input.test !== false)
    await generate(
      authorized,
      'You are testing a connection. Reply with OK.',
      [{ role: 'user', content: 'Say OK.' }],
      { signal, test: true },
    );
  // Reread after the network request in case another connection was changed.
  const fresh = storage.settings();
  storage.saveSettings({
    ...fresh,
    connections: [...fresh.connections.filter((v) => v.id !== c.id), c],
    activeConnection: c.id,
  });
  return publicConnection(c);
}

export function activateConnection(storage, connectionId) {
  const settings = storage.settings();
  if (!settings.connections.some((c) => c.id === connectionId))
    throw new AppError('Connection not found.', 404);
  storage.saveSettings({ ...settings, activeConnection: connectionId });
  return getConnections(storage);
}
export function deleteConnection(storage, connectionId) {
  const settings = storage.settings();
  const connections = settings.connections.filter((c) => c.id !== connectionId);
  storage.saveSettings({
    ...settings,
    connections,
    activeConnection:
      settings.activeConnection === connectionId
        ? connections[0]?.id || null
        : settings.activeConnection,
  });
  return getConnections(storage);
}
