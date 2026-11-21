// Balance chart Tower → Academy (shared by /scout and /academy). Drawn at its shown size so text never stretches.
// tower: [[time, balance], ...] real Tower balance after each closed trade · exam: equity multiples from the Academy exam
// (10% of balance per trade on unseen history) applied to the balance the agent carried in.
export function drawBal(cv, tower, exam, start = 1000) {
  const dpr = Math.min(2, devicePixelRatio || 1), W = Math.max(60, cv.clientWidth), H = Math.max(40, cv.clientHeight);
  cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
  const x = cv.getContext("2d"); x.setTransform(dpr, 0, 0, dpr, 0, 0); x.clearRect(0, 0, W, H);
  const T = (tower || []).map(p => p[1]); if (!T.length) T.push(start);
  const carry = T[T.length - 1], A = (exam || []).map(m => carry * m);
  const all = [...T, ...A, start]; let lo = Math.min(...all), hi = Math.max(...all); if (hi - lo < 1) { lo -= 1; hi += 1; }
  const n = T.length + Math.max(0, A.length - 1), pl = 4, pr = 4, pt = 16, pb = 14;
  const X = i => pl + (n > 1 ? i / (n - 1) : 0.5) * (W - pl - pr), Y = v => pt + (hi - v) / (hi - lo) * (H - pt - pb);
  x.strokeStyle = "rgba(255,255,255,.18)"; x.setLineDash([3, 4]); x.beginPath(); x.moveTo(pl, Y(start)); x.lineTo(W - pr, Y(start)); x.stroke(); x.setLineDash([]);
  const line = (vals, off, col) => { if (!vals.length) return; x.beginPath(); vals.forEach((v, i) => i ? x.lineTo(X(off + i), Y(v)) : x.moveTo(X(off), Y(v))); x.strokeStyle = col; x.lineWidth = 2; x.lineJoin = x.lineCap = "round"; x.stroke(); };
  line(T, 0, "#f5a524");
  if (A.length > 1) { const k = T.length - 1; x.strokeStyle = "rgba(52,211,153,.35)"; x.setLineDash([2, 3]); x.beginPath(); x.moveTo(X(k), pt); x.lineTo(X(k), H - pb); x.stroke(); x.setLineDash([]); line(A, k, "#34d399"); }
  x.font = "600 10px Inter, sans-serif"; x.textBaseline = "top";
  x.fillStyle = "#f5a524"; x.textAlign = "left"; x.fillText("TOWER", pl, 2);
  if (A.length > 1) { x.fillStyle = "#34d399"; x.textAlign = "right"; x.fillText("ACADEMY (ujian)", W - pr, 2); }
  const last = A.length > 1 ? A[A.length - 1] : carry; x.textBaseline = "bottom"; x.textAlign = "right"; x.fillStyle = last >= start ? "#4ade80" : "#f87171";
  x.fillText("$" + last.toFixed(2), W - pr, H); x.textAlign = "left"; x.fillStyle = "rgba(255,255,255,.45)"; x.fillText("modal $" + start, pl, H);
}
