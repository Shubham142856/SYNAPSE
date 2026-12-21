import React from 'react';
import { Activity } from 'lucide-react';
import type { TelemetryFrame, TelemetryHistoryPoint } from '../shared/types.ts';

interface NeuralActivityPanelProps {
  history: TelemetryHistoryPoint[];
  telemetry: TelemetryFrame | null;
}

const CHANNELS = [
  {
    key: 't4t5' as const,
    title: 'T4/T5',
    subtitle: '(Motion)',
    stroke: '#60A5FA',
    fill: 'rgba(96, 165, 250, 0.14)',
    textClass: 'text-[#8EC0FA]',
  },
  {
    key: 'looming' as const,
    title: 'LC4/LPLC2',
    subtitle: '(Looming)',
    stroke: '#E5A93C',
    fill: 'rgba(229, 169, 60, 0.14)',
    textClass: 'text-[#F0BF65]',
  },
  {
    key: 'cxHeading' as const,
    title: 'CX',
    subtitle: '(Heading)',
    stroke: '#94A3B8',
    fill: 'rgba(148, 163, 184, 0.12)',
    textClass: 'text-zinc-300',
  },
  {
    key: 'dnReadout' as const,
    title: 'DN',
    subtitle: '(Readout)',
    stroke: '#F87171',
    fill: 'rgba(248, 113, 113, 0.14)',
    textClass: 'text-rose-400',
  },
];

function buildSparkPath(
  points: TelemetryHistoryPoint[],
  key: 't4t5' | 'looming' | 'cxHeading' | 'dnReadout',
  w: number,
  h: number,
): { line: string; area: string } {
  if (points.length < 2) {
    return { line: '', area: '' };
  }
  const coords = points.map((p, idx) => {
    const x = (idx / (points.length - 1)) * w;
    const val = Math.max(0, Math.min(1, p[key]));
    const y = h - 4 - val * (h - 10);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  const line = coords.join(' ');
  const area = `0,${h} ${line} ${w},${h}`;
  return { line, area };
}

export const NeuralActivityPanel: React.FC<NeuralActivityPanelProps> = ({
  history,
  telemetry,
}) => {
  const latestMap = {
    t4t5: telemetry?.t4t5MotionActivity ?? 0,
    looming: telemetry?.loomingActivity ?? 0,
    cxHeading: telemetry?.cxHeadingActivity ?? 0,
    dnReadout: telemetry?.dnReadoutActivity ?? 0,
  };

  return (
    <div className="flex h-full flex-col rounded-lg border border-white/[0.08] bg-[#101624]/85 p-2.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.06),0_8px_24px_rgba(0,0,0,0.35)]">
      <div className="mb-2 flex items-center justify-between">
        <div className="flex items-center gap-1.5 text-[11px] font-semibold tracking-wide text-slate-100">
          <Activity className="h-3.5 w-3.5 text-sky-400 shrink-0" />
          <span>Circuit Activity</span>
          <span className="font-normal text-slate-400">(Real-Time)</span>
        </div>
        <span className="font-mono-tabular text-[10px] text-slate-400">
          4-Circuit Drosophila Readout
        </span>
      </div>

      <div className="grid flex-1 grid-cols-4 gap-2 min-h-0">
        {CHANNELS.map((ch) => {
          const { line, area } = buildSparkPath(history, ch.key, 120, 66);
          const curVal = latestMap[ch.key];
          return (
            <div
              key={ch.key}
              className="flex flex-col justify-between rounded-md border border-white/[0.07] bg-[#080C16]/90 p-1.5 min-w-0 shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]"
            >
              <div className="flex items-baseline justify-between gap-1">
                <div className="truncate leading-tight">
                  <div className={`text-[10px] font-semibold ${ch.textClass}`}>
                    {ch.title}
                  </div>
                  <div className="text-[9px] text-slate-500">{ch.subtitle}</div>
                </div>
                <span className="font-mono-tabular text-[10px] text-slate-100 shrink-0">
                  {curVal.toFixed(2)}
                </span>
              </div>

              <svg
                viewBox="0 0 120 66"
                preserveAspectRatio="none"
                className="mt-1 h-[62px] w-full"
              >
                <line x1="0" y1="22" x2="120" y2="22" stroke="rgba(148,163,184,0.12)" strokeDasharray="2 2" />
                <line x1="0" y1="44" x2="120" y2="44" stroke="rgba(148,163,184,0.12)" strokeDasharray="2 2" />
                {area && <polygon points={area} fill={ch.fill} />}
                {line && (
                  <polyline
                    fill="none"
                    stroke={ch.stroke}
                    strokeWidth="1.6"
                    strokeLinejoin="round"
                    points={line}
                  />
                )}
              </svg>
            </div>
          );
        })}
      </div>
    </div>
  );
};
