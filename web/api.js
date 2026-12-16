import { $, purl, selectedLesson, state } from './state.js';
import { markdown } from './markdown.js';

export async function api(path, { method = 'GET', data, signal, headers = {} } = {}) {
  const res = await fetch(path, {
    method,
    headers: data === undefined ? headers : { ...headers, 'Content-Type': 'application/json' },
    body: data === undefined ? undefined : JSON.stringify(data),
    signal,
    cache: 'no-store',
  });
  const value = await res.json().catch(() => ({}));
  if (!res.ok) {
    const error = new Error(value.error || `Request failed (${res.status}).`);
    error.status = res.status;
    throw error;
  }
  return value;
}

export async function streamPost(
  path,
  { data, signal, onStatus, onDelta, onReset } = {},
) {
  const attempt = async () => {
    const res = await fetch(path, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'text/event-stream',
      },
      body: JSON.stringify(data ?? {}),
      signal,
      cache: 'no-store',
    });
    const ct = String(res.headers?.get?.('content-type') || '').toLowerCase();
    if (!res.ok || !ct.includes('text/event-stream') || !res.body?.getReader) {
      const value = await res.json().catch(() => ({}));
      if (!res.ok) {
        const error = new Error(
          value.error || `Request failed (${res.status}).`,
        );
        error.status = res.status;
        throw error;
      }
      return { fallback: value };
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let donePayload = null;
    const handleFrame = (rawFrame) => {
      const frame = rawFrame.replace(/\r/g, '');
      if (!frame.trim()) return;
      let event = 'message';
      const dataLines = [];
      for (const line of frame.split('\n')) {
        if (line.startsWith(':')) continue;
        if (line.startsWith('event:')) event = line.slice(6).trim();
        else if (line.startsWith('data:'))
          dataLines.push(line.slice(5).replace(/^ /, ''));
      }
      if (!dataLines.length) return;
      let payload;
      try {
        payload = JSON.parse(dataLines.join('\n'));
      } catch {
        return;
      }
      if (event === 'status') onStatus?.(payload.message || '');
      else if (event === 'delta') onDelta?.(payload.text || '');
      else if (event === 'reset') onReset?.();
      else if (event === 'done') donePayload = payload;
      else if (event === 'error') {
        const error = new Error(payload.error || 'Request failed.');
        error.status = payload.status || 500;
        throw error;
      }
    };

    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const frames = buffer.split(/\r?\n\r?\n/);
        buffer = frames.pop() || '';
        for (const frame of frames) handleFrame(frame);
      }
      buffer += decoder.decode();
      if (buffer.trim()) handleFrame(buffer);
    } finally {
      reader.releaseLock?.();
    }

    if (!donePayload) throw new Error('Stream ended unexpectedly.');
    return donePayload;
  };

  try {
    return await attempt();
  } catch (error) {
    if (
      error.status !== 409 ||
      signal?.aborted ||
      !/working in this project/i.test(error.message)
    )
      throw error;
    await new Promise((resolve) => setTimeout(resolve, 600));
    if (signal?.aborted) throw error;
    return attempt();
  }
}

let streamFrameId = null;
const hasRAF =
  typeof requestAnimationFrame === 'function' &&
  typeof cancelAnimationFrame === 'function';

export function cancelStreamPaint() {
  if (streamFrameId != null) {
    if (hasRAF) cancelAnimationFrame(streamFrameId);
    else clearTimeout(streamFrameId);
    streamFrameId = null;
  }
}

function paintStream() {
  streamFrameId = null;
  const stream = state.streaming;
  if (!stream) return;
  const scroller =
    state.view === 'lesson' ? $('#messages') : $('.planner-messages');
  const stick = scroller
    ? scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 140
    : false;
  const statusEl = $('#stream-status-text');
  if (statusEl) statusEl.textContent = stream.status || 'Thinking…';
  const bubble = $('#stream-message');
  if (bubble) {
    if (stream.reply) {
      bubble.hidden = false;
      bubble.innerHTML = `<div class="markdown">${markdown(stream.reply)}</div>`;
    } else {
      bubble.hidden = true;
      bubble.innerHTML = '';
    }
  }
  if (stick && scroller) scroller.scrollTop = scroller.scrollHeight;
}

export function scheduleStreamPaint() {
  if (streamFrameId != null) return;
  streamFrameId = hasRAF
    ? requestAnimationFrame(paintStream)
    : setTimeout(paintStream, 16);
}

export function applyProject(p) {
  state.project = p;
  if (state.lessonId && !selectedLesson() && state.view === 'lesson') {
    state.view = 'graph';
    state.lessonId = null;
    state.session = null;
  }
  if (state.session && !p.sessions.some((s) => s.id === state.session.id))
    state.session = null;
  state.selectedMaterials = state.selectedMaterials.filter((id) =>
    p.materials.some((m) => m.id === id),
  );
  state.practiceNodes = state.practiceNodes.filter((id) =>
    p.graph.nodes.some((n) => n.id === id),
  );
}

export async function refreshProject() {
  applyProject(await api(purl()));
}

export async function loadProjects() {
  state.projects = (await api('/api/projects')).projects;
}

export async function loadConnections() {
  state.connections = await api('/api/connections');
}
