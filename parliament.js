// PolitikSim – parliament.js
// Zeichnet den Bundestag als Halbkreis. Jeder Punkt ist ein Mandat (insgesamt 450).
// parties: [{ name, color, seats, soc }]  – Reihenfolge von links (progressiv) nach rechts (konservativ) nach "soc".
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

export function renderParliament(parties) {
  const rows = 9, total = 450;
  const radii = Array.from({ length: rows }, (_, i) => 100 + i * 22.5);
  const sumR = radii.reduce((a, b) => a + b, 0);
  const counts = radii.map((r) => Math.round((total * r) / sumR));
  counts[rows - 1] += total - counts.reduce((a, b) => a + b, 0);

  const pts = [];
  radii.forEach((r, i) => {
    for (let j = 0; j < counts[i]; j++) {
      const a = (Math.PI * j) / (counts[i] - 1);
      pts.push({ a, r, x: 300 - r * Math.cos(a), y: 300 - r * Math.sin(a) });
    }
  });
  pts.sort((p, q) => p.a - q.a || p.r - q.r);

  const ordered = parties.filter((p) => p.seats > 0).sort((a, b) => Number(a.soc) - Number(b.soc));
  const colors = [];
  ordered.forEach((p) => { for (let k = 0; k < p.seats; k++) colors.push(p.color); });

  const dots = pts.map((p, i) =>
    `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="4.8" fill="${colors[i] || "#334"}"/>`).join("");
  const legend = ordered.map((p) =>
    `<span style="margin-right:14px;white-space:nowrap"><i class="dot" style="background:${p.color}"></i> ${esc(p.name)} <b>${p.seats}</b></span>`).join("");

  return `<svg viewBox="0 0 600 320" role="img" aria-label="Bundestag mit 450 Sitzen" style="width:100%;max-width:640px;display:block;margin:0 auto">${dots}
<text x="300" y="270" text-anchor="middle" fill="#EAF1FA" font-size="34" font-weight="700">450</text>
<text x="300" y="292" text-anchor="middle" fill="#8FA6BF" font-size="13">Sitze · Mehrheit ab 226</text></svg>
<p class="sm" style="text-align:center;margin-top:8px">${legend || "Noch keine Sitzverteilung."}</p>`;
}
