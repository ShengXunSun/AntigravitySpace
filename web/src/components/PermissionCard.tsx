import type { PermissionRequest } from '@antigravity-space/shared';
import { useI18n } from '../i18n/index.js';

export interface PermissionCardProps {
  readonly request: PermissionRequest;
  readonly channelLabel?: string;
  onSelect(optionId: string): void;
}

const PERMISSION_OPTION_ZH: Readonly<Record<string, string>> = {
  'allow once': '仅本次允许',
  'allow always': '始终允许',
  'allow for session': '本次会话允许',
  allow: '允许',
  deny: '拒绝',
  'reject once': '本次拒绝',
  'reject always': '始终拒绝',
  cancel: '取消',
};

function localizePermissionOptionName(name: string, isZh: boolean): string {
  if (!isZh) return name;
  return PERMISSION_OPTION_ZH[name.trim().toLowerCase()] ?? name;
}

export function PermissionCard({ request, channelLabel, onSelect }: PermissionCardProps) {
  const { isZh, t, pick } = useI18n();
  const source =
    channelLabel ??
    (request.channel === 'companion'
      ? t('nav.character')
      : request.channel === 'gemini'
        ? 'Gemini'
        : undefined);
  return (
    <div className="permission-card" role="alertdialog" aria-label={request.title}>
      <div className="permission-header">
        <span className="permission-badge">
          {source
            ? pick(`${source} · Approval Needed`, `${source} · 需要批准`)
            : pick('Approval Needed', '需要批准')}
        </span>
        <strong>{request.title}</strong>
      </div>
      <p className="permission-desc">{request.description}</p>
      <div className="permission-actions">
        {request.options.map((opt) => {
          const isDeny = (opt.kind ?? '').includes('reject') || /deny|cancel/i.test(opt.name);
          return (
            <button
              key={opt.optionId}
              type="button"
              className={isDeny ? 'btn-secondary' : 'btn-primary'}
              onClick={() => onSelect(opt.optionId)}
            >
              {localizePermissionOptionName(opt.name, isZh)}
            </button>
          );
        })}
      </div>
    </div>
  );
}
