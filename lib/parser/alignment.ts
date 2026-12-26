import { StructuredTrace, Phase, PhaseType } from "./types";

/**
 * Aligned row: one entry per trace, null if that trace has no matching phase.
 * This powers the side-by-side comparison view.
 */
export interface AlignedRow {
  type: PhaseType;
  label: string;
  phases: (Phase | null)[];
}

/**
 * Align phases across multiple traces by phase type.
 *
 * Strategy: build a merged ordering of phase types that preserves
 * each trace's original sequence as much as possible, then slot
 * each trace's phases into the merged order.
 */
export function alignTraces(traces: StructuredTrace[]): AlignedRow[] {
  if (traces.length === 0) return [];
  if (traces.length === 1) {
    return traces[0].phases.map((p) => ({
      type: p.type,
      label: p.label,
      phases: [p],
    }));
  }

  // Build merged phase type order using all traces
  const mergedOrder = buildMergedOrder(traces.map((t) => t.phases));

  // Slot each trace's phases into the merged order
  const rows: AlignedRow[] = mergedOrder.map((entry) => ({
    type: entry.type,
    label: entry.label,
    phases: new Array(traces.length).fill(null),
  }));

  for (let ti = 0; ti < traces.length; ti++) {
    const phases = traces[ti].phases;
    const available = rows.length;
    let cursor = 0;

    for (const phase of phases) {
      // Find the next matching row at or after cursor
      let found = false;
      for (let ri = cursor; ri < available; ri++) {
        if (rows[ri].type === phase.type) {
          rows[ri].phases[ti] = phase;
          cursor = ri + 1;
          found = true;
          break;
        }
      }
      // If no match found, append a new row
      if (!found) {
        rows.push({
          type: phase.type,
          label: phase.label,
          phases: traces.map((_, i) => (i === ti ? phase : null)),
        });
      }
    }
  }

  return rows;
}

interface OrderEntry {
  type: PhaseType;
  label: string;
}

function buildMergedOrder(phaseLists: Phase[][]): OrderEntry[] {
  const result: OrderEntry[] = [];
  for (let i = 0; phaseLists.some((phases) => i < phases.length); i++) {
    for (const phases of phaseLists) {
      const phase = phases[i];
      if (!phase) continue;

      // Only the last round of rows can suppress a duplicate.
      if (phase.type === "backtrack" ||
          !result.slice(-phaseLists.length).some((row) => row.type === phase.type)) {
        result.push({ type: phase.type, label: phase.label });
      }
    }
  }

  return result;
}

/**
 * Compute a simple divergence score between two traces.
 * Higher score = more different reasoning approaches.
 */
export function divergenceScore(a: StructuredTrace, b: StructuredTrace): number {
  let score = 0;

  // Phase count difference
  score += Math.abs(a.phases.length - b.phases.length) * 10;

  // Phase type distribution difference
  const aTypes = phaseTypeDistribution(a);
  const bTypes = phaseTypeDistribution(b);
  const allTypes = new Set([...Object.keys(aTypes), ...Object.keys(bTypes)]);
  for (const type of allTypes) {
    score += Math.abs((aTypes[type] || 0) - (bTypes[type] || 0)) * 20;
  }

  // Backtrack count difference (weighted heavily)
  const aBacktracks = a.phases.filter((p) => p.type === "backtrack").length;
  const bBacktracks = b.phases.filter((p) => p.type === "backtrack").length;
  score += Math.abs(aBacktracks - bBacktracks) * 30;

  // Token distribution difference
  const aTokenRatio = a.totalTokens > 0 ? tokenRatio(a) : {};
  const bTokenRatio = b.totalTokens > 0 ? tokenRatio(b) : {};
  for (const type of allTypes) {
    score +=
      Math.abs((aTokenRatio[type] || 0) - (bTokenRatio[type] || 0)) * 50;
  }

  return Math.round(score);
}

function phaseTypeDistribution(
  trace: StructuredTrace
): Record<string, number> {
  const dist: Record<string, number> = {};
  for (const p of trace.phases) {
    dist[p.type] = (dist[p.type] || 0) + 1;
  }
  // Normalize
  const total = trace.phases.length || 1;
  for (const k of Object.keys(dist)) {
    dist[k] /= total;
  }
  return dist;
}

function tokenRatio(trace: StructuredTrace): Record<string, number> {
  const dist: Record<string, number> = {};
  for (const p of trace.phases) {
    dist[p.type] = (dist[p.type] || 0) + p.tokenCount;
  }
  const total = trace.totalTokens || 1;
  for (const k of Object.keys(dist)) {
    dist[k] /= total;
  }
  return dist;
}
