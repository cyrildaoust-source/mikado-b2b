import { useCallback, useEffect, useLayoutEffect as useClientLayoutEffect, useRef, useState, type ReactNode, type MutableRefObject } from "react";
import {
  PAGE_H,
  PAGE_W,
  finishStroke,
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

const itemOf = (content: PageContent, selection: Selection): Item | null =>
  selection ? content.items.find((i) => i.id === selection.item) ?? null : null;

const replaceItem = (content: PageContent, next: Item): PageContent => ({
  ...content,
  items: content.items.map((item) => item.id === next.id ? next : item),
});

const rectOf = (item: Item, sheet: HTMLDivElement | null): Rect | null => {
  if (item.t === "ink") return inkBounds(item);
  if (item.t === "photo") return { x: item.x, y: item.y, w: item.w, h: item.h };
  const el = sheet?.querySelector<HTMLElement>(`[data-item="${item.id}"]`);
  const r = sheet?.getBoundingClientRect();
  if (!el || !r) return { x: item.x, y: item.y, w: item.w, h: item.size * 1.4 };
  const e = el.getBoundingClientRect();
  return { x: item.x, y: item.y, w: item.w, h: Math.max(item.size * 1.4, (e.height / r.height) * PAGE_H) };
};

export function SheetEditor({
  page,
  tool,
  style,
  finger,
  cancelTouch,
  selection,
  onSelect,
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
  cancelTouch: MutableRefObject<(() => void) | null>;
  selection: Selection;
  onSelect: (s: Selection) => void;
  onCommit: (page: string, content: PageContent) => void;
  onPen: () => void;
  fileUrl: (file: string) => string;
  sheetRef: (el: HTMLDivElement | null) => void;
  selectionActions: (item: Item) => ReactNode;
}) {
  const { t: tt } = useT();
  const sheet = useRef<HTMLDivElement | null>(null);
  const live = useRef<SVGGElement>(null);
  // L'enregistrement différé du carnet ne doit jamais lire un déplacement
  // provisoire. Seule la feuille affiche la prévisualisation jusqu'au lâcher.
  const [moving, setMoving] = useState<Item | null>(null);
  const content = page.content;
  const contentRef = useRef(content);
  contentRef.current = content;
  const paths = useRef(new Map<string, SVGPathElement>());
  const [editing, setEditing] = useState<TextItem | null>(null);
  const [box, setBox] = useState<Rect | null>(null);
  const gesture = useRef<
    | null
    | { kind: "ink"; pointer: number; item: InkItem; path: SVGPathElement; frame: number }
    | { kind: "erase"; pointer: number; hit: Set<string>; strokes: { item: InkItem; bounds: Rect }[] }
    | { kind: "tap"; pointer: number; x: number; y: number; cx: number; cy: number; moved: boolean }
    | { kind: "move" | "resize"; pointer: number; x: number; y: number; item: Item; next: Item | null; frame: number }
  >(null);

  const at = (clientX: number, clientY: number, r = sheet.current!.getBoundingClientRect()) => {
    return { x: ((clientX - r.left) / r.width) * PAGE_W, y: ((clientY - r.top) / r.height) * PAGE_H };
  };
  const reach = (px = 12) => (px / (sheet.current?.getBoundingClientRect().width || PAGE_W)) * PAGE_W;

  const toolbar = useRef<HTMLDivElement>(null);
  const selected = moving ?? itemOf(content, selection);
  useLayoutEffect(() => {
    setBox(selected ? rectOf(selected, sheet.current) : null);
  }, [selected]);

  // Une photo peut être au bord de la feuille ou sortir de la zone
  // visible à fort zoom. Garder les actions accessibles des deux côtés.
  useLayoutEffect(() => {
    const bar = toolbar.current;
    const target = bar?.parentElement;
    const paper = sheet.current;
    const view = paper?.closest(".cn-scroller");

    if (!bar || !target || !paper || !view) return;

    const place = () => {
      const area = view.getBoundingClientRect();
      const bounds = paper.getBoundingClientRect();
      const item = target.getBoundingClientRect();
      const left = Math.max(bounds.left, area.left);
      const right = Math.min(bounds.right, area.right);
      const top = Math.max(bounds.top, area.top);
      const bottom = Math.min(bounds.bottom, area.bottom);
      const x = item.left + (item.width - bar.offsetWidth) / 2;
      const above = item.top - bar.offsetHeight - 10;
      const y = above >= top ? above : item.bottom + 10;
      bar.style.left = `${Math.max(left, Math.min(x, right - bar.offsetWidth)) - item.left - target.clientLeft}px`;
      bar.style.top = `${Math.max(top, Math.min(y, bottom - bar.offsetHeight)) - item.top - target.clientTop}px`;
    };

    place();
    const observer = new ResizeObserver(place);
    observer.observe(view);
    observer.observe(paper);
    observer.observe(bar);
    view.addEventListener("scroll", place, { passive: true });

    return () => {
      observer.disconnect();
      view.removeEventListener("scroll", place);
    };
  }, [box, tool, editing, moving]);

  const hitTest = (x: number, y: number) => {
    const items = content.items;
    const radius = reach(10);
    for (let i = items.length - 1; i >= 0; i--) {
      const it = items[i];

      if (it.t === "ink" && inkHit(it, x, y, radius)) return it;
    }
    for (const kind of ["text", "photo"] as const)
      for (let i = items.length - 1; i >= 0; i--) {
        const it = items[i];
        if (it.t !== kind) continue;
        const r = rectOf(it, sheet.current);
        if (r && x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) return it;
      }
    return null;
  };

  const lastText = useRef("");
  const commitText = useCallback(
    (t: TextItem | null) => {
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
    },
    [onCommit, page.id],
  );

  useEffect(() => {
    if (tool !== "text" && tool !== "select" && editing) {
      commitText(editing);
      setEditing(null);
    }
  }, [tool, editing, commitText]);

  const showStrokes = (ids: Set<string>) => {
    for (const id of ids) paths.current.get(id)?.removeAttribute("visibility");
  };

  const cancelLive = () => {
    const g = gesture.current;

    if (g?.kind === "ink") {
      cancelAnimationFrame(g.frame);
      g.path.remove();
    }

    if (g?.kind === "erase") showStrokes(g.hit);

    if (g?.kind === "move" || g?.kind === "resize") {
      cancelAnimationFrame(g.frame);
      setMoving(null);
    }

    gesture.current = null;
  };

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    // SAFETY: le pointerdown vient d'un élément de la feuille.
    if ((e.target as Element).closest(".cn-sel-bar, textarea")) return;

    if (e.pointerType === "pen") onPen();

    if (e.pointerType === "mouse" && e.button !== 0) return;

    if (e.pointerType === "touch") {
      if (!finger && drawing(tool)) return;
      cancelTouch.current = cancelLive;
    }

    const p = at(e.clientX, e.clientY);

    if (tool === "pen" || tool === "marker") {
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
      gesture.current = { kind: "ink", pointer: e.pointerId, item, path, frame: 0 };
      onSelect(null);
      return;
    }

    if (tool === "eraser") {
      sheet.current?.setPointerCapture(e.pointerId);
      // Calculer une fois par geste la zone de chaque trait. Les points
      // éloignés de la gomme n'ont ensuite plus besoin d'être parcourus.
      const strokes = [];

      for (const item of content.items) {
        if (item.t === "ink") strokes.push({ item, bounds: inkBounds(item) });
      }

      gesture.current = { kind: "erase", pointer: e.pointerId, hit: new Set(), strokes };
      erase(p.x, p.y);
      return;
    }
    if (tool === "select" && e.pointerType !== "touch") {
      const hit = hitTest(p.x, p.y);
      if (hit) {
        onSelect({ page: page.id, item: hit.id });
        sheet.current?.setPointerCapture(e.pointerId);
        gesture.current = { kind: "move", pointer: e.pointerId, x: p.x, y: p.y, item: hit, next: null, frame: 0 };
        e.preventDefault();
        return;
      }
    }
    gesture.current = { kind: "tap", pointer: e.pointerId, x: p.x, y: p.y, cx: e.clientX, cy: e.clientY, moved: false };
  };

  const erase = (x: number, y: number, radius = reach(9)) => {
    const g = gesture.current;
    if (g?.kind !== "erase") return;
    // Seuls les traits touchés changent pendant le mouvement. Une seule
    // mise à jour de la page au lâcher, même si la gomme en traverse cent.

    for (const { item, bounds } of g.strokes) {
      if (x + radius < bounds.x || x - radius > bounds.x + bounds.w ||
          y + radius < bounds.y || y - radius > bounds.y + bounds.h) continue;

      if (g.hit.has(item.id) || !inkHit(item, x, y, radius)) continue;
      g.hit.add(item.id);
      paths.current.get(item.id)?.setAttribute("visibility", "hidden");
    }
  };

  const addPoint = (item: InkItem, event: PointerEvent, rect: DOMRect) => {
    const p = at(event.clientX, event.clientY, rect);
    const pts = item.pts;
    const n = pts.length;

    if (Math.hypot(p.x - pts[n - 3], p.y - pts[n - 2]) < 0.6) return;
    pts.push(round1(p.x), round1(p.y), round2(item.pr ? event.pressure || pts[n - 1] : 0.5));
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const g = gesture.current;

    if (!g || g.pointer !== e.pointerId) return;

    if (g.kind === "ink" || g.kind === "erase") {
      const rect = sheet.current!.getBoundingClientRect();
      const samples = e.nativeEvent.getCoalescedEvents?.();
      const events = samples?.length ? samples : [e.nativeEvent];

      if (g.kind === "erase") {
        const radius = (9 / rect.width) * PAGE_W;

        for (const ev of events) {
          const p = at(ev.clientX, ev.clientY, rect);
          erase(p.x, p.y, radius);
        }

        return;
      }
      // Garder tous les échantillons de pression, mais ne recalculer le
      // contour qu'une fois par image, même avec un stylet à 240 Hz.

      for (const ev of events) addPoint(g.item, ev, rect);

      if (!g.frame) g.frame = requestAnimationFrame(() => {
        g.frame = 0;
        g.path.setAttribute("d", inkPath(g.item, false));
      });
      return;
    }
    if (g.kind === "tap") {
      if (Math.hypot(e.clientX - g.cx, e.clientY - g.cy) > 8) g.moved = true;
      return;
    }
    const p = at(e.clientX, e.clientY);
    const dx = p.x - g.x,
      dy = p.y - g.y;

    const orig = g.item;
    let next: Item;
    if (g.kind === "move") next = moveItem(orig, round1(dx), round1(dy));
    else if (orig.t === "photo") {
      const w = Math.max(40, orig.w + dx);
      next = { ...orig, w: round1(w), h: round1((w * orig.h) / orig.w) };
    } else if (orig.t === "text") next = { ...orig, w: round1(Math.min(PAGE_W, Math.max(60, orig.w + dx))) };
    else return;
    g.next = next;

    if (!g.frame) g.frame = requestAnimationFrame(() => {
      g.frame = 0;
      setMoving(g.next);
    });
  };

  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const g = gesture.current;

    if (!g || g.pointer !== e.pointerId) return;
    gesture.current = null;
    if (g.kind === "ink") {
      cancelAnimationFrame(g.frame);

      if (e.type === "pointerup") addPoint(g.item, e.nativeEvent, sheet.current!.getBoundingClientRect());
      g.path.remove();
      onCommit(page.id, { ...content, items: [...content.items, finishStroke(g.item)] });
      return;
    }
    if (g.kind === "erase") {
      showStrokes(g.hit);
      if (g.hit.size) onCommit(page.id, { ...content, items: content.items.filter((i) => !g.hit.has(i.id)) });
      return;
    }
    if (g.kind === "move" || g.kind === "resize") {
      cancelAnimationFrame(g.frame);
      setMoving(null);

      if (g.next && content.items.includes(g.item)) onCommit(page.id, replaceItem(content, g.next));
      return;
    }
    if (g.kind !== "tap" || g.moved || e.type === "pointercancel") return;
    tap(g.x, g.y);
  };

  const onPointerCancel = (e: React.PointerEvent<HTMLDivElement>) => {
    const g = gesture.current;

    if (!g || g.pointer !== e.pointerId) return;
    if (g.kind === "ink" && g.item.pts.length > 6) {
      // Safari coupe parfois le geste en fin de trait : le trait reste.
      onPointerUp(e);
      return;
    }
    cancelLive();
  };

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

  const grab = (kind: "move" | "resize") => (e: React.PointerEvent) => {
    if (!selected) return;

    if (e.pointerType === "touch") cancelTouch.current = cancelLive;
    e.stopPropagation();
    e.preventDefault();
    const p = at(e.clientX, e.clientY);
    sheet.current?.setPointerCapture(e.pointerId);
    gesture.current = { kind, pointer: e.pointerId, x: p.x, y: p.y, item: selected, next: null, frame: 0 };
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
        content={moving ? replaceItem(content, moving) : content}
        fileUrl={fileUrl}
        paths={paths.current}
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
            {!moving && (
              <div ref={toolbar} className="cn-sel-bar" onPointerDown={(e) => e.stopPropagation()}>
                {selected.t === "text" && (
                  <button type="button" onClick={() => setEditing(selected)}>
                    {tt("Modifier")}
                  </button>
                )}
                {selectionActions(selected)}
              </div>
            )}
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
    const paper = el?.parentElement;

    if (!el || !paper) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
    // En bas de page, faire remonter le bloc de texte, jamais la feuille.
    const bottom = Math.max(0, PAGE_H - Math.ceil(el.offsetHeight * PAGE_H / paper.clientHeight));

    if (item.y > bottom) onChange({ ...item, y: bottom });
    else el.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [item, onChange]);
  useEffect(() => {
    const el = ref.current;
    el?.focus({ preventScroll: true });
    el?.setSelectionRange(el.value.length, el.value.length);
  }, []);
  const style = textStyle(item);
  return (
    <textarea
      ref={ref}
      className="cn-text cn-text-edit"
      style={{ ...style, fontSize: `max(var(--texte-16), ${style.fontSize})` }}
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
