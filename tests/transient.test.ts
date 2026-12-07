import test from "node:test";
import assert from "node:assert/strict";
import { isTransientDbError } from "../app/lib/transient";

test("panne passagère de la base : reconnue, l'enregistrement se refait", () => {
  const pool = Object.assign(
    new Error("Timed out fetching a new connection from the connection pool."),
    { name: "PrismaClientInitializationError" },
  );
  assert.equal(isTransientDbError(pool), true);
  assert.equal(isTransientDbError({ code: "P2024", message: "" }), true);
  assert.equal(isTransientDbError(new Error("Le devis a changé. Rechargez-le avant de modifier.")), false);
  assert.equal(isTransientDbError(null), false);
});
