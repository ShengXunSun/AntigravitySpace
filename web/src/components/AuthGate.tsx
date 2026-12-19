import { useState } from 'react';
import type { AuthMethod } from '@antigravity-space/shared';
import { useI18n } from '../i18n/index.js';

const AUTH_METHOD_ZH: Readonly<Record<string, { readonly name: string; readonly description: string }>> = {
  'oauth-personal': {
    name: '使用 Google 账号登录',
    description: '在浏览器中使用你的 Google 账号登录',
  },
  'gemini-api-key': {
    name: '使用 Gemini API 密钥',
    description: '使用你的 Google AI Studio API 密钥',
  },
};

export interface AuthPromptState {
  readonly authMethods: readonly AuthMethod[];
  readonly message: string;
  readonly authenticating: boolean;
}

export interface SetupPromptState {
  readonly message: string;
  readonly downloadUrl: string;
}

export interface AuthGateProps {
  readonly authPrompt: AuthPromptState | null;
  readonly setupPrompt: SetupPromptState | null;
  onAuthenticate(methodId: string, apiKey?: string): void;
  onRetryConnect(): void;
}

export function AuthGate({
  authPrompt,
  setupPrompt,
  onAuthenticate,
  onRetryConnect,
}: AuthGateProps) {
  const { isZh, pick } = useI18n();
  const [showKeyInput, setShowKeyInput] = useState(false);
  const [apiKey, setApiKey] = useState('');

  if (setupPrompt) {
    return (
      <div
        className="auth-overlay"
        role="dialog"
        aria-modal="true"
        aria-label={pick('Setup required', '需要初始设置')}
      >
        <div className="auth-card">
          <div className="auth-badge">{pick('First-time setup', '首次设置')}</div>
          <h2>{pick('Install Antigravity CLI', '安装 Antigravity CLI')}</h2>
          <p className="auth-message">{setupPrompt.message}</p>
          <p className="auth-note">
            {pick(
              'AntigravitySpace runs locally on top of your own Antigravity account. No developer account or credentials are bundled inside this app.',
              'AntigravitySpace 基于你自己的 Antigravity 账号在本地运行。本应用不包含任何开发者账号或凭据。',
            )}
          </p>
          <div className="auth-actions">
            <a
              className="btn-primary auth-link-btn"
              href={setupPrompt.downloadUrl}
              target="_blank"
              rel="noreferrer"
            >
              {pick('Download Antigravity CLI', '下载 Antigravity CLI')}
            </a>
            <button type="button" className="btn-secondary" onClick={onRetryConnect}>
              {pick('Check again', '重新检查')}
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!authPrompt) return null;

  return (
    <div
      className="auth-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={pick('Sign in', '登录')}
    >
      <div className="auth-card">
        <div className="auth-badge">{pick('Sign in required', '需要登录')}</div>
        <h2>{pick('Connect your account', '连接你的账号')}</h2>
        <p className="auth-message">{authPrompt.message}</p>
        <p className="auth-note">
          {pick(
            'Sign in with your own Google account or Gemini API key. Credentials stay in your local operating system keyring.',
            '使用你自己的 Google 账号或 Gemini API 密钥登录。凭据仅保存在你本地操作系统的密钥环中。',
          )}
        </p>

        <div className="auth-method-list">
          {authPrompt.authMethods.map((method) => {
            const isApiKey = method.id === 'gemini-api-key';
            const localizedMethod = isZh ? AUTH_METHOD_ZH[method.id] : undefined;
            const methodName = localizedMethod?.name ?? method.name;
            const methodDesc = localizedMethod?.description ?? method.description;
            return (
              <div key={method.id} className="auth-method-wrap">
                <button
                  type="button"
                  className={method.id === 'oauth-personal' ? 'btn-primary auth-method-btn' : 'btn-secondary auth-method-btn'}
                  disabled={authPrompt.authenticating}
                  onClick={() => {
                    if (isApiKey) {
                      setShowKeyInput((v) => !v);
                    } else {
                      onAuthenticate(method.id);
                    }
                  }}
                >
                  <span>{methodName}</span>
                  {methodDesc && <small>{methodDesc}</small>}
                </button>

                {isApiKey && showKeyInput && (
                  <form
                    className="api-key-form"
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (!apiKey.trim()) return;
                      onAuthenticate(method.id, apiKey.trim());
                      setApiKey('');
                    }}
                  >
                    <input
                      type="password"
                      className="text-input"
                      placeholder={pick(
                        'Paste your Google AI Studio GEMINI_API_KEY',
                        '粘贴你的 Google AI Studio GEMINI_API_KEY',
                      )}
                      value={apiKey}
                      onChange={(e) => setApiKey(e.target.value)}
                      disabled={authPrompt.authenticating}
                    />
                    <button
                      type="submit"
                      className="btn-primary"
                      disabled={authPrompt.authenticating || apiKey.trim().length === 0}
                    >
                      {pick('Use API key', '使用 API 密钥')}
                    </button>
                  </form>
                )}
              </div>
            );
          })}
        </div>

        <div className="auth-footer">
          <button
            type="button"
            className="btn-ghost"
            onClick={onRetryConnect}
            disabled={authPrompt.authenticating}
          >
            {pick('Refresh connection', '刷新连接')}
          </button>
        </div>
      </div>
    </div>
  );
}
