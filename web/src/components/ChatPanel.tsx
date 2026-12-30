import { useEffect, useMemo, useRef, useState } from 'react';
import { marked } from 'marked';
import DOMPurify from 'dompurify';
import type { ChatImageAttachment, TurnPhase } from '@antigravity-space/shared';
import { mergeDictatedText } from '../audio/voiceDictation.js';
import type { ChatMessage } from '../hooks/useCompanion.js';
import { useVoiceDictation } from '../hooks/useVoiceDictation.js';
import { useI18n } from '../i18n/index.js';
import { toWireChatImages } from '../utils/chatImages.js';
import {
  AttachImageButton,
  ChatImageThumbnails,
  StagedImageStrip,
  useStagedChatImages,
} from './space/ChatImageAttachments.js';
import { XIcon } from './space/Icons.js';
import { VoiceDictateControl } from './space/VoiceDictateControl.js';

export interface ChatPanelProps {
  readonly messages: readonly ChatMessage[];
  readonly phase: TurnPhase;
  readonly glassOpacity: number;
  readonly open: boolean;
  onSend(text: string, images?: readonly ChatImageAttachment[]): void;
  onStop(): void;
}

function renderSafeMarkdown(text: string): string {
  const html = marked.parse(text, { async: false, breaks: true }) as string;
  return DOMPurify.sanitize(html, { USE_PROFILES: { html: true } });
}

export function ChatTranscript({
  messages,
  glassOpacity,
}: {
  readonly messages: readonly ChatMessage[];
  readonly glassOpacity: number;
}) {
  const { pick } = useI18n();
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView?.({ behavior: 'smooth' });
  }, [messages]);

  const rendered = useMemo(
    () =>
      messages.map((m) => ({
        ...m,
        html: m.role === 'user' ? null : renderSafeMarkdown(m.text),
      })),
    [messages],
  );

  return (
    <div
      className="chat-transcript"
      style={{ backgroundColor: `rgba(11, 14, 30, ${glassOpacity.toFixed(2)})` }}
    >
      {rendered.length === 0 ? (
        <div className="chat-empty">
          <p className="chat-empty-title">
            {pick('Gemini Assistant (Silent)', 'Gemini 助手（静默）')}
          </p>
          <p className="chat-empty-sub">
            {pick(
              'Ask Gemini to plan your day, update goals, or inspect Google Workspace and code. Replies here stay silent and never trigger companion speech.',
              '让 Gemini 帮你规划日程、更新目标，或查看 Google Workspace 与代码。此处的回复保持静默，不会触发角色语音播报。',
            )}
          </p>
        </div>
      ) : (
        rendered.map((m) => (
          <article key={m.id} className={`msg msg-${m.role}`}>
            {m.role === 'loop' && (
              <div className="msg-loop-tag">
                {pick(`Automation: ${m.label}`, `自动化：${m.label}`)}
              </div>
            )}
            {m.images && m.images.length > 0 && <ChatImageThumbnails images={m.images} />}
            {m.html !== null ? (
              <div
                className="msg-markdown"
                dangerouslySetInnerHTML={{ __html: m.html }}
              />
            ) : m.text ? (
              <p className="msg-plain">{m.text}</p>
            ) : null}
          </article>
        ))
      )}
      <div ref={endRef} />
    </div>
  );
}

