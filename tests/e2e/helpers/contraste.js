'use strict';
// Évalué dans la page : textes visibles dont le contraste est sous le seuil WCAG AA (4,5:1 ; 3:1 pour les grands textes).
// Fond effectif : couleurs de fond des ancêtres composées (les images de fond ne sont pas prises en compte).
const AUDIT_CONTRASTE = String.raw`(() => {
  const parse = c => { const m = c.match(/rgba?\(([^)]+)\)/); if (!m) return null; const p = m[1].split(',').map(x => parseFloat(x)); return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 }; };
  const lum = ({ r, g, b }) => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const melange = (h, b) => ({ r: h.r * h.a + b.r * (1 - h.a), g: h.g * h.a + b.g * (1 - h.a), b: h.b * h.a + b.b * (1 - h.a), a: 1 });
  const fond = el => { const pile = []; for (let e = el; e; e = e.parentElement) { const c = parse(getComputedStyle(e).backgroundColor); if (c && c.a > 0) { pile.push(c); if (c.a >= 1) break; } } let f = { r: 255, g: 255, b: 255, a: 1 }; for (const c of pile.reverse()) f = melange(c, f); return f; };
  const out = [], vus = new Set();
  const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (w.nextNode()) {
    const t = w.currentNode; const el = t.parentElement; if (!t.textContent.trim() || !el) continue;
    const r = el.getBoundingClientRect(); if (!r.width || !r.height) continue;
    const cs = getComputedStyle(el); if (cs.visibility === 'hidden' || +cs.opacity === 0 || el.closest('[hidden]')) continue;
    if (!el.checkVisibility || !el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) continue;
    const c = parse(cs.color); const b = fond(el); const cc = melange(c, b);
    const L1 = lum(cc), L2 = lum(b); const ratio = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
    const taille = parseFloat(cs.fontSize), gras = parseInt(cs.fontWeight) >= 700;
    const seuil = (taille >= 24 || (taille >= 18.66 && gras)) ? 3 : 4.5;
    if (ratio < seuil) { const cle = el.className + '|' + cs.color + '|' + cs.backgroundColor; if (vus.has(cle)) continue; vus.add(cle);
      out.push({ ratio: +ratio.toFixed(2), seuil, couleur: cs.color, fond: 'rgb(' + [b.r|0, b.g|0, b.b|0].join(', ') + ')', taille, el: el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + (el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\s+/).join('.') : ''), texte: t.textContent.trim().slice(0, 50) }); }
  }
  return out.sort((a, b) => a.ratio - b.ratio);
})()
`;
module.exports = { AUDIT_CONTRASTE };
