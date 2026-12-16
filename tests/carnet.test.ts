import test from "node:test";
import assert from "node:assert/strict";
import {
  cleanTitle, displayTitle, isBlank, parsePage, photoIds, readPage, updatedLabel,
} from "../app/domain/carnet";

test("Excalidraw : les éléments restent modifiables et les anciennes pages lisibles", () => {
  const rectangle = { id: "box", type: "rectangle", x: 8, y: 1, width: 100, height: 50, groupIds: ["a"] };
  const image = { ...rectangle, id: "img", type: "image", fileId: "private-photo" };
  const scene = { elements: [rectangle, image], viewBackgroundColor: "#ffffff", gridModeEnabled: false };
  const content = { v: 1, paper: "blank", items: [], scene };
  const page = parsePage(JSON.stringify(content));

  assert.deepEqual(page, content);
  assert.deepEqual(photoIds(page), ["private-photo"]);
  assert.equal(isBlank(page), false);

  for (const change of [{ fileId: "../other" }, { link: "javascript:alert(1)" }, { type: "iframe" }])
    assert.throws(() => parsePage({ ...content, scene: { ...scene, elements: [{ ...image, ...change }] } }));

  const ink = { t: "ink", id: "a", tool: "pen", color: "#1d1d1f", size: 4, pts: [0, 0, 0.5, 100, 0, 0.5] };

  assert.deepEqual(parsePage({ v: 1, paper: "dots", items: [ink] }).items, [ink]);
});

test("page : contenu vérifié, page illisible ouverte vide", () => {
  assert.throws(() => parsePage({ v: 1, paper: "blank", items: [{ t: "ink", id: "x", tool: "pen", color: "red", size: 3, pts: [1, 2, 3] }] }));
  assert.throws(() => parsePage("{"));
  assert.equal(parsePage({ v: 1, paper: "dots", items: [] }).paper, "dots");
  assert.deepEqual(readPage(""), { v: 1, paper: "blank", items: [] });
});

test("titre : choisi, sinon la date", () => {
  assert.equal(displayTitle("  Visite  ", new Date()), "Visite");
  assert.equal(displayTitle("", new Date("2026-12-10T10:00:00Z")), "Note du 10 décembre");
  assert.equal(cleanTitle("a\n  b"), "a b");
  const now = new Date("2026-12-10T15:00:00Z");
  assert.equal(updatedLabel(new Date("2026-12-10T14:55:00Z"), now), "il y a 5 min");
  assert.equal(updatedLabel(new Date("2026-12-09T10:00:00Z"), now), "hier");
});
