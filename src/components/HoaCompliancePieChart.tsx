import React, { useMemo, useState } from 'react';

export interface ComplianceSliceInput {
  id: string;
  label: string;
  count: number;
  color: string;
}

interface HoaCompliancePieChartProps {
  slices: ComplianceSliceInput[];
  totalCount: number;
  upToDateCount: number;
  itemLabelSingular: string;
  itemLabelPlural: string;
  ariaLabel: string;
}

const CX = 110;
const CY = 110;
const OUTER_R = 96;
const INNER_R = 58;

function polarToCartesian(cx: number, cy: number, radius: number, angleRad: number) {
  return {
    x: cx + radius * Math.cos(angleRad),
    y: cy + radius * Math.sin(angleRad),
  };
}

function buildDonutSlicePath(startAngle: number, endAngle: number): string {
  const outerStart = polarToCartesian(CX, CY, OUTER_R, startAngle);
  const outerEnd = polarToCartesian(CX, CY, OUTER_R, endAngle);
  const innerEnd = polarToCartesian(CX, CY, INNER_R, endAngle);
  const innerStart = polarToCartesian(CX, CY, INNER_R, startAngle);
  const largeArcFlag = endAngle - startAngle > Math.PI ? 1 : 0;

  return [
    `M ${outerStart.x.toFixed(3)} ${outerStart.y.toFixed(3)}`,
    `A ${OUTER_R} ${OUTER_R} 0 ${largeArcFlag} 1 ${outerEnd.x.toFixed(3)} ${outerEnd.y.toFixed(3)}`,
    `L ${innerEnd.x.toFixed(3)} ${innerEnd.y.toFixed(3)}`,
    `A ${INNER_R} ${INNER_R} 0 ${largeArcFlag} 0 ${innerStart.x.toFixed(3)} ${innerStart.y.toFixed(3)}`,
    'Z',
  ].join(' ');
}

function formatPercent(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  return Number.isInteger(rounded) ? `${rounded}%` : `${rounded.toFixed(1)}%`;
}

