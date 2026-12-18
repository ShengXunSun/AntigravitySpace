import { describeCron, type AutomationJob } from '@antigravity-space/shared';
import { PlusIcon, XIcon } from '../space/Icons.js';
import { formatRelativeTime, getJobVisualStatus } from './formatters.js';

export type AutomationFilter = 'all' | 'active' | 'paused';

export interface AutomationListProps {
  readonly jobs: readonly AutomationJob[];
  readonly selectedId: string | null;
  readonly creating: boolean;
  readonly search: string;
  readonly filter: AutomationFilter;
  readonly onSearchChange: (value: string) => void;
  readonly onFilterChange: (value: AutomationFilter) => void;
  readonly onSelect: (id: string) => void;
  readonly onStartCreate: () => void;
}

function SearchIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.5-3.5" />
    </svg>
  );
}

export function AutomationList({
  jobs,
  selectedId,
  creating,
  search,
  filter,
  onSearchChange,
  onFilterChange,
  onSelect,
  onStartCreate,
}: AutomationListProps) {
  const activeCount = jobs.filter((j) => j.enabled).length;
  const pausedCount = jobs.length - activeCount;

  const query = search.trim().toLowerCase();
  const filtered = jobs.filter((job) => {
    if (filter === 'active' && !job.enabled) return false;
    if (filter === 'paused' && job.enabled) return false;
    if (!query) return true;
    return (
      job.name.toLowerCase().includes(query) ||
      job.description.toLowerCase().includes(query) ||
      job.prompt.toLowerCase().includes(query)
    );
  });

  const filters: readonly { readonly id: AutomationFilter; readonly label: string; readonly count: number }[] = [
    { id: 'all', label: 'All', count: jobs.length },
    { id: 'active', label: 'Active', count: activeCount },
    { id: 'paused', label: 'Paused', count: pausedCount },
  ];

  return (
    <aside className="auto-sidebar" aria-label="Automations list">
      <div className="auto-sidebar-top">
        <button
          type="button"
          className={`ds-btn ds-btn--primary ds-btn--sm auto-new-btn ${creating ? 'is-active' : ''}`}
          onClick={onStartCreate}
        >
          <PlusIcon size={14} />
          New automation
        </button>

        <div className="auto-search-wrap">
          <span className="auto-search-icon">
            <SearchIcon />
          </span>
          <input
            type="search"
            className="ds-input auto-search-input"
            value={search}
            placeholder="Search automations..."
            aria-label="Search automations"
            onChange={(e) => onSearchChange(e.target.value)}
          />
          {search.length > 0 && (
            <button
              type="button"
              className="auto-search-clear"
              aria-label="Clear search"
              onClick={() => onSearchChange('')}
            >
              <XIcon size={12} />
            </button>
          )}
        </div>

        <div className="auto-filter-row" role="group" aria-label="Filter automations">
          {filters.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`auto-filter-pill ${filter === item.id ? 'is-active' : ''}`}
              aria-pressed={filter === item.id}
              onClick={() => onFilterChange(item.id)}
            >
              <span>{item.label}</span>
              <span className="auto-filter-count ds-tabular">{item.count}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="auto-list-scroll">
        {filtered.length === 0 ? (
          <div className="auto-list-empty">No automations match your filter.</div>
        ) : (
          filtered.map((job) => {
            const status = getJobVisualStatus(job);
            const isSelected = !creating && job.id === selectedId;
            return (
              <button
                key={job.id}
                type="button"
                className={`auto-list-item ${isSelected ? 'is-selected' : ''}`}
                aria-current={isSelected ? 'true' : undefined}
                onClick={() => onSelect(job.id)}
              >
                <div className="auto-list-item-top">
                  <span
                    className={`auto-dot auto-dot--${status.tone}`}
                    title={status.label}
                    aria-hidden="true"
                  />
                  <span className="auto-list-item-name">{job.name}</span>
                  <span className="auto-list-item-time ds-tabular">
                    {job.lastStatus === 'running'
                      ? 'Now'
                      : job.lastRunAt
                        ? formatRelativeTime(job.lastRunAt)
                        : 'New'}
                  </span>
                </div>
                <div className="auto-list-item-sub">
                  <span className="auto-runner-tag">
                    {job.runner === 'character' ? 'Character' : 'Gemini'}
                  </span>
                  {' · '}
                  {describeCron(job.cron)}
                </div>
              </button>
            );
          })
        )}
      </div>
    </aside>
  );
}
