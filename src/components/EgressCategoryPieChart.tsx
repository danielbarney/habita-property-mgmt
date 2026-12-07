import React, { useMemo, useState } from 'react';
import { formatExpenseCategory } from '../lib/esLabels';

interface EgressCategoryPieChartProps {
  categories: [string, number][];
  totalEgress: number;
  accentColor?: string;
  formatCurrency: (amount: number) => string;
  hideHeader?: boolean;
  compact?: boolean;
}

const DEFAULT_SLICE_PALETTE = [
  '#0f766e',
  '#0284c7',
  '#d97706',
  '#4f46e5',
  '#059669',
  '#e11d48',
  '#7c3aed',
  '#475569',
];

const CX = 110;
const CY = 110;
const OUTER_R = 96;
const INNER_R = 56;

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

export const EgressCategoryPieChart: React.FC<EgressCategoryPieChartProps> = ({
  categories,
  totalEgress,
  accentColor,
  formatCurrency,
  hideHeader = false,
  compact = false,
}) => {
  const [activeCategory, setActiveCategory] = useState<string | null>(null);

  const palette = useMemo(() => {
    const cleanAccent = (accentColor || '').trim();
    if (!/^#[0-9a-fA-F]{6}$/.test(cleanAccent)) {
      return DEFAULT_SLICE_PALETTE;
    }
    const lowerAccent = cleanAccent.toLowerCase();
    return [
      cleanAccent,
      ...DEFAULT_SLICE_PALETTE.filter((c) => c.toLowerCase() !== lowerAccent),
    ];
  }, [accentColor]);

  const slices = useMemo(() => {
    const positive = categories.filter(([, amount]) => amount > 0);
    const denom = totalEgress > 0 ? totalEgress : positive.reduce((s, [, a]) => s + a, 0);
    let currentAngle = -Math.PI / 2;

    return categories.map(([category, amount], index) => {
      const fraction = denom > 0 && amount > 0 ? amount / denom : 0;
      const startAngle = currentAngle;
      const endAngle = currentAngle + fraction * Math.PI * 2;
      currentAngle = endAngle;

      return {
        category,
        label: formatExpenseCategory(category),
        amount,
        fraction,
        percent: Math.round(fraction * 1000) / 10,
        color: palette[index % palette.length],
        startAngle,
        endAngle,
      };
    });
  }, [categories, totalEgress, palette]);

  const activeSlice = useMemo(
    () => slices.find((s) => s.category === activeCategory) ?? null,
    [slices, activeCategory]
  );

  const drawableSlices = slices.filter((s) => s.fraction > 0);

  return (
    <div className={hideHeader ? '' : 'pt-2 space-y-4'}>
      {!hideHeader && (
        <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-1">
          <h4 className="text-sm font-semibold text-slate-900">
            Distribución de egresos por categoría
          </h4>
          <span className="text-xs text-slate-500">
            Pasa el cursor sobre una sección o categoría para ver el detalle
          </span>
        </div>
      )}

      <div
        className={
          compact
            ? 'flex flex-col sm:flex-row items-center gap-6'
            : 'grid grid-cols-1 md:grid-cols-12 gap-8 items-center'
        }
      >
        {/* Gráfica de pastel (dona) */}
        <div
          className={
            compact
              ? 'flex flex-col items-center justify-center shrink-0'
              : 'md:col-span-5 flex flex-col items-center justify-center'
          }
        >
          <div className={compact ? 'relative w-44 h-44' : 'relative w-56 h-56'}>
            <svg
              viewBox="0 0 220 220"
              role="img"
              aria-label="Gráfica de pastel de distribución de egresos por categoría"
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
                  onMouseEnter={() => setActiveCategory(drawableSlices[0].category)}
                  onMouseLeave={() => setActiveCategory(null)}
                >
                  <title>
                    {drawableSlices[0].label}: {formatCurrency(drawableSlices[0].amount)} (100%)
                  </title>
                </circle>
              ) : (
                drawableSlices.map((slice) => {
                  const isActive = activeCategory === slice.category;
                  const isDimmed = activeCategory !== null && !isActive;
                  return (
                    <path
                      key={slice.category}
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
                      onMouseEnter={() => setActiveCategory(slice.category)}
                      onMouseLeave={() => setActiveCategory(null)}
                    >
                      <title>
                        {slice.label}: {formatCurrency(slice.amount)} ({slice.percent}%)
                      </title>
                    </path>
                  );
                })
              )}
            </svg>

            {/* Lectura central interactiva */}
            <div
              className={`pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center ${
                compact ? 'px-4' : 'px-6'
              }`}
            >
              {activeSlice ? (
                <>
                  <span
                    className={`text-[11px] font-medium text-slate-500 leading-tight line-clamp-2 ${
                      compact ? 'max-w-[88px]' : 'max-w-[104px]'
                    }`}
                  >
                    {activeSlice.label}
                  </span>
                  <span className="text-base font-bold text-slate-900 font-mono tabular-nums mt-0.5">
                    {activeSlice.percent}%
                  </span>
                  <span className="text-[11px] font-mono tabular-nums text-slate-600">
                    {formatCurrency(activeSlice.amount)}
                  </span>
                </>
              ) : (
                <>
                  <span className="text-[11px] font-medium text-slate-500">Total egresos</span>
                  <span className="text-sm font-bold text-slate-900 font-mono tabular-nums mt-0.5">
                    {formatCurrency(totalEgress)}
                  </span>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Leyenda interactiva alineada con cifras tabulares */}
        <div
          className={`${
            compact ? 'flex-1 w-full min-w-0' : 'md:col-span-7'
          } divide-y divide-slate-100 border-t border-b border-slate-100`}
        >
          {slices.map((slice) => {
            const isActive = activeCategory === slice.category;
            return (
              <div
                key={slice.category}
                tabIndex={0}
                onMouseEnter={() => setActiveCategory(slice.category)}
                onMouseLeave={() => setActiveCategory(null)}
                onFocus={() => setActiveCategory(slice.category)}
                onBlur={() => setActiveCategory(null)}
                className={`flex items-center justify-between gap-3 rounded-lg transition-colors cursor-default focus:outline-none focus-visible:bg-slate-50 ${
                  compact ? 'py-2 px-2' : 'py-3 px-2.5'
                } ${isActive ? 'bg-slate-50' : ''}`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    className={`${compact ? 'w-2.5 h-2.5' : 'w-3 h-3'} rounded-xs shrink-0`}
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
                    {formatCurrency(slice.amount)}
                  </span>
                  <span className="text-xs text-slate-500 w-11 text-right">
                    {slice.percent}%
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