export function ComposerBar({
  phase,
  glassOpacity,
  shortcutEnabled = false,
  recentContext,
  onSend,
  onStop,
}: {
  readonly phase: TurnPhase;
  readonly glassOpacity: number;
  readonly shortcutEnabled?: boolean;
  readonly recentContext?: string;
  onSend(text: string, images?: readonly ChatImageAttachment[]): void;
  onStop(): void;
}) {
  const { lang, t, pick } = useI18n();
  const [draft, setDraft] = useState('');
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const draftRef = useRef('');
  draftRef.current = draft;
  const busy = phase === 'thinking' || phase === 'speaking';
  const imageStage = useStagedChatImages({
    globalPasteEnabled: shortcutEnabled,
    focusRef: textareaRef,
  });

  const dictation = useVoiceDictation({
    channel: 'gemini',
    shortcutEnabled,
    lang,
    getExistingDraft: () => draftRef.current,
    getRecentContext: () => recentContext ?? '',
    onTranscript: (text) => {
      setDraft((prev) => mergeDictatedText(prev, text));
      window.requestAnimationFrame(() => {
        const el = textareaRef.current;
        if (el) {
          el.focus();
          const len = el.value.length;
          el.setSelectionRange?.(len, len);
        }
      });
    },
  });

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    if (!draft) {
      el.style.height = '';
      el.style.overflowY = 'hidden';
      return;
    }
    el.style.height = 'auto';
    const nextHeight = Math.min(120, el.scrollHeight);
    el.style.height = `${nextHeight}px`;
    el.style.overflowY = el.scrollHeight > 120 ? 'auto' : 'hidden';
  }, [draft]);

  const submit = () => {
    const clean = draft.trim();
    const hasImages = imageStage.stagedImages.length > 0;
    if (clean.length === 0 && !hasImages) return;
    if (dictation.status !== 'idle') {
      dictation.cancel();
    }
    const wireImages = hasImages ? toWireChatImages(imageStage.stagedImages) : undefined;
    onSend(clean, wireImages);
    setDraft('');
    imageStage.clearImages();
  };

  return (
    <div
      className={imageStage.dragOver ? 'composer-wrap is-image-drag-over' : 'composer-wrap'}
      data-chat-image-drop="true"
      onDragOver={imageStage.handleDragOver}
      onDragLeave={imageStage.handleDragLeave}
      onDrop={imageStage.handleDrop}
    >
      {dictation.error && (
        <div className="voice-dictate-error voice-dictate-error--composer" role="alert">
          <span>{dictation.error}</span>
          <button
            type="button"
            className="voice-dictate-error-close"
            aria-label={pick('Dismiss voice error', '关闭语音错误提示')}
            onClick={dictation.clearError}
          >
            <XIcon size={12} />
          </button>
        </div>
      )}
      <StagedImageStrip
        variant="composer"
        images={imageStage.stagedImages}
        error={imageStage.error}
        onRemove={imageStage.removeImage}
        onDismissError={imageStage.dismissError}
      />
      <div
        className="composer-bar"
        style={{
          backgroundColor: `rgba(13, 17, 36, ${Math.min(0.92, glassOpacity + 0.14).toFixed(2)})`,
        }}
      >
        <textarea
          ref={textareaRef}
          className="composer-input"
          rows={1}
          value={draft}
          placeholder={
            dictation.status === 'recording'
              ? pick('Listening... speak naturally', '正在聆听...请自然说话')
              : dictation.status === 'transcribing'
                ? pick('Organizing your voice text...', '正在整理语音文本...')
                : pick(
                    'Message Gemini (Ctrl+V images)...',
                    '向 Gemini 发消息（可 Ctrl+V 贴图）...',
                  )
          }
          onChange={(e) => setDraft(e.target.value)}
          onPaste={imageStage.handlePaste}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              submit();
            }
          }}
        />
        <AttachImageButton
          variant="composer"
          disabled={dictation.status !== 'idle'}
          count={imageStage.stagedImages.length}
          onFilesSelected={(files) => void imageStage.addFiles(files)}
        />
        <VoiceDictateControl
          status={dictation.status}
          elapsedSec={dictation.elapsedSec}
          level={dictation.level}
          variant="composer"
          onToggle={dictation.toggle}
          onCancel={dictation.cancel}
        />
        {busy && (
          <button type="button" className="btn-stop" onClick={onStop}>
            {t('common.stop')}
          </button>
        )}
        <button
          type="button"
          className="btn-send"
          onClick={submit}
          disabled={
            (draft.trim().length === 0 && imageStage.stagedImages.length === 0) ||
            dictation.status !== 'idle'
          }
        >
          {t('common.send')}
        </button>
      </div>
    </div>
  );
}
