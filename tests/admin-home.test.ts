import test from "node:test";
import assert from "node:assert/strict";
import { groupAdminTodos, type AdminTodo } from "../app/services/admin-home.server";

test("administration : une ligne par devis, chaque action et son lien sont conservés", () => {
  const common = { title: "Maison", group: "Martin", at: "2026-12-17" };
  const todos: AdminTodo[] = [
    { ...common, key: "invoice-4", projectId: 4, kind: "invoice", href: "/app/a-facturer?projet=4" },
    { ...common, key: "order-5", projectId: 5, kind: "order", href: "/app/commandes?projet=5" },
    { ...common, key: "order-4", projectId: 4, kind: "order", href: "/app/commandes?projet=4" },
    { ...common, key: "issue-4", kind: "issue", href: "/app/quotes/4#issues-panel-title" },
  ];
  const rows = groupAdminTodos(todos);
  assert.deepEqual(rows.map((row) => row.actions.map((a) => a.href)), [
    ["/app/a-facturer?projet=4", "/app/commandes?projet=4"],
    ["/app/commandes?projet=5"],
    ["/app/quotes/4#issues-panel-title"],
  ]);
});
