// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { AutomationCreateInput, AutomationJob, AutomationRun } from '@antigravity-space/shared';
import { AutomationsDashboard } from '../src/components/automations/AutomationsDashboard.js';
import { formatDateTime } from '../src/components/automations/formatters.js';

function makeJob(overrides: Partial<AutomationJob> = {}): AutomationJob {
  return {
    id: 'job-1',
    name: 'Morning Calendar Brief',
    description: 'Summarize events and goals.',
    runner: 'gemini',
    cron: '0 8 * * 1-5',
    timezone: 'Asia/Tokyo',
    prompt: 'Review calendar events for today.',
    enabled: false,
    reuseConversation: false,
    conversationId: null,
    model: '',
    announceAudio: false,
    createdAt: '2026-12-17T00:00:00.000Z',
    updatedAt: '2026-12-17T00:00:00.000Z',
    lastRunAt: '2026-12-17T08:00:00.000Z',
    lastStatus: 'ok',
    lastSummary: 'Three meetings today and no conflicts.',
    lastDurationMs: 2450,
    nextRunAt: null,
    nextRuns: [],
    ...overrides,
  };
}

function makeRun(overrides: Partial<AutomationRun> = {}): AutomationRun {
  return {
    id: 'run-1',
    jobId: 'job-1',
    trigger: 'manual',
    status: 'ok',
    startedAt: '2026-12-17T08:00:00.000Z',
    finishedAt: '2026-12-17T08:00:02.450Z',
    durationMs: 2450,
    model: 'gemini-4-neon-high',
    conversationId: null,
    output: 'Full transcript output for the morning brief.',
    error: null,
    ...overrides,
  };
}

describe('AutomationsDashboard', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve(
          new Response(
            JSON.stringify({
              ok: true,
              runs: [
                '2026-12-18T00:00:00.000Z',
                '2026-12-19T00:00:00.000Z',
                '2026-12-20T00:00:00.000Z',
              ],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
        ),
      ),
    );
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('opens a template from empty state and supports creating paused or enabled', () => {
    const created: AutomationCreateInput[] = [];
    const { rerender } = render(
      <AutomationsDashboard
        automations={[]}
        models={[{ value: 'gemini-4-neon-high', name: 'Gemini 4 Neon' }]}
        defaultTimezone="Asia/Tokyo"
        runsById={{}}
        runsLoading={false}
        onCreate={(input) => created.push(input)}
        onUpdate={vi.fn()}
        onToggle={vi.fn()}
        onRunNow={vi.fn()}
        onDelete={vi.fn()}
        onFetchRuns={vi.fn()}
      />,
    );

    expect(screen.getByText('No automations yet')).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Morning Calendar Brief/i }));

    expect(screen.getByDisplayValue('Morning Calendar Brief')).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Create (Paused)' }));
    expect(created).toHaveLength(1);
    expect(created[0]?.enabled).toBe(false);
    expect(created[0]?.cron).toBe('0 8 * * 1-5');

    // Create another one enabled immediately.
    fireEvent.click(screen.getByRole('button', { name: 'Create and enable' }));
    expect(created).toHaveLength(2);
    expect(created[1]?.enabled).toBe(true);

    // Selecting newly arrived job closes create view.
    const nextJob = makeJob({ id: 'job-new', name: 'Morning Calendar Brief', enabled: true });
    rerender(
      <AutomationsDashboard
        automations={[nextJob]}
        models={[]}
        defaultTimezone="Asia/Tokyo"
        runsById={{}}
        runsLoading={false}
        onCreate={vi.fn()}
        onUpdate={vi.fn()}
        onToggle={vi.fn()}
        onRunNow={vi.fn()}
        onDelete={vi.fn()}
        onFetchRuns={vi.fn()}
      />,
    );
    expect(screen.getByRole('tab', { name: 'Overview' })).not.toBeNull();
  });

  it('toggles switch, runs now, switches tabs, expands run transcript, and confirms inline delete', () => {
    const onToggle = vi.fn();
    const onRunNow = vi.fn();
    const onUpdate = vi.fn();
    const onDelete = vi.fn();
    const job = makeJob();

    render(
      <AutomationsDashboard
        automations={[job]}
        models={[{ value: 'gemini-4-neon-high', name: 'Gemini 4 Neon' }]}
        defaultTimezone="Asia/Tokyo"
        runsById={{ 'job-1': [makeRun()] }}
        runsLoading={false}
        onCreate={vi.fn()}
        onUpdate={onUpdate}
        onToggle={onToggle}
        onRunNow={onRunNow}
        onDelete={onDelete}
        onFetchRuns={vi.fn()}
      />,
    );

    const toggle = screen.getByRole('switch', { name: 'Enable automation' });
    expect(toggle.getAttribute('aria-checked')).toBe('false');
    fireEvent.click(toggle);
    expect(onToggle).toHaveBeenCalledWith('job-1', true);

    fireEvent.click(screen.getByRole('button', { name: 'Run now' }));
    expect(onRunNow).toHaveBeenCalledWith('job-1');

    // Edit instructions in Overview.
    const textarea = screen.getByLabelText('Instructions');
    fireEvent.change(textarea, { target: { value: 'Check calendar and highlight conflicts.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save instructions' }));
    expect(onUpdate).toHaveBeenCalledWith('job-1', {
      prompt: 'Check calendar and highlight conflicts.',
    });

    // Switch to Runs tab and expand the recorded run.
    fireEvent.click(screen.getByRole('tab', { name: /Runs/i }));
    const runsPanel = screen.getByRole('tabpanel');
    expect(within(runsPanel).queryByText(/Full transcript output/)).toBeNull();
    fireEvent.click(within(runsPanel).getByRole('button', { name: /Completed/i }));
    expect(within(runsPanel).getByText(/Full transcript output/)).not.toBeNull();

    // Switch to Settings tab and verify Copy sidecar.json button is present.
    fireEvent.click(screen.getByRole('tab', { name: 'Settings' }));
    expect(screen.getByRole('button', { name: 'Copy sidecar.json' })).not.toBeNull();

    // Inline delete requires explicit confirmation.
    fireEvent.click(screen.getByRole('button', { name: 'Delete automation' }));
    expect(onDelete).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Confirm delete' }));
    expect(onDelete).toHaveBeenCalledWith('job-1');

    // No legacy wording remains in rendered UI.
    expect(document.body.textContent?.toLowerCase()).not.toContain(['bibi', 'bobo'].join(''));

    // Date labels always use English weekday and month names in 24-hour time.
    const formatted = formatDateTime('2026-12-18T00:00:00.000Z', 'Asia/Shanghai');
    expect(formatted).toContain('Fri');
    expect(formatted).toContain('Dec');
    expect(formatted).toContain('08:00');
  });
});
