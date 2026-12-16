import { randomUUID } from 'node:crypto';
import { AppError } from './storage.mjs';

export const subscriptions = {
  chatgpt: {
    name: 'ChatGPT subscription',
    url: 'https://chatgpt.com/backend-api/codex',
    models: ['gpt-5.4', 'gpt-5.3-codex'],
    client: 'app_EMoamEEZ73f0CkXaXp7hrann',
    start: 'https://auth.openai.com/api/accounts/deviceauth/usercode',
    token: 'https://auth.openai.com/oauth/token',
    verify: 'https://auth.openai.com/codex/device',
  },
  copilot: {
    name: 'GitHub Copilot',
    url: 'https://api.individual.githubcopilot.com',
    models: ['gpt-4.1', 'gpt-5-mini'],
    client: 'Iv1.b507a08c87ecfe98',
    start: 'https://github.com/login/device/code',
    token: 'https://github.com/login/oauth/access_token',
    verify: 'https://github.com/login/device',
  },
  grok: {
    name: 'Grok subscription',
    url: 'https://api.x.ai/v1',
    models: ['grok-4', 'grok-4-fast-reasoning'],
    client: 'b1a00492-073a-47ea-816f-4c329264a828',
    start: 'https://auth.x.ai/oauth2/device/code',
    token: 'https://auth.x.ai/oauth2/token',
  },
};
export const copilotHeaders = {
  'User-Agent': 'GitHubCopilotChat/0.35.0',
  'Editor-Version': 'vscode/1.107.0',
  'Editor-Plugin-Version': 'copilot-chat/0.35.0',
  'Copilot-Integration-Id': 'vscode-chat',
};
const pending = new WeakMap();
const refreshing = new WeakMap();
const failed = () =>
  new AppError('Subscription unavailable. Sign in again in Settings.', 409);
const form = (fields) => ({
  method: 'POST',
  body: new URLSearchParams(fields),
});
const json = (fields) => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(fields),
});

async function request(url, opts, polling = false) {
  try {
    const res = await fetch(url, {
      ...opts,
      headers: { Accept: 'application/json', ...opts.headers },
      signal: AbortSignal.timeout(20000),
      redirect: 'error',
    });
    if (
      polling &&
      url.startsWith('https://auth.openai.com/') &&
      [403, 404].includes(res.status)
    )
      return null;
    const data = await res.json();
    if (
      polling &&
      [
        'authorization_pending',
        'deviceauth_authorization_pending',
        'slow_down',
      ].includes(data.error)
    )
      return null;
    if (!res.ok || data.error) throw failed();
    return data;
  } catch {
    throw failed();
  }
}

export function accountId(token) {
  try {
    const claims = JSON.parse(Buffer.from(token.split('.')[1], 'base64url'));
    const id = claims['https://api.openai.com/auth']?.chatgpt_account_id;
    if (typeof id === 'string' && id) return id;
  } catch {}
  throw failed();
}

async function credentials(provider, data, previous) {
  if (provider === 'copilot') {
    const refreshToken = data.access_token;
    if (!refreshToken) throw failed();
    const result = await request(
      'https://api.github.com/copilot_internal/v2/token',
      {
        headers: { ...copilotHeaders, Authorization: 'Bearer ' + refreshToken },
      },
    );
    if (!result.token || !result.expires_at) throw failed();
    return {
      accessToken: result.token,
      refreshToken,
      expiresAt: result.expires_at * 1000,
    };
  }
  const { access_token: accessToken, refresh_token: refreshToken = previous } =
    data;
  if (!accessToken || !refreshToken) throw failed();
  if (provider === 'chatgpt') accountId(accessToken);
  return {
    accessToken,
    refreshToken,
    expiresAt: Date.now() + 1000 * (Number(data.expires_in) || 3600),
  };
}

function save(storage, provider, account) {
  const settings = storage.settings();
  settings.subscriptionAccounts ||= {};
  if (account) settings.subscriptionAccounts[provider] = account;
  else delete settings.subscriptionAccounts[provider];
  storage.saveSettings(settings);
}

