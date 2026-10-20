const money = (n) => `$${Math.round(n).toLocaleString()}`;

export function FanChart({ result }) {
  const { quarterly, baseline } = result;
  const rows = [
    {
      quarter: 0,
      revenue: {
        p05: baseline.revenue,
        p25: baseline.revenue,
        p50: baseline.revenue,
        p75: baseline.revenue,
        p95: baseline.revenue,
      },
    },
    ...quarterly,
  ];
  const W = 760,
    H = 265,
    L = 58,
    R = 20,
    T = 16,
    B = 35;
  const lo =
    Math.floor(Math.min(...rows.map((r) => r.revenue.p05)) / 100) * 100 - 30;
  const hi =
    Math.ceil(Math.max(...rows.map((r) => r.revenue.p95)) / 100) * 100 + 30;
  const x = (q) => L + (q / result.input.quarters) * (W - L - R),
    y = (v) => T + ((hi - v) / (hi - lo)) * (H - T - B);
  const line = (key) =>
    rows.map((r) => `${x(r.quarter)},${y(r.revenue[key])}`).join(" ");
  const area = (low, high) =>
    `${line(high)} ${[...rows]
      .reverse()
      .map((r) => `${x(r.quarter)},${y(r.revenue[low])}`)
      .join(" ")}`;
  return (
    <svg
      className="mm-chart"
      viewBox={`0 0 ${W} ${H}`}
      role="img"
      aria-label="Quarterly revenue fan chart showing median and 50% and 90% simulated intervals"
    >
      {[0, 0.25, 0.5, 0.75, 1].map((t) => {
        const v = lo + (hi - lo) * t;
        return (
          <g key={t}>
            <line
              x1={L}
              x2={W - R}
              y1={y(v)}
              y2={y(v)}
              className="mm-gridline"
            />
            <text x={L - 12} y={y(v) + 4} textAnchor="end">
              {money(v)}
            </text>
          </g>
        );
      })}
      <polygon points={area("p05", "p95")} fill="#e1eee6" />
      <polygon points={area("p25", "p75")} fill="#b7d9c6" />
      {result.previewPaths.slice(0, 6).map((p, i) => (
        <polyline
          key={i}
          points={[
            [x(0), y(baseline.revenue)],
            ...p.map((v, q) => [x(q + 1), y(v)]),
          ]
            .map((a) => a.join(","))
            .join(" ")}
          fill="none"
          stroke="#7da892"
          opacity=".28"
          strokeWidth="1"
        />
      ))}
      <polyline
        points={line("p50")}
        fill="none"
        stroke="#206347"
        strokeWidth="3"
      />
      {rows.map((r) => (
        <g key={r.quarter}>
          <circle
            cx={x(r.quarter)}
            cy={y(r.revenue.p50)}
            r="4"
            fill="#206347"
          />
          <text x={x(r.quarter)} y={H - 10} textAnchor="middle">
            {r.quarter === 0 ? "Reported" : r.period || `+${r.quarter}Q`}
          </text>
        </g>
      ))}
    </svg>
  );
}

export function Distribution({ bins, hurdle, unit = "money" }) {
  const W = 420,
    H = 155,
    L = 12,
    R = 12,
    T = 14,
    B = 30;
  const max = Math.max(...bins.map((b) => b.count), 1),
    lo = bins[0].from,
    hi = bins.at(-1).to;
  const width = (W - L - R) / bins.length;
  const tick = unit === "money" ? money : (n) => `${n.toFixed(1)}%`;
  return (
    <svg
      className="mm-chart"
      viewBox={`0 0 ${W} ${H}`}
      role="img"
      aria-label={`${unit === "money" ? "Revenue" : "EBITDA margin"} distribution across simulated paths`}
    >
      {bins.map((b, i) => (
        <rect
          key={i}
          x={L + i * width}
          y={H - B - (b.count / max) * (H - T - B)}
          width={Math.max(1, width - 2)}
          height={(b.count / max) * (H - T - B)}
          rx="2"
          fill={
            hurdle !== undefined && (b.from + b.to) / 2 < hurdle
              ? "#d4ad81"
              : "#73a388"
          }
        >
          <title>
            {tick(b.from)}–{tick(b.to)}: {b.count} paths
          </title>
        </rect>
      ))}
      {hurdle !== undefined && hurdle >= lo && hurdle <= hi && (
        <line
          x1={L + ((hurdle - lo) / (hi - lo)) * (W - L - R)}
          x2={L + ((hurdle - lo) / (hi - lo)) * (W - L - R)}
          y1={T}
          y2={H - B}
          stroke="#a15c34"
          strokeDasharray="4 3"
        />
      )}
      <text x={L} y={H - 9}>
        {tick(lo)}
      </text>
      <text x={W / 2} y={H - 9} textAnchor="middle">
        {tick((lo + hi) / 2)}
      </text>
      <text x={W - R} y={H - 9} textAnchor="end">
        {tick(hi)}
      </text>
    </svg>
  );
}

export function Attribution({ result, onSource }) {
  const max = Math.max(...result.attribution.map((d) => Math.abs(d.value)), 1);
  return (
    <div className="mm-attribution">
      {result.attribution.map((d) => (
        <button key={d.id} className="mm-driver" onClick={() => onSource(d)}>
          <span className={`mm-driver-dot ${d.id}`} />
          <span>{d.label}</span>
          <div className="mm-driver-track">
            <i
              className={d.value < 0 ? "negative" : ""}
              style={{
                width: `${Math.max(1, (Math.abs(d.value) / max) * 100)}%`,
              }}
            />
          </div>
          <strong>
            {d.value >= 0 ? "+" : "−"}${Math.abs(d.value).toFixed(1)}m
          </strong>
        </button>
      ))}
    </div>
  );
}
