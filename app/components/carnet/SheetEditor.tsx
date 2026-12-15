import { useEffect, useLayoutEffect as useClientLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import {
  PAGE_H,
  PAGE_W,
  inkBounds,
  inkHit,
  moveItem,
  newId,
  round1,
  round2,
  type InkItem,
  type Item,
  type PageContent,
  type TextItem,
} from "../../domain/carnet";
import { PageArt, pct, textStyle } from "./PageArt";
import { inkPath } from "./ink";
import { useT } from "../../i18n/react";

/** Sans avertissement au rendu serveur : la mesure se fait dans le navigateur. */
const useLayoutEffect = typeof window === "undefined" ? useEffect : useClientLayoutEffect;

export type Tool = "select" | "pen" | "marker" | "eraser" | "text";
export type Selection = { page: string; item: string } | null;
type Style = { color: string; size: number };
type Rect = { x: number; y: number; w: number; h: number };

const drawing = (t: Tool) => t === "pen" || t === "marker" || t === "eraser";

/**
 * Une page qu'on touche. Le stylet dessine toujours ; le doigt dessine si
 * « Doigt » est actif (deux doigts font alors défiler), sinon il fait défiler
 * la page. La souris dessine.
 */
export function SheetEditor({
  page,
  tool,
  style,
  finger,
  scroller,
  selection,
  onSelect,
  onPreview,
  onCommit,
  onPen,
  fileUrl,
  sheetRef,
  selectionActions,
}: {
  page: { id: string; content: PageContent };
  tool: Tool;
  style: { pen: Style; marker: Style; text: Style };
  finger: boolean;
  scroller: RefObject<HTMLDivElement | null>;
  selection: Selection;
  onSelect: (s: Selection) => void;
  onPreview: (page: string, content: PageContent) => void;
  onCommit: (page: string, content: PageContent, before?: PageContent) => void;
  onPen: () => void;
  fileUrl: (file: string) => string;
  sheetRef: (el: HTMLDivElement | null) => void;
  selectionActions: (item: Item) => ReactNode;
}) {
  const { t: tt } = useT();
  const sheet = useRef<HTMLDivElement | null>(null);
  const live = useRef<SVGGElement>(null);
  const content = page.content;
  const contentRef = useRef(content);
  contentRef.current = content;
  const [erasing, setErasing] = useState<Set<string>>(new Set());
  const [editing, setEditing] = useState<TextItem | null>(null);
  const [box, setBox] = useState<Rect | null>(null);
  const gesture = useRef<
    | null
    | { kind: "ink"; pointer: number; item: InkItem; path: SVGPathElement }
    | { kind: "erase"; pointer: number; hit: Set<string> }
    | { kind: "tap"; pointer: number; x: number; y: number; cx: number; cy: number; moved: boolean }
    | { kind: "move" | "resize"; pointer: number; x: number; y: number; before: PageContent; item: Item }
    | { kind: "pan"; ids: Set<number>; mid: { x: number; y: number } }
  >(null);
  const touches = useRef(new Map<number, { x: number; y: number }>());
  const penDown = useRef(false);

  /** Point de l'écran en unités de page. */
  const at = (clientX: number, clientY: number) => {
    const r = sheet.current!.getBoundingClientRect();
    return { x: ((clientX - r.left) / r.width) * PAGE_W, y: ((clientY - r.top) / r.height) * PAGE_H };
  };
  /** Rayon de toucher : 12 px à l'écran, quelle que soit la taille de la page. */
  const reach = (px = 12) => (px / (sheet.current?.getBoundingClientRect().width || PAGE_W)) * PAGE_W;

  /** Cadre d'un élément en unités de page (le texte se mesure à l'écran). */
  const rectOf = (item: Item): Rect | null => {
    if (item.t === "ink") return inkBounds(item);
    if (item.t === "photo") return { x: item.x, y: item.y, w: item.w, h: item.h };
    const el = sheet.current?.querySelector<HTMLElement>(`[data-item="${item.id}"]`);
    const r = sheet.current?.getBoundingClientRect();
    if (!el || !r) return { x: item.x, y: item.y, w: item.w, h: item.size * 1.4 };
    const e = el.getBoundingClientRect();
    return { x: item.x, y: item.y, w: item.w, h: Math.max(item.size * 1.4, (e.height / r.height) * PAGE_H) };
  };

  const selected = selection ? content.items.find((i) => i.id === selection.item) ?? null : null;
  useLayoutEffect(() => {
    setBox(selected ? rectOf(selected) : null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected, content]);

  /** Élément sous le doigt : l'encre d'abord (elle est dessus), puis textes et photos. */
  const hitTest = (x: number, y: number) => {
    const items = content.items;
    for (let i = items.length - 1; i >= 0; i--) {
      const it = items[i];
      if (it.t === "ink" && inkHit(it, x, y, reach(10))) return it;
    }
    for (const kind of ["text", "photo"] as const)
      for (let i = items.length - 1; i >= 0; i--) {
        const it = items[i];
        if (it.t !== kind) continue;
        const r = rectOf(it);
        if (r && x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) return it;
      }
    return null;
  };

  // Le stylet ne fait pas défiler la page : son toucher est bloqué tant
  // qu'il dessine (Safari le signale « stylus », les autres par le pointeur).
  useEffect(() => {
    const el = sheet.current;
    if (!el) return;
    const block = (e: TouchEvent) => {
      // SAFETY: touchType n'existe que sous Safari iPadOS ; ailleurs il vaut undefined.
      const stylus = Array.from(e.touches).some((t) => (t as Touch & { touchType?: string }).touchType === "stylus");
      if ((stylus || penDown.current) && e.cancelable) e.preventDefault();
    };
    el.addEventListener("touchstart", block, { passive: false });
    el.addEventListener("touchmove", block, { passive: false });
    return () => {
      el.removeEventListener("touchstart", block);
      el.removeEventListener("touchmove", block);
    };
  }, []);

  // Un texte se termine une fois, même si le clavier et le toucher le signalent tous deux.
  const lastText = useRef("");
  const commitText = (t: TextItem | null) => {
    if (!t) return;
    const key = `${t.id}:${t.text}:${t.x}:${t.y}`;
    if (lastText.current === key) return;
    lastText.current = key;
    const exists = contentRef.current.items.some((i) => i.id === t.id);
    const text = t.text.replace(/\s+$/, "");
    let items: Item[];
    if (!text.trim()) {
      if (!exists) return;
      items = contentRef.current.items.filter((i) => i.id !== t.id);
    } else if (exists) items = contentRef.current.items.map((i) => (i.id === t.id ? { ...t, text } : i));
    else items = [...contentRef.current.items, { ...t, text }];
    const before = contentRef.current.items.find((i) => i.id === t.id);
    if (before && before.t === "text" && before.text === text) return;
    onCommit(page.id, { ...contentRef.current, items });
  };

  // Changer d'outil termine le texte en cours.
  useEffect(() => {
    if (tool !== "text" && tool !== "select" && editing) {
      commitText(editing);
      setEditing(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tool]);

  const startPan = () => {
    const pts = [...touches.current.values()];
    const mid = { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 };
    gesture.current = { kind: "pan", ids: new Set(touches.current.keys()), mid };
  };

  const cancelLive = () => {
    const g = gesture.current;
    if (g?.kind === "ink") g.path.remove();
    if (g?.kind === "erase") setErasing(new Set());
    gesture.current = null;
  };

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    // SAFETY: le pointerdown vient d'un élément de la feuille.
    if ((e.target as Element).closest(".cn-sel-bar, textarea")) return;
    if (e.pointerType === "pen") {
      penDown.current = true;
      onPen();
    }
    if (e.pointerType === "mouse" && e.button !== 0) return;
    const p = at(e.clientX, e.clientY);
    if (e.pointerType === "touch") {
      touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (finger && drawing(tool)) {
        if (touches.current.size >= 2) {
          // Deux doigts : le trait commencé s'annule, la page défile.
          cancelLive();
          startPan();
          sheet.current?.setPointerCapture(e.pointerId);
          return;
        }
      } else if (drawing(tool)) return; // le doigt fait défiler
    }
    const fingerDraws = e.pointerType !== "touch" || finger;
    if ((tool === "pen" || tool === "marker") && fingerDraws) {
      sheet.current?.setPointerCapture(e.pointerId);
      const s = style[tool];
      const pressure = e.pointerType === "pen" ? e.pressure || 0.5 : 0.5;
      const item: InkItem = {
        t: "ink",
        id: newId(),
        tool,
        color: s.color,
        size: s.size,
        pts: [round1(p.x), round1(p.y), round2(pressure)],
      };
      if (e.pointerType === "pen") item.pr = true;
      const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
      path.setAttribute("fill", s.color);
      if (tool === "marker") path.setAttribute("class", "cn-marker");
      path.setAttribute("d", inkPath(item, false));
      live.current?.appendChild(path);
      gesture.current = { kind: "ink", pointer: e.pointerId, item, path };
      onSelect(null);
      return;
    }
    if (tool === "eraser" && fingerDraws) {
      sheet.current?.setPointerCapture(e.pointerId);
      gesture.current = { kind: "erase", pointer: e.pointerId, hit: new Set() };
      erase(p.x, p.y);
      return;
    }
    if (tool === "select" && e.pointerType !== "touch") {
      // Souris et stylet : on attrape l'élément et on le déplace d'un geste.
      const hit = hitTest(p.x, p.y);
      if (hit) {
        onSelect({ page: page.id, item: hit.id });
        sheet.current?.setPointerCapture(e.pointerId);
        gesture.current = { kind: "move", pointer: e.pointerId, x: p.x, y: p.y, before: content, item: hit };
        e.preventDefault();
        return;
      }
    }
    gesture.current = { kind: "tap", pointer: e.pointerId, x: p.x, y: p.y, cx: e.clientX, cy: e.clientY, moved: false };
  };

  const erase = (x: number, y: number) => {
    const g = gesture.current;
    if (g?.kind !== "erase") return;
    let changed = false;
    for (const it of content.items)
      if (it.t === "ink" && !g.hit.has(it.id) && inkHit(it, x, y, reach(9))) {
        g.hit.add(it.id);
        changed = true;
      }
    if (changed) setErasing(new Set(g.hit));
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === "touch" && touches.current.has(e.pointerId))
      touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const g = gesture.current;
    if (!g) return;
    if (g.kind === "pan") {
      const pts = [...touches.current.values()];
      if (pts.length < 2) return;
      const mid = { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 };
      scroller.current?.scrollBy(g.mid.x - mid.x, g.mid.y - mid.y);
      g.mid = mid;
      return;
    }
    if ("pointer" in g && g.pointer !== e.pointerId) return;
    if (g.kind === "ink") {
      const events = e.nativeEvent.getCoalescedEvents?.() ?? [e.nativeEvent];
      for (const ev of events.length ? events : [e.nativeEvent]) {
        const p = at(ev.clientX, ev.clientY);
        const n = g.item.pts.length;
        if (Math.hypot(p.x - g.item.pts[n - 3], p.y - g.item.pts[n - 2]) < 0.6) continue;
        g.item.pts.push(round1(p.x), round1(p.y), round2(e.pointerType === "pen" ? ev.pressure || 0.5 : 0.5));
      }
      g.path.setAttribute("d", inkPath(g.item, false));
      return;
    }
    if (g.kind === "erase") {
      const events = e.nativeEvent.getCoalescedEvents?.() ?? [e.nativeEvent];
      for (const ev of events.length ? events : [e.nativeEvent]) {
        const p = at(ev.clientX, ev.clientY);
        erase(p.x, p.y);
      }
      return;
    }
    if (g.kind === "tap") {
      if (Math.hypot(e.clientX - g.cx, e.clientY - g.cy) > 8) g.moved = true;
      return;
    }
    const p = at(e.clientX, e.clientY);
    const dx = p.x - g.x,
      dy = p.y - g.y;
    const orig = g.before.items.find((i) => i.id === g.item.id);
    if (!orig) return;
    let next: Item;
    if (g.kind === "move") next = moveItem(orig, round1(dx), round1(dy));
    else if (orig.t === "photo") {
      const w = Math.max(40, orig.w + dx);
      next = { ...orig, w: round1(w), h: round1((w * orig.h) / orig.w) };
    } else if (orig.t === "text") next = { ...orig, w: round1(Math.min(PAGE_W, Math.max(60, orig.w + dx))) };
    else return;
    // Un rendu par image affichée : le stylet envoie jusqu'à 240 événements par seconde.
    preview.current = { ...g.before, items: g.before.items.map((i) => (i.id === orig.id ? next : i)) };
    if (frame.current) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = 0;
      const p = preview.current;
      preview.current = null;
      if (p) onPreview(page.id, p);
    });
  };
  const preview = useRef<PageContent | null>(null);
  const frame = useRef(0);
  const takePreview = () => {
    cancelAnimationFrame(frame.current);
    frame.current = 0;
    const p = preview.current;
    preview.current = null;
    return p;
  };

  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === "pen") penDown.current = false;
    touches.current.delete(e.pointerId);
    const g = gesture.current;
    if (!g) return;
    if (g.kind === "pan") {
      if (touches.current.size === 0) gesture.current = null;
      return;
    }
    if (g.pointer !== e.pointerId) return;
    gesture.current = null;
    if (g.kind === "ink") {
      g.path.remove();
      onCommit(page.id, { ...content, items: [...content.items, g.item] });
      return;
    }
    if (g.kind === "erase") {
      setErasing(new Set());
      if (g.hit.size) onCommit(page.id, { ...content, items: content.items.filter((i) => !g.hit.has(i.id)) });
      return;
    }
    if (g.kind === "move" || g.kind === "resize") {
      const final = takePreview() ?? contentRef.current;
      if (final !== g.before) onCommit(page.id, final, g.before);
      return;
    }
    if (g.kind !== "tap" || g.moved || e.type === "pointercancel") return;
    tap(g.x, g.y);
  };

  const onPointerCancel = (e: React.PointerEvent<HTMLDivElement>) => {
    touches.current.delete(e.pointerId);
    if (e.pointerType === "pen") penDown.current = false;
    const g = gesture.current;
    if (!g || g.kind === "pan" || g.pointer !== e.pointerId) return;
    if (g.kind === "move" || g.kind === "resize") {
      takePreview();
      onPreview(page.id, g.before);
      gesture.current = null;
      return;
    }
    if (g.kind === "ink" && g.item.pts.length > 6) {
      // Safari coupe parfois le geste en fin de trait : le trait reste.
      onPointerUp(e);
      return;
    }
    cancelLive();
  };

  /** Un toucher sans glisser : choisir un élément, ou écrire. */
  const tap = (x: number, y: number) => {
    const hit = hitTest(x, y);
    if (tool === "text") {
      if (editing) {
        commitText(editing);
        setEditing(null);
        if (!hit || hit.t !== "text") return;
      }
      if (hit?.t === "text") {
        setEditing(hit);
        return;
      }
      const s = style.text;
      const w = Math.max(200, Math.min(640, PAGE_W - x - 40));
      setEditing({ t: "text", id: newId(), x: round1(Math.min(x, PAGE_W - w)), y: round1(Math.max(0, y - s.size * 0.7)), w: round1(w), size: s.size, color: s.color, text: "" });
      return;
    }
    if (tool === "select") {
      if (editing) {
        commitText(editing);
        setEditing(null);
      }
      if (hit && selection?.item === hit.id && hit.t === "text") setEditing(hit);
      else onSelect(hit ? { page: page.id, item: hit.id } : null);
    }
  };

  /** Le cadre de sélection se déplace au doigt comme à la souris. */
  const grab = (kind: "move" | "resize") => (e: React.PointerEvent) => {
    if (!selected) return;
    e.stopPropagation();
    e.preventDefault();
    const p = at(e.clientX, e.clientY);
    sheet.current?.setPointerCapture(e.pointerId);
    gesture.current = { kind, pointer: e.pointerId, x: p.x, y: p.y, before: content, item: selected };
  };

  const touchAction = finger && drawing(tool) ? "none" : "pan-x pan-y";

  return (
    <div
      className={`cn-sheet-wrap tool-${tool}`}
      style={{ touchAction }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
      onDoubleClick={(e) => {
        const p = at(e.clientX, e.clientY);
        const hit = hitTest(p.x, p.y);
        if (hit?.t === "text" && (tool === "select" || tool === "text")) setEditing(hit);
      }}
    >
      <PageArt
        content={content}
        fileUrl={fileUrl}
        hidden={erasing}
        editing={editing?.id}
        inkRef={live}
        sheetRef={(el) => {
          sheet.current = el;
          sheetRef(el);
        }}
      >
        {editing && (
          <TextEditor
            item={editing}
            onChange={setEditing}
            onDone={() => {
              commitText(editing);
              setEditing(null);
            }}
          />
        )}
        {box && selected && tool === "select" && !editing && (
          <div
            className="cn-sel"
            style={{ left: pct(box.x, PAGE_W), top: pct(box.y, PAGE_H), width: pct(box.w, PAGE_W), height: pct(box.h, PAGE_H) }}
            onPointerDown={grab("move")}
          >
            {selected.t !== "ink" && (
              <span
                className={`cn-sel-handle ${selected.t}`}
                onPointerDown={grab("resize")}
                aria-hidden="true"
              />
            )}
            <div className={`cn-sel-bar${box.y < 90 ? " below" : ""}`} onPointerDown={(e) => e.stopPropagation()}>
              {selected.t === "text" && (
                <button type="button" onClick={() => setEditing(selected)}>
                  {tt("Modifier")}
                </button>
              )}
              {selectionActions(selected)}
            </div>
          </div>
        )}
      </PageArt>
    </div>
  );
}

function TextEditor({ item, onChange, onDone }: { item: TextItem; onChange: (t: TextItem) => void; onDone: () => void }) {
  const { t: tt } = useT();
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [item.text]);
  useEffect(() => {
    const el = ref.current;
    el?.focus({ preventScroll: true });
    el?.setSelectionRange(el.value.length, el.value.length);
  }, []);
  return (
    <textarea
      ref={ref}
      className="cn-text cn-text-edit"
      style={textStyle(item)}
      value={item.text}
      rows={1}
      aria-label={tt("Texte")}
      placeholder={tt("Écrire…")}
      maxLength={5000}
      onChange={(e) => onChange({ ...item, text: e.target.value })}
      onBlur={onDone}
      onKeyDown={(e) => {
        if (e.key === "Escape") /* SAFETY: l'événement vient de ce textarea. */ (e.target as HTMLTextAreaElement).blur();
      }}
    />
  );
}
