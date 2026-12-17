import {
  isSafeHttpUrl,
  type NewsHeadline,
  type NewsLink,
  type SpaceMutation,
} from '@daily-space/core/browser';
import { useState, type FormEvent, type ReactElement } from 'react';
import { formatRelativeTime } from '../../utils/format';
import {
  AlertTriangleIcon,
  ExternalLinkIcon,
  NewspaperIcon,
  PlusIcon,
  RefreshIcon,
  TrashIcon,
} from './Icons';

export interface NewsCardProps {
  readonly links: readonly NewsLink[];
  readonly headlines: readonly NewsHeadline[];
  readonly loading: boolean;
  readonly notice: string | null;
  readonly onOpenLink: (url: string) => Promise<void>;
  readonly onRefresh: (force: boolean) => Promise<void>;
  readonly onMutate: (mutation: SpaceMutation) => Promise<boolean>;
}

const MAX_VISIBLE_HEADLINES = 12;

export function NewsCard({
  links,
  headlines,
  loading,
  notice,
  onOpenLink,
  onRefresh,
  onMutate,
}: NewsCardProps): ReactElement {
  const [managing, setManaging] = useState(false);
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [rssUrl, setRssUrl] = useState('');
  const [category, setCategory] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleAddLink = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (submitting) {
      return;
    }
    const trimmedName = name.trim();
    const trimmedUrl = url.trim();
    const trimmedRss = rssUrl.trim();
    const trimmedCategory = category.trim();

    if (trimmedName.length === 0) {
      setFormError('Enter an outlet name.');
      return;
    }
    if (!isSafeHttpUrl(trimmedUrl)) {
      setFormError('Enter a valid http:// or https:// URL.');
      return;
    }
    if (trimmedRss.length > 0 && !isSafeHttpUrl(trimmedRss)) {
      setFormError('RSS URL must start with http:// or https://.');
      return;
    }

    setSubmitting(true);
    setFormError(null);
    try {
      const ok = await onMutate({
        kind: 'add_news_link',
        link: {
          name: trimmedName,
          url: trimmedUrl,
          rssUrl: trimmedRss.length > 0 ? trimmedRss : null,
          category: trimmedCategory.length > 0 ? trimmedCategory : 'General',
        },
      });
      if (ok) {
        setName('');
        setUrl('');
        setRssUrl('');
        setCategory('');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteLink = (linkId: string): void => {
    void onMutate({ kind: 'delete_news_link', linkId });
  };

  const visibleHeadlines = headlines.slice(0, MAX_VISIBLE_HEADLINES);
  const hasFeeds = links.some((link) => link.rssUrl !== null);

  return (
    <section className="ds-card ds-card--news" aria-label="News and media">
      <div className="ds-card-head">
        <div className="ds-card-title-group">
          <NewspaperIcon size={16} className="ds-card-icon" />
          <h2 className="ds-card-title">News &amp; Media</h2>
        </div>
        <div className="ds-card-actions">
          <button
            type="button"
            className={managing ? 'ds-btn ds-btn--ghost ds-btn--sm is-active' : 'ds-btn ds-btn--ghost ds-btn--sm'}
            aria-expanded={managing}
            onClick={() => {
              setManaging((prev) => !prev);
              setFormError(null);
            }}
          >
            {managing ? 'Done' : 'Manage links'}
          </button>
          <button
            type="button"
            className="ds-icon-btn"
            onClick={() => void onRefresh(true)}
            disabled={loading}
            aria-label="Refresh headlines"
            title="Refresh headlines"
          >
            <RefreshIcon size={15} className={loading ? 'ds-spin' : undefined} />
          </button>
        </div>
      </div>

      {links.length > 0 ? (
        <ul className="ds-news-chips" aria-label="News media shortcuts">
          {links.map((link) => (
            <li key={link.id}>
              <button
                type="button"
                className="ds-news-chip"
                onClick={() => void onOpenLink(link.url)}
              >
                <span className="ds-news-chip-name">{link.name}</span>
                {link.category.trim().length > 0 && (
                  <span className="ds-news-chip-cat">{link.category}</span>
                )}
                <ExternalLinkIcon size={12} className="ds-news-chip-ext" />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="ds-muted-copy">No news links yet. Use Manage links to add your outlets.</p>
      )}

      {managing && (
        <div className="ds-news-manage">
          <form className="ds-news-form" noValidate onSubmit={(e) => void handleAddLink(e)}>
            <div className="ds-news-form-grid">
              <div className="ds-field">
                <label htmlFor="ds-news-name" className="ds-label">
                  Name
                </label>
                <input
                  id="ds-news-name"
                  type="text"
                  className="ds-input"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="The Verge"
                  disabled={submitting}
                />
              </div>
              <div className="ds-field">
                <label htmlFor="ds-news-category" className="ds-label">
                  Category
                </label>
                <input
                  id="ds-news-category"
                  type="text"
                  className="ds-input"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  placeholder="Tech"
                  disabled={submitting}
                />
              </div>
              <div className="ds-field">
                <label htmlFor="ds-news-url" className="ds-label">
                  URL
                </label>
                <input
                  id="ds-news-url"
                  type="url"
                  className="ds-input"
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  placeholder="https://example.com"
                  disabled={submitting}
                />
              </div>
              <div className="ds-field">
                <label htmlFor="ds-news-rss" className="ds-label">
                  RSS URL (optional)
                </label>
                <input
                  id="ds-news-rss"
                  type="url"
                  className="ds-input"
                  value={rssUrl}
                  onChange={(e) => setRssUrl(e.target.value)}
                  placeholder="https://example.com/rss.xml"
                  disabled={submitting}
                />
              </div>
            </div>
            {formError && (
              <p className="ds-inline-error" role="alert">
                {formError}
              </p>
            )}
            <div className="ds-news-form-foot">
              <button
                type="submit"
                className="ds-btn ds-btn--primary ds-btn--sm"
                disabled={submitting}
              >
                <PlusIcon size={14} />
                <span>Add link</span>
              </button>
            </div>
          </form>

          {links.length > 0 && (
            <ul className="ds-manage-list" aria-label="Saved news links">
              {links.map((link) => (
                <li key={link.id} className="ds-manage-row">
                  <div className="ds-manage-info">
                    <span className="ds-manage-name">{link.name}</span>
                    {link.rssUrl && <span className="ds-pill ds-pill--subtle">RSS</span>}
                    <span className="ds-manage-url">{link.url}</span>
                  </div>
                  <button
                    type="button"
                    className="ds-icon-btn ds-icon-btn--danger ds-icon-btn--sm"
                    onClick={() => handleDeleteLink(link.id)}
                    aria-label={`Remove ${link.name}`}
                    title={`Remove ${link.name}`}
                  >
                    <TrashIcon size={14} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {notice && (
        <p className="ds-notice ds-notice--warning" role="status">
          <AlertTriangleIcon size={14} />
          <span>{notice}</span>
        </p>
      )}

      {visibleHeadlines.length > 0 ? (
        <ul className="ds-headline-list" aria-label="Recent headlines">
          {visibleHeadlines.map((headline) => {
            const rel = formatRelativeTime(headline.publishedAt);
            return (
              <li key={headline.id} className="ds-headline-item">
                <button
                  type="button"
                  className="ds-headline-btn"
                  onClick={() => void onOpenLink(headline.url)}
                >
                  <span className="ds-headline-content">
                    <span className="ds-headline-title">{headline.title}</span>
                    <span className="ds-headline-meta">
                      <span>{headline.sourceName}</span>
                      {rel && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{rel}</span>
                        </>
                      )}
                    </span>
                  </span>
                  <ExternalLinkIcon size={13} className="ds-headline-ext" />
                </button>
              </li>
            );
          })}
        </ul>
      ) : loading ? (
        <p className="ds-muted-copy ds-headlines-empty">Fetching headlines…</p>
      ) : hasFeeds ? (
        <p className="ds-muted-copy ds-headlines-empty">
          No headlines loaded yet. Refresh to pull latest RSS items.
        </p>
      ) : null}
    </section>
  );
}
