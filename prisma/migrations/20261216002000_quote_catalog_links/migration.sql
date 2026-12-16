-- Index relationnel du devis courant. Les anciennes révisions restent figées.
CREATE TABLE "QuoteCatalogLink" (
  "quoteId" INTEGER NOT NULL REFERENCES "Quote"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "vendor" TEXT NOT NULL,
  "variantId" TEXT NOT NULL,
  "sku" TEXT NOT NULL,
  PRIMARY KEY ("quoteId", "vendor", "variantId", "sku")
);
CREATE INDEX "QuoteCatalogLink_vendor_idx" ON "QuoteCatalogLink" ("vendor");
CREATE INDEX "QuoteCatalogLink_variantId_idx" ON "QuoteCatalogLink" ("variantId");

-- Lignes, alternatives, composants de lots et options. Aucune copie des prix.
CREATE FUNCTION quote_catalog_links(payload text)
RETURNS TABLE(vendor text, variant text, sku text)
LANGUAGE sql IMMUTABLE AS $$
  WITH doc AS (
    -- Convertir le résultat du CASE pour que le planificateur ne puisse pas
    -- convertir un brouillon tronqué avant le contrôle, même avec un littéral.
    SELECT (CASE WHEN payload ~ '^[[:space:]]*\{' AND pg_input_is_valid(payload, 'jsonb')
                 THEN payload END)::jsonb AS data
  ), lines AS (
    SELECT jsonb_path_query(data, path) AS item
    FROM doc, unnest(ARRAY[
      '$.groups[*].items[*]', '$.groups[*].items[*].parts[*]',
      '$.extras[*]', '$.extras[*].parts[*]'
    ]::jsonpath[]) AS path
  ), refs AS (
    SELECT coalesce(trim(item->>'vendor'), '') AS vendor,
           coalesce(item->>'variantId', '') AS variant,
           coalesce(trim(item->>'sku'), '') AS sku
    FROM lines
  )
  SELECT DISTINCT vendor, variant, sku FROM refs
  WHERE (vendor <> '' OR variant <> '')
    AND octet_length(vendor || variant || sku) <= 2500
$$;

INSERT INTO "QuoteCatalogLink"
SELECT q.id, ref.* FROM "Quote" q CROSS JOIN LATERAL quote_catalog_links(q.state) ref;

CREATE FUNCTION sync_quote_catalog_links() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.state IS NOT DISTINCT FROM OLD.state THEN RETURN NEW; END IF;
  DELETE FROM "QuoteCatalogLink" WHERE "quoteId" = NEW.id;
  INSERT INTO "QuoteCatalogLink" SELECT NEW.id, ref.* FROM quote_catalog_links(NEW.state) ref;
  RETURN NEW;
END $$;

CREATE TRIGGER quote_catalog_sync AFTER INSERT OR UPDATE OF state ON "Quote"
FOR EACH ROW EXECUTE FUNCTION sync_quote_catalog_links();
