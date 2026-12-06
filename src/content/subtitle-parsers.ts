import type { SubtitleCue } from '@/shared/types';

export function normalizeCase(text: string): string {
  if (!text || text.length < 3) return text;
  const letters = text.replace(/[^a-zA-Z]/g, '');
  if (!letters.length || (letters.match(/[A-Z]/g) || []).length / letters.length <= 0.8) return text;
  return text.toLowerCase().replace(/(^|[.!?]\s*)([a-z])/g, (_, prefix, char) => prefix + char.toUpperCase()).replace(/\bi\b/g, 'I');
}
export function parseTimestamp(value: string, tickRate = 10000000): number {
  const offset = value.match(/^(\d+(?:\.\d+)?)(ms|s|m|h|t)$/);
  if (offset) return Number(offset[1]) * ({ms: .001, s:1, m:60, h:3600, t:1/tickRate}[offset[2]] ?? NaN);
  if (!/^(?:\d+:)?\d{2}:\d{2}(?:[.,]\d+)?$/.test(value)) return NaN;
  return value.replace(',', '.').split(':').reduce((total, part) => total * 60 + Number(part), 0);
}
function valid(start: number, end: number, text: string) { return Number.isFinite(start) && Number.isFinite(end) && start >= 0 && end > start && !!text.trim(); }
function xml(source: string): Document | null {
  if (/<!DOCTYPE/i.test(source)) return null;
  try {
    const doc = new DOMParser().parseFromString(source, 'text/xml');
    return doc.getElementsByTagName('parsererror').length ? null : doc;
  } catch { return null; }
}
function nodeText(node: Node): string {
  if (node.nodeType === 3 || node.nodeType === 4) return node.textContent || '';
  if ((node as Element).localName === 'br') return '\n';
  return Array.from(node.childNodes).map(nodeText).join('');
}
function ttmlLayout(p: Element, doc: Document): SubtitleCue['layout'] {
  const ns = 'http://www.w3.org/ns/ttml#styling';
  const identified = Array.from(doc.getElementsByTagName('*'));
  const find = (id: string) => id ? identified.find(e => (e.getAttribute('xml:id') || e.getAttribute('id')) === id) : undefined;
  function origin(node: Element, seen = new Set<Element>()): string {
    if (seen.has(node)) return '';
    seen.add(node);
    const own = node.getAttributeNS(ns, 'origin') || node.getAttribute('tts:origin');
    if (own) return own;
    for (const ref of (node.getAttribute('style') || '').split(/\s+/).reverse()) {
      const style = find(ref); const value = style && origin(style, seen); if (value) return value;
    }
    return '';
  }
  let value = origin(p);
  for (let node: Element | null = p; !value && node; node = node.parentNode?.nodeType === 1 ? node.parentNode as Element : null) {
    const region = find(node.getAttribute('region') || '');
    if (region) value = origin(region);
  }
  const match = value.trim().match(/^(-?[\d.]+)(%|px|c)\s+(-?[\d.]+)(%|px|c)$/);
  if (!match || match[2] !== match[4]) return undefined;
  const x=Number(match[1]), y=Number(match[3]);
  return Number.isFinite(x) && Number.isFinite(y) ? { x, y, unit: match[2] } : undefined;
}
export function parseTTML(source: string): SubtitleCue[] {
  const doc = xml(source);
  if (!doc) return [];
  const declared = doc.documentElement.getAttributeNS('http://www.w3.org/ns/ttml#parameter', 'tickRate');
  const tickRate = declared ? Number(declared) : 10000000;
  if (!Number.isFinite(tickRate) || tickRate <= 0) return [];
  return Array.from(doc.getElementsByTagNameNS('*','p')).flatMap((p, index) => {
    const startTime = parseTimestamp(p.getAttribute('begin') || '', tickRate);
    const endTime = p.hasAttribute('end') ? parseTimestamp(p.getAttribute('end') || '', tickRate) : startTime + parseTimestamp(p.getAttribute('dur') || '', tickRate);
    const text = nodeText(p).trim();
    const layout = ttmlLayout(p, doc);
    return valid(startTime, endTime, text) ? [{ id:`netflix-${index}`,startTime,endTime,text, ...(layout ? { layout } : {}) }] : [];
  });
}
export function parseTimedText(source: string): SubtitleCue[] {
  const doc = xml(source);
  if (!doc) return [];
  return Array.from(doc.getElementsByTagName('text')).flatMap((p,index) => {
    const startTime = Number(p.getAttribute('start') || '0');
    const endTime = startTime + Number(p.getAttribute('dur') || '3');
    const text = normalizeCase(nodeText(p).trim());
    return valid(startTime,endTime,text) ? [{id:`cue-${index}`,startTime,endTime,text}] : [];
  });
}
export function parseJSON3(json: unknown): SubtitleCue[] {
  if (!json || typeof json !== 'object' || !('events' in json) || !Array.isArray(json.events)) return [];
  return json.events.flatMap((event,index) => {
    if (!event || !Array.isArray(event.segs)) return [];
    const text = normalizeCase(event.segs.map((seg: {utf8?: unknown} | null) => typeof seg?.utf8 === 'string' ? seg.utf8 : '').join('').trim());
    const startTime = (event.tStartMs ?? 0) / 1000;
    const endTime = startTime + (event.dDurationMs ?? 3000) / 1000;
    return valid(startTime,endTime,text) ? [{id:`cue-${index}`,startTime,endTime,text}] : [];
  });
}
export function parseVTT(source: string): SubtitleCue[] {
  const cues: SubtitleCue[] = [];
  const lines = source.split(/\r?\n/);
  for (let i=0;i<lines.length;i++) {
    if (!lines[i].includes('-->')) continue;
    const [start,end] = lines[i].split('-->').map(s=>s.trim());
    const startTime = parseTimestamp(start);
    const endTime = parseTimestamp(end.split(/\s/)[0]);
    const line = end.match(/(?:^|\s)line:(-?[\d.]+)(%?)/);
    const position = end.match(/(?:^|\s)position:([\d.]+)%/);
    const layout = line ? { x: Number(position?.[1] ?? 0), y: Number(line[1]), unit: line[2] || 'line' } : undefined;
    const textLines: string[] = [];
    while (++i < lines.length && lines[i].trim()) textLines.push(lines[i].trim());
    const text = textLines.join('\n').replace(/<[^<>]*>/g,'');
    if (valid(startTime,endTime,text)) cues.push({id:`cue-${cues.length}`,startTime,endTime,text,...(layout ? {layout} : {})});
  }
  return cues;
}