export const HoaCompliancePieChart: React.FC<HoaCompliancePieChartProps> = ({
  slices: rawSlices,
  totalCount,
  upToDateCount,
  itemLabelSingular,
  itemLabelPlural,
  ariaLabel,
}) => {
  const [activeId, setActiveId] = useState<string | null>(null);

  const slices = useMemo(() => {
    let currentAngle = -Math.PI / 2;
    return rawSlices.map((item) => {
      const fraction = totalCount > 0 && item.count > 0 ? item.count / totalCount : 0;
      const startAngle = currentAngle;
      const endAngle = currentAngle + fraction * Math.PI * 2;
      currentAngle = endAngle;

      return {
        ...item,
        fraction,
        percentLabel: formatPercent(fraction * 100),
        startAngle,
        endAngle,
      };
    });
  }, [rawSlices, totalCount]);

  const drawableSlices = useMemo(() => slices.filter((s) => s.fraction > 0), [slices]);
  const activeSlice = useMemo(
    () => slices.find((s) => s.id === activeId) ?? null,
    [slices, activeId]
  );

  const upToDatePercentLabel = formatPercent(
    totalCount > 0 ? (upToDateCount / totalCount) * 100 : 0
  );

  const countWord = (n: number) => (n === 1 ? itemLabelSingular : itemLabelPlural);

  return (
    <div className="flex flex-col sm:flex-row items-center gap-6">
      {/* Gráfica de pastel (dona) */}
      <div className="relative w-44 h-44 shrink-0">
        <svg
          viewBox="0 0 220 220"
          role="img"
          aria-label={ariaLabel}
          className="w-full h-full overflow-visible"
        >
          {drawableSlices.length === 0 ? (
            <circle
              cx={CX}
              cy={CY}
              r={(OUTER_R + INNER_R) / 2}
              fill="none"
              stroke="#e2e8f0"
              strokeWidth={OUTER_R - INNER_R}
            />
          ) : drawableSlices.length === 1 || drawableSlices[0].fraction >= 0.9999 ? (
            <circle
              cx={CX}
              cy={CY}
              r={(OUTER_R + INNER_R) / 2}
              fill="none"
              stroke={drawableSlices[0].color}
              strokeWidth={OUTER_R - INNER_R}
              className="cursor-pointer transition-opacity duration-150"
              onMouseEnter={() => setActiveId(drawableSlices[0].id)}
              onMouseLeave={() => setActiveId(null)}
            >
              <title>
                {drawableSlices[0].label}: {drawableSlices[0].count}{' '}
                {countWord(drawableSlices[0].count)} ({drawableSlices[0].percentLabel})
              </title>
            </circle>
          ) : (
            drawableSlices.map((slice) => {
              const isActive = activeId === slice.id;
              const isDimmed = activeId !== null && !isActive;
              return (
                <path
                  key={slice.id}
                  d={buildDonutSlicePath(slice.startAngle, slice.endAngle)}
                  fill={slice.color}
                  stroke="#ffffff"
                  strokeWidth={2.5}
                  strokeLinejoin="round"
                  className="cursor-pointer transition-all duration-150"
                  style={{
                    opacity: isDimmed ? 0.38 : 1,
                    transform: isActive ? 'scale(1.035)' : 'scale(1)',
                    transformOrigin: `${CX}px ${CY}px`,
                  }}
                  onMouseEnter={() => setActiveId(slice.id)}
                  onMouseLeave={() => setActiveId(null)}
                >
                  <title>
                    {slice.label}: {slice.count} {countWord(slice.count)} ({slice.percentLabel})
                  </title>
                </path>
              );
            })
          )}
        </svg>

        {/* Lectura central interactiva */}
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-4 text-center">
          {activeSlice ? (
            <>
              <span className="text-[11px] font-medium text-slate-500 leading-tight line-clamp-2 max-w-[92px]">
                {activeSlice.label}
              </span>
              <span className="text-lg font-bold text-slate-900 font-mono tabular-nums mt-0.5 leading-none">
                {activeSlice.percentLabel}
              </span>
              <span className="text-[11px] font-mono tabular-nums text-slate-500 mt-1">
                {activeSlice.count} {countWord(activeSlice.count)}
              </span>
            </>
          ) : (
            <>
              <span className="text-xl font-bold text-slate-900 font-mono tabular-nums leading-none">
                {upToDatePercentLabel}
              </span>
              <span className="text-[11px] font-medium text-emerald-700 mt-1">al corriente</span>
              <span className="text-[11px] font-mono tabular-nums text-slate-500 mt-0.5">
                {upToDateCount} de {totalCount}
              </span>
            </>
          )}
        </div>
      </div>

      {/* Leyenda interactiva */}
      <div className="flex-1 w-full min-w-0 divide-y divide-slate-100 border-t border-b border-slate-100">
        {slices.map((slice) => {
          const isActive = activeId === slice.id;
          return (
            <div
              key={slice.id}
              tabIndex={0}
              onMouseEnter={() => setActiveId(slice.id)}
              onMouseLeave={() => setActiveId(null)}
              onFocus={() => setActiveId(slice.id)}
              onBlur={() => setActiveId(null)}
              className={`flex items-center justify-between gap-3 py-2.5 px-2 rounded-lg transition-colors cursor-default focus:outline-none focus-visible:bg-slate-50 ${
                isActive ? 'bg-slate-50' : ''
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <span
                  className="w-2.5 h-2.5 rounded-xs shrink-0"
                  style={{ backgroundColor: slice.color }}
                  aria-hidden="true"
                />
                <span
                  className={`text-sm truncate ${
                    isActive ? 'font-semibold text-slate-950' : 'font-medium text-slate-700'
                  }`}
                >
                  {slice.label}
                </span>
              </div>

              <div className="flex items-baseline gap-3 shrink-0 font-mono tabular-nums">
                <span className="text-sm font-semibold text-slate-900">
                  {slice.count}{' '}
                  <span className="text-xs font-normal font-sans text-slate-500">
                    {countWord(slice.count)}
                  </span>
                </span>
                <span className="text-xs text-slate-500 w-11 text-right">
                  {slice.percentLabel}
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
