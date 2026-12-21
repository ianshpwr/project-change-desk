import { useCallback, useEffect, useState } from 'react';
import { api } from './api.js';

const utc = (s) => new Date(s.replace(' ', 'T') + 'Z');
export const fmtDate = (s) => (s ? utc(s).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '');
export const fmtDateTime = (s) => (s ? utc(s).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '');
export const changeCode = (id) => `CH-${String(id).padStart(3, '0')}`;

/* ---------- colour: keep any organisation colour usable ---------- */
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const lin = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
const lum = (hex) => { const [r, g, b] = rgb(hex).map(lin); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
export const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const toHex = (c) => '#' + c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
const mix = (hex, other, t) => toHex(rgb(hex).map((v, i) => v + (rgb(other)[i] - v) * t));

const INK = '#101a24';
export function brandVars(hex) {
  const ok = /^#[0-9a-f]{6}$/i.test(hex || '') ? hex : '#0f766e';
  const onBrand = contrast(ok, '#ffffff') >= contrast(ok, INK) ? '#ffffff' : INK;
  let text = ok; // brand colour used as TEXT on white must reach 4.5:1
  for (let t = 0; contrast(text, '#ffffff') < 4.5 && t < 20; t++) text = mix(text, '#000000', 0.12);
  return { '--brand': ok, '--on-brand': onBrand, '--brand-text': text };
}

/* ---------- word diff for the evidence quotes ---------- */
const tokens = (s) => s.split(/(\s+|[:;()])/).filter(Boolean); // keep numbers like 1,200 whole
export function diffWords(a, b) {
  const x = tokens(a), y = tokens(b);
  const m = x.length, n = y.length;
  const dp = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = m - 1; i >= 0; i--) for (let j = n - 1; j >= 0; j--) dp[i][j] = x[i] === y[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const left = [], right = [];
  let i = 0, j = 0;
  while (i < m && j < n) {
    if (x[i] === y[j]) { left.push({ t: x[i], c: false }); right.push({ t: y[j], c: false }); i++; j++; }
    else if (dp[i + 1][j] >= dp[i][j + 1]) left.push({ t: x[i++], c: true });
    else right.push({ t: y[j++], c: true });
  }
  while (i < m) left.push({ t: x[i++], c: true });
  while (j < n) right.push({ t: y[j++], c: true });
  return [left, right];
}

/* ---------- data loading that keeps old data on screen while reloading ---------- */
export function useLoad(path) {
  const [state, setState] = useState({ data: null, error: '', loading: true });
  const reload = useCallback(() => {
    if (!path) return;
    api(path).then((data) => setState({ data, error: '', loading: false })).catch((e) => setState((s) => ({ data: s.data, error: e.message, loading: false })));
  }, [path]);
  useEffect(() => { setState((s) => ({ ...s, loading: true })); reload(); }, [reload]);
  return { ...state, reload };
}

/* ---------- tiny hash router (back button + shareable URLs, no dependency) ---------- */
export function useRoute() {
  const read = () => location.hash.replace(/^#/, '') || '/';
  const [path, setPath] = useState(read);
  useEffect(() => { const on = () => setPath(read()); window.addEventListener('hashchange', on); return () => window.removeEventListener('hashchange', on); }, []);
  return [path.split('/').filter(Boolean), (to) => { location.hash = to; }];
}
