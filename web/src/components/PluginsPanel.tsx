import { useState } from 'react';
import type {
  CliPluginSummary,
  WorkspaceServiceId,
  WorkspaceStatus,
} from '@antigravity-space/shared';
import { useI18n } from '../i18n/index.js';

export interface PluginsPanelProps {
  readonly workspace: WorkspaceStatus;
  readonly cliPlugins: readonly CliPluginSummary[];
  readonly pluginsBusy: string | null;
  onSaveOAuthClient(clientId: string, clientSecret: string): void;
  onImportOAuthJson(rawJson: string): void;
  onClearOAuthClient(): void;
  onConnectServices(services: readonly WorkspaceServiceId[]): void;
  onDisconnect(service?: WorkspaceServiceId): void;
  onTestService(service: WorkspaceServiceId): void;
  onRefreshPlugins(): void;
  onTogglePlugin(name: string, enabled: boolean): void;
  onInstallPlugin(target: string): void;
  onClose(): void;
}

const ALL_SERVICES: readonly WorkspaceServiceId[] = [
  'gmail',
  'gcalendar',
  'gdrive',
  'gdocs',
  'gsheets',
];

const WORKSPACE_SERVICE_ZH: Readonly<
  Record<WorkspaceServiceId, { readonly name: string; readonly description: string }>
> = {
  gmail: {
    name: 'Gmail',
    description: '搜索与阅读邮件、管理标签与草稿，并在你批准后发送回复。',
  },
  gcalendar: {
    name: 'Google 日历',
    description: '查看日程、检查空闲时间，以及创建、编辑或删除日历事件。',
  },
  gdrive: {
    name: 'Google 云端硬盘',
    description: '搜索文件夹、上传本地文件、原地更新文件、导出、重命名与移动。',
  },
  gdocs: {
    name: 'Google 文档',
    description: '创建原生 Google 文档、读取正文、追加段落以及查找替换。',
  },
  gsheets: {
    name: 'Google 表格',
    description: '创建电子表格、读取单元格区域、更新数值与追加行。',
  },
};

