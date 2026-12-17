import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SpaceStore } from '../dist/index.js';

const ITERATIONS = 50;
const P95_BUDGET_MS = 25;

function percentile(sorted, p) {
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[index] ?? 0;
}

const tempDir = await mkdtemp(join(tmpdir(), 'daily-space-perf-'));
try {
  const store = new SpaceStore(tempDir);
  const samplesMs = [];

  for (let i = 0; i < ITERATIONS; i += 1) {
    const start = process.hrtime.bigint();
    await store.mutate(
      {
        kind: 'upsert_goal',
        date: '2026-12-17',
        goal: {
          id: `perf_goal_${i}`,
          title: `Perf goal ${i}`,
          priority: i % 3 === 0 ? 'high' : 'medium',
          notes: `Iteration ${i}`,
        },
      },
      '2026-12-17T02:00:00.000Z',
    );
    const elapsedMs = Number(process.hrtime.bigint() - start) / 1_000_000;
    samplesMs.push(elapsedMs);
  }

  const persisted = await new SpaceStore(tempDir).readStateReadOnly();
  const persistedCount = persisted.days['2026-12-17']?.goals.length ?? 0;
  if (persistedCount !== ITERATIONS) {
    console.error(`Expected ${ITERATIONS} persisted goals, found ${persistedCount}`);
    process.exitCode = 1;
  }

  const info = await stat(store.statePath);
  const sorted = [...samplesMs].sort((a, b) => a - b);
  const p50 = percentile(sorted, 50);
  const p95 = percentile(sorted, 95);
  const max = sorted[sorted.length - 1] ?? 0;
  const mean = samplesMs.reduce((sum, value) => sum + value, 0) / samplesMs.length;

  console.log(
    JSON.stringify({
      iterations: ITERATIONS,
      persistedCount,
      finalBytes: info.size,
      p50Ms: Number(p50.toFixed(3)),
      p95Ms: Number(p95.toFixed(3)),
      maxMs: Number(max.toFixed(3)),
      meanMs: Number(mean.toFixed(3)),
      budgetP95Ms: P95_BUDGET_MS,
      pass: p95 <= P95_BUDGET_MS && persistedCount === ITERATIONS,
    }),
  );

  if (p95 > P95_BUDGET_MS) {
    console.error(`FAIL: p95 ${p95.toFixed(3)} ms exceeded budget ${P95_BUDGET_MS} ms`);
    process.exitCode = 1;
  }
} finally {
  await rm(tempDir, { recursive: true, force: true });
}
