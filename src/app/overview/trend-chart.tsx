type TrendPoint = {
  date: string;
  label: string;
  attempts: number;
  reviewed: number;
};

const WIDTH = 720;
const HEIGHT = 260;
const PAD = { top: 28, right: 16, bottom: 40, left: 40 };
const TICK_COUNT = 4;

/** 手写 SVG 柱状图：带坐标轴、网格线与数值标签，不引入图表库。 */
export function TrendChart({ data }: { data: TrendPoint[] }) {
  if (data.length === 0) {
    return (
      <p className="rounded-control border border-dashed border-line-strong px-3 py-6 text-center text-body app-subtle">
        最近还没有作答或复习记录。
      </p>
    );
  }

  const maxValue = Math.max(1, ...data.flatMap((day) => [day.attempts, day.reviewed]));
  const step = Math.max(1, Math.ceil(maxValue / TICK_COUNT));
  const niceMax = step * TICK_COUNT;

  const plotWidth = WIDTH - PAD.left - PAD.right;
  const plotHeight = HEIGHT - PAD.top - PAD.bottom;
  const band = plotWidth / data.length;
  const groupWidth = Math.min(band * 0.62, 56);
  const barWidth = Math.max(6, (groupWidth - 4) / 2);
  const baseline = PAD.top + plotHeight;

  const yOf = (value: number) => baseline - (value / niceMax) * plotHeight;

  return (
    <svg
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      className="w-full"
      role="img"
      aria-label="最近作答与复习趋势柱状图"
    >
      {/* 网格线与 Y 轴刻度 */}
      {Array.from({ length: TICK_COUNT + 1 }, (_, index) => {
        const value = step * index;
        const y = yOf(value);
        return (
          <g key={`tick-${value}`}>
            <line
              x1={PAD.left}
              y1={y}
              x2={WIDTH - PAD.right}
              y2={y}
              stroke="var(--color-line)"
              strokeWidth={1}
            />
            <text
              x={PAD.left - 8}
              y={y + 3}
              textAnchor="end"
              fontSize={11}
              fill="var(--color-subtle)"
            >
              {value}
            </text>
          </g>
        );
      })}

      {/* 坐标轴 */}
      <line
        x1={PAD.left}
        y1={PAD.top}
        x2={PAD.left}
        y2={baseline}
        stroke="var(--color-line-strong)"
        strokeWidth={1}
      />
      <line
        x1={PAD.left}
        y1={baseline}
        x2={WIDTH - PAD.right}
        y2={baseline}
        stroke="var(--color-line-strong)"
        strokeWidth={1}
      />

      {data.map((day, index) => {
        const center = PAD.left + band * index + band / 2;
        const attemptX = center - groupWidth / 2;
        const reviewedX = attemptX + barWidth + 4;
        const attemptY = yOf(day.attempts);
        const reviewedY = yOf(day.reviewed);

        return (
          <g key={day.date}>
            <rect
              x={attemptX}
              y={attemptY}
              width={barWidth}
              height={Math.max(0, baseline - attemptY)}
              rx={2}
              fill="var(--color-brand)"
            />
            <rect
              x={reviewedX}
              y={reviewedY}
              width={barWidth}
              height={Math.max(0, baseline - reviewedY)}
              rx={2}
              fill="var(--color-accent)"
            />

            <text
              x={attemptX + barWidth / 2}
              y={attemptY - 5}
              textAnchor="middle"
              fontSize={10}
              fontWeight={600}
              fill="var(--color-ink)"
            >
              {day.attempts}
            </text>
            <text
              x={reviewedX + barWidth / 2}
              y={reviewedY - 5}
              textAnchor="middle"
              fontSize={10}
              fontWeight={600}
              fill="var(--color-accent)"
            >
              {day.reviewed}
            </text>

            <text
              x={center}
              y={baseline + 18}
              textAnchor="middle"
              fontSize={11}
              fill="var(--color-muted)"
            >
              {day.label}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