export function PluginsPanel(props: PluginsPanelProps) {
  const { isZh, t, pick } = useI18n();
  const [tab, setTab] = useState<'connections' | 'plugins'>('connections');
  const [showSetupForm, setShowSetupForm] = useState(!props.workspace.hasOAuthClient);
  const [clientId, setClientId] = useState('');
  const [clientSecret, setClientSecret] = useState('');
  const [installTarget, setInstallTarget] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);

  const connectedCount = props.workspace.services.filter((s) => s.connected).length;
  const setupVisible = !props.workspace.hasOAuthClient || showSetupForm;

  const handleSaveManual = (e: React.FormEvent) => {
    e.preventDefault();
    if (!clientId.trim() || !clientSecret.trim()) {
      setLocalError(
        pick(
          'Enter both Client ID and Client Secret, or import the JSON file.',
          '请同时填写 Client ID 和 Client Secret，或直接导入 JSON 文件。',
        ),
      );
      return;
    }
    setLocalError(null);
    props.onSaveOAuthClient(clientId.trim(), clientSecret.trim());
    setClientId('');
    setClientSecret('');
    setShowSetupForm(false);
  };

  const handleJsonUpload = async (file: File | undefined) => {
    if (!file) return;
    try {
      const text = await file.text();
      setLocalError(null);
      props.onImportOAuthJson(text);
      setShowSetupForm(false);
    } catch {
      setLocalError(pick('Could not read the selected JSON file.', '无法读取所选 JSON 文件。'));
    }
  };

  const handleInstallPlugin = (e: React.FormEvent) => {
    e.preventDefault();
    if (!installTarget.trim()) return;
    props.onInstallPlugin(installTarget.trim());
    setInstallTarget('');
  };

  return (
    <aside className="dock-card" aria-label={pick('Plugins and Connections', '插件与连接')}>
      <div className="drawer-header">
        <h2>{pick('Plugins & Connections', '插件与连接')}</h2>
        <button type="button" className="btn-ghost" onClick={props.onClose}>
          {t('common.close')}
        </button>
      </div>

      <div className="tab-strip two-tabs">
        <button
          type="button"
          className={`tab-btn ${tab === 'connections' ? 'active' : ''}`}
          onClick={() => setTab('connections')}
        >
          Google ({connectedCount}/5)
        </button>
        <button
          type="button"
          className={`tab-btn ${tab === 'plugins' ? 'active' : ''}`}
          onClick={() => setTab('plugins')}
        >
          {pick(`CLI Plugins (${props.cliPlugins.length})`, `CLI 插件 (${props.cliPlugins.length})`)}
        </button>
      </div>

      <div className="drawer-body">
        {tab === 'connections' && (
          <>
            <div className="conn-summary-card">
              <div className="conn-summary-top">
                <div>
                  <strong>Google Workspace</strong>
                  <div className="loop-meta">
                    {props.workspace.accountEmail
                      ? pick(
                          `Signed in as ${props.workspace.accountEmail}`,
                          `已登录：${props.workspace.accountEmail}`,
                        )
                      : props.workspace.hasOAuthClient
                        ? pick(
                            `OAuth client ready (${props.workspace.clientIdPreview})`,
                            `OAuth 客户端已就绪 (${props.workspace.clientIdPreview})`,
                          )
                        : pick(
                            'Add your free Google Cloud Desktop OAuth client once',
                            '添加一次免费的 Google Cloud 桌面端 OAuth 客户端即可',
                          )}
                  </div>
                </div>
                {props.workspace.hasOAuthClient && (
                  <button
                    type="button"
                    className="btn-ghost"
                    onClick={() => setShowSetupForm((v) => !v)}
                  >
                    {setupVisible
                      ? pick('Hide setup', '隐藏配置')
                      : pick('OAuth client', 'OAuth 客户端')}
                  </button>
                )}
              </div>

              {props.workspace.hasOAuthClient && (
                <div className="row-actions">
                  <button
                    type="button"
                    className="btn-primary"
                    disabled={props.workspace.oauthInProgress}
                    onClick={() => props.onConnectServices(ALL_SERVICES)}
                  >
                    {connectedCount === ALL_SERVICES.length
                      ? pick('Reconnect all 5', '重新连接全部 5 项')
                      : pick('Connect all 5 services', '一键连接全部 5 项服务')}
                  </button>
                  {connectedCount > 0 && (
                    <button
                      type="button"
                      className="btn-ghost danger"
                      onClick={() => props.onDisconnect()}
                    >
                      {pick('Disconnect all', '断开全部连接')}
                    </button>
                  )}
                </div>
              )}

              {props.workspace.oauthInProgress && (
                <div className="conn-waiting-banner">
                  <span>
                    {pick(
                      'Finish Google sign-in in your browser tab...',
                      '请在浏览器标签页中完成 Google 登录...',
                    )}
                  </span>
                  {props.workspace.authUrl && (
                    <a
                      href={props.workspace.authUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="conn-link"
                    >
                      {pick('Open sign-in link', '打开登录链接')}
                    </a>
                  )}
                </div>
              )}

              {(localError || props.workspace.lastError) && (
                <div className="conn-error-banner">{localError ?? props.workspace.lastError}</div>
              )}
            </div>

            {setupVisible && (
              <div className="conn-setup-card">
                <div className="field-label">
                  {pick(
                    'One-time Google Cloud Desktop OAuth setup',
                    '一次性 Google Cloud 桌面端 OAuth 配置',
                  )}
                </div>
                {isZh ? (
                  <ol className="conn-steps">
                    <li>
                      打开{' '}
                      <a
                        href="https://console.cloud.google.com/projectcreate"
                        target="_blank"
                        rel="noreferrer"
                        className="conn-link"
                      >
                        Google Cloud Console
                      </a>{' '}
                      并创建一个免费项目。
                    </li>
                    <li>
                      在 <strong>API 和服务 -&gt; 库（APIs &amp; Services -&gt; Library）</strong> 中，启用{' '}
                      <strong>Gmail API</strong>、<strong>Google Calendar API</strong>、
                      <strong>Google Drive API</strong>、<strong>Google Docs API</strong> 和{' '}
                      <strong>Google Sheets API</strong>。
                    </li>
                    <li>
                      在 <strong>Google Auth Platform -&gt; Audience</strong> 中选择{' '}
                      <strong>External</strong>，保持状态为 <strong>Testing</strong>，并在{' '}
                      <strong>Test users</strong> 中添加你的 Gmail 地址。
                    </li>
                    <li>
                      在 <strong>Clients</strong> 中点击 <strong>Create client -&gt; Desktop app</strong>，
                      然后点击 <strong>Download JSON</strong> 并在下方导入。
                    </li>
                  </ol>
                ) : (
                  <ol className="conn-steps">
                    <li>
                      Open{' '}
                      <a
                        href="https://console.cloud.google.com/projectcreate"
                        target="_blank"
                        rel="noreferrer"
                        className="conn-link"
                      >
                        Google Cloud Console
                      </a>{' '}
                      and create a free project.
                    </li>
                    <li>
                      In <strong>APIs &amp; Services -&gt; Library</strong>, enable{' '}
                      <strong>Gmail API</strong>, <strong>Google Calendar API</strong>,{' '}
                      <strong>Google Drive API</strong>, <strong>Google Docs API</strong>, and{' '}
                      <strong>Google Sheets API</strong>.
                    </li>
                    <li>
                      In <strong>Google Auth Platform -&gt; Audience</strong>, choose{' '}
                      <strong>External</strong>, keep status on <strong>Testing</strong>, and add your
                      Gmail under <strong>Test users</strong>.
                    </li>
                    <li>
                      In <strong>Clients</strong>, click <strong>Create client -&gt; Desktop app</strong>
                      , then click <strong>Download JSON</strong> and import it below.
                    </li>
                  </ol>
                )}

                <div className="row-actions">
                  <label className="btn-secondary file-btn">
                    {pick('Import client_secret.json', '导入 client_secret.json')}
                    <input
                      type="file"
                      accept=".json,application/json"
                      onChange={(e) => void handleJsonUpload(e.target.files?.[0])}
                    />
                  </label>
                  {props.workspace.hasOAuthClient && (
                    <button
                      type="button"
                      className="btn-ghost danger"
                      onClick={() => {
                        props.onClearOAuthClient();
                        setShowSetupForm(true);
                      }}
                    >
                      {pick('Remove OAuth client', '移除 OAuth 客户端')}
                    </button>
                  )}
                </div>

                <form className="loop-form" onSubmit={handleSaveManual}>
                  <input
                    className="text-input"
                    placeholder={pick(
                      'Or paste OAuth Client ID (...apps.googleusercontent.com)',
                      '或粘贴 OAuth Client ID (...apps.googleusercontent.com)',
                    )}
                    value={clientId}
                    onChange={(e) => setClientId(e.target.value)}
                  />
                  <input
                    className="text-input"
                    type="password"
                    placeholder="Client Secret (GOCSPX-...)"
                    value={clientSecret}
                    onChange={(e) => setClientSecret(e.target.value)}
                  />
                  <button type="submit" className="btn-secondary">
                    {pick('Save OAuth Client', '保存 OAuth 客户端')}
                  </button>
                </form>
              </div>
            )}

            <div className="loop-list">
              {props.workspace.services.map((svc) => (
                <div key={svc.id} className="loop-card">
                  <div className="loop-card-top">
                    <div>
                      <strong>{isZh ? WORKSPACE_SERVICE_ZH[svc.id].name : svc.name}</strong>
                      <div className="loop-meta">
                        {isZh ? WORKSPACE_SERVICE_ZH[svc.id].description : svc.description}
                      </div>
                    </div>
                    <span
                      className={`conn-status-pill ${svc.connected ? 'is-connected' : 'is-disconnected'}`}
                    >
                      {svc.connected ? pick('Connected', '已连接') : pick('Not connected', '未连接')}
                    </span>
                  </div>

                  {svc.lastTestMessage && (
                    <div
                      className={`conn-test-note ${svc.lastTestOk ? 'test-ok' : 'test-err'}`}
                    >
                      {svc.lastTestMessage}
                    </div>
                  )}

                  <div className="row-actions">
                    <button
                      type="button"
                      className="btn-secondary"
                      disabled={!props.workspace.hasOAuthClient || props.workspace.oauthInProgress}
                      onClick={() => props.onConnectServices([svc.id])}
                    >
                      {svc.connected ? pick('Reconnect', '重新连接') : pick('Connect', '连接')}
                    </button>
                    {svc.connected && (
                      <>
                        <button
                          type="button"
                          className="btn-secondary"
                          onClick={() => props.onTestService(svc.id)}
                        >
                          {pick('Test', '测试')}
                        </button>
                        <button
                          type="button"
                          className="btn-ghost danger"
                          onClick={() => props.onDisconnect(svc.id)}
                        >
                          {pick('Disconnect', '断开')}
                        </button>
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </>
        )}

        {tab === 'plugins' && (
          <>
            <p className="hint-text">
              {isZh ? (
                <>
                  管理本地 Antigravity CLI（<code>agy plugin</code>）中已安装的插件。
                </>
              ) : (
                <>
                  Manage plugins installed in your local Antigravity CLI (<code>agy plugin</code>).
                </>
              )}
            </p>
            <form className="api-key-form" onSubmit={handleInstallPlugin}>
              <input
                className="text-input"
                placeholder={pick(
                  'Install plugin (e.g. plugin@marketplace)',
                  '安装插件（例如 plugin@marketplace）',
                )}
                value={installTarget}
                onChange={(e) => setInstallTarget(e.target.value)}
              />
              <button type="submit" className="btn-primary">
                {pick('Install', '安装')}
              </button>
            </form>

            <div className="row-actions">
              <button type="button" className="btn-secondary" onClick={props.onRefreshPlugins}>
                {pick('Refresh list', '刷新列表')}
              </button>
              {props.pluginsBusy && <span className="hint-text">{props.pluginsBusy}</span>}
            </div>

            <div className="loop-list">
              {props.cliPlugins.length === 0 ? (
                <p className="hint-text">
                  {pick('No Antigravity CLI plugins detected.', '未检测到 Antigravity CLI 插件。')}
                </p>
              ) : (
                props.cliPlugins.map((plg) => (
                  <div key={plg.name} className="loop-card">
                    <div className="loop-card-top">
                      <div>
                        <strong>{plg.name}</strong>
                        <div className="loop-meta">
                          {plg.version ? `v${plg.version}` : pick('local', '本地')} ·{' '}
                          {pick(`${plg.skillCount} skill(s)`, `${plg.skillCount} 个技能`)}
                          {plg.mcpCount > 0 ? ` · ${plg.mcpCount} MCP` : ''}
                          {plg.source ? ` · ${plg.source}` : ''}
                        </div>
                      </div>
                      <input
                        type="checkbox"
                        checked={plg.enabled}
                        onChange={(e) => props.onTogglePlugin(plg.name, e.target.checked)}
                        aria-label={pick(`Toggle ${plg.name}`, `切换 ${plg.name}`)}
                      />
                    </div>
                  </div>
                ))
              )}
            </div>
          </>
        )}
      </div>
    </aside>
  );
}
