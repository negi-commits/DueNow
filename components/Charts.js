// Two simple charts, drawn with plain SVG and divs (no chart library).

// Bars for the last 14 days: green = completed, red = missed.
export function TrendChart({ trend }) {
  const days = trend || [];
  const peak = Math.max(4, ...days.map((d) => Math.max(d.done, d.missed)));
  const W = 700, H = 170, left = 28, bottom = 24, top = 8;
  const plotH = H - bottom - top;
  const slot = (W - left) / Math.max(1, days.length);
  const barW = Math.min(14, slot / 2 - 3);
  const y = (v) => top + plotH - (v / peak) * plotH;

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="chart" role="img" aria-label="Completed and missed tasks per day">
      {[0, 0.5, 1].map((f) => (
        <g key={f}>
          <line x1={left} x2={W} y1={y(peak * f)} y2={y(peak * f)} stroke="#e3e8ef" />
          <text x={left - 6} y={y(peak * f) + 4} textAnchor="end" fontSize="11" fill="#6b7686">
            {Math.round(peak * f)}
          </text>
        </g>
      ))}
      {days.map((d, i) => {
        const cx = left + slot * i + slot / 2;
        return (
          <g key={d.day}>
            <rect x={cx - barW - 1} y={y(d.done)} width={barW} height={top + plotH - y(d.done)} rx="3" fill="#1a7f45">
              <title>{`${d.day}: ${d.done} completed`}</title>
            </rect>
            <rect x={cx + 1} y={y(d.missed)} width={barW} height={top + plotH - y(d.missed)} rx="3" fill="#d32f2f">
              <title>{`${d.day}: ${d.missed} missed`}</title>
            </rect>
            <text x={cx} y={H - 6} textAnchor="middle" fontSize="10" fill="#6b7686">
              {d.day.slice(8)}/{d.day.slice(5, 7)}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

// One bar per owner: green = done, red = overdue, grey = still open.
export function OwnerLoad({ owners }) {
  if (!owners || owners.length === 0) return <p className="muted">No data yet.</p>;

  return (
    <div>
      {owners.map((o) => {
        const total = Math.max(1, o.total);
        const open = Math.max(0, o.total - o.done - o.overdue);
        return (
          <div className="owner-row" key={o.owner}>
            <span className="owner-name">{o.owner}</span>
            <span className="owner-count">
              {o.done}/{o.total}
            </span>
            <div className="meter" title={`${o.done} done, ${o.overdue} overdue, ${open} open`}>
              <span style={{ width: `${(o.done / total) * 100}%`, background: "#1a7f45" }} />
              <span style={{ width: `${(o.overdue / total) * 100}%`, background: "#d32f2f" }} />
              <span style={{ width: `${(open / total) * 100}%`, background: "#c9d1dc" }} />
            </div>
          </div>
        );
      })}
    </div>
  );
}