export async function subscription(storage, provider, action, attemptId) {
  if (!Object.hasOwn(subscriptions, provider))
    throw new AppError('Unknown subscription.');
  const config = subscriptions[provider];
  if (!pending.has(storage)) pending.set(storage, new Map());
  const attempts = pending.get(storage);
  const account = storage.settings().subscriptionAccounts?.[provider];
  if (action === 'disconnect' || action === 'cancel') {
    attempts.delete(provider);
    if (action === 'disconnect') save(storage, provider, null);
    return { connected: action === 'cancel' && Boolean(account) };
  }
  if (action === 'login') {
    const params = { client_id: config.client };
    const data = await request(
      config.start,
      provider === 'chatgpt'
        ? json(params)
        : form(
            provider === 'copilot'
              ? { ...params, scope: 'read:user' }
              : {
                  ...params,
                  scope:
                    'openid profile email offline_access grok-cli:access api:access',
                  referrer: 'pi',
                },
          ),
    );
    const code = data.device_auth_id || data.device_code;
    const userCode = data.user_code;
    const verificationUri = config.verify || data.verification_uri;
    if (
      !code ||
      !userCode ||
      !/^https:\/\/(?:[\w-]+\.)*(?:x\.ai|grok\.com|github\.com|openai\.com)\//.test(
        verificationUri,
      )
    )
      throw failed();
    const id = randomUUID();
    attempts.set(provider, {
      id,
      code,
      userCode,
      expires: Date.now() + 1000 * Math.min(data.expires_in || 900, 900),
    });
    return {
      attemptId: id,
      userCode,
      verificationUri,
      interval: Math.max(2, Number(data.interval) || 5),
    };
  }
  if (action !== 'status') throw new AppError('Unknown action.');
  if (!attemptId)
    return { connected: Boolean(account), expiresAt: account?.expiresAt };
  const a = attempts.get(provider);
  if (!a || a.id !== attemptId || Date.now() >= a.expires) throw failed();
  let data =
    provider === 'chatgpt'
      ? await request(
          'https://auth.openai.com/api/accounts/deviceauth/token',
          json({ device_auth_id: a.code, user_code: a.userCode }),
          true,
        )
      : await request(
          config.token,
          form({
            client_id: config.client,
            device_code: a.code,
            grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
          }),
          true,
        );
  if (!data) return { connected: false, pending: true };
  if (provider === 'chatgpt')
    data = await request(
      config.token,
      form({
        client_id: config.client,
        grant_type: 'authorization_code',
        code: data.authorization_code,
        code_verifier: data.code_verifier,
        redirect_uri: 'https://auth.openai.com/deviceauth/callback',
      }),
    );
  const next = await credentials(provider, data);
  if (attempts.get(provider) !== a) throw failed();
  attempts.delete(provider);
  save(storage, provider, next);
  return { connected: true, expiresAt: next.expiresAt };
}

// Only transient copies carry a token. Stored connection records remain keyless.
export async function authorize(storage, c) {
  const provider = c.provider;
  if (!Object.hasOwn(subscriptions, provider)) return c;
  const config = subscriptions[provider];
  let account = storage.settings().subscriptionAccounts?.[provider];
  if (!account?.accessToken) throw failed();
  if (account.expiresAt < Date.now() + 120000) {
    if (!refreshing.has(storage)) refreshing.set(storage, new Map());
    const jobs = refreshing.get(storage);
    if (!jobs.has(provider))
      jobs.set(
        provider,
        (async () => {
          const data =
            provider === 'copilot'
              ? { access_token: account.refreshToken }
              : await request(
                  config.token,
                  form({
                    grant_type: 'refresh_token',
                    refresh_token: account.refreshToken,
                    client_id: config.client,
                  }),
                );
          const next = await credentials(provider, data, account.refreshToken);
          if (
            storage.settings().subscriptionAccounts?.[provider]?.accessToken !==
            account.accessToken
          )
            throw failed();
          save(storage, provider, next);
          return next;
        })().finally(() => jobs.delete(provider)),
      );
    account = await jobs.get(provider);
  }
  const proxy =
    provider === 'copilot' &&
    account.accessToken.match(
      /(?:^|;)proxy-ep=proxy\.([a-z0-9-]+)\.githubcopilot\.com(?:;|$)/,
    );
  return {
    ...c,
    apiKey: account.accessToken,
    baseUrl: proxy
      ? 'https://api.' + proxy[1] + '.githubcopilot.com'
      : config.url,
  };
}
