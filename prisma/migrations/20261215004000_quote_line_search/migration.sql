-- Recherche par ligne de devis : référence, modèle et marque dans une colonne.
ALTER TABLE "Quote" ADD COLUMN "lineSearch" TEXT NOT NULL DEFAULT '';
ALTER TABLE "Revision" ADD COLUMN "lineSearch" TEXT NOT NULL DEFAULT '';

UPDATE "Quote" q SET "lineSearch" = (
  SELECT COALESCE(string_agg(DISTINCT v, E'\n'), '')
  FROM (
    SELECT jsonb_path_query(q."state"::jsonb, p) #>> '{}' AS v
    FROM unnest(ARRAY[
      '$.groups[*].items[*].sku', '$.groups[*].items[*].name', '$.groups[*].items[*].vendor',
      '$.groups[*].items[*].parts[*].sku', '$.groups[*].items[*].parts[*].name', '$.groups[*].items[*].parts[*].vendor',
      '$.extras[*].sku', '$.extras[*].name', '$.extras[*].vendor'
    ]::jsonpath[]) AS p
  ) f
  WHERE v IS NOT NULL AND v <> ''
)
WHERE q."state" IS JSON;

UPDATE "Revision" r SET "lineSearch" = (
  SELECT COALESCE(string_agg(DISTINCT v, E'\n'), '')
  FROM (
    SELECT jsonb_path_query(r."state"::jsonb, p) #>> '{}' AS v
    FROM unnest(ARRAY[
      '$.groups[*].items[*].sku', '$.groups[*].items[*].name', '$.groups[*].items[*].vendor',
      '$.groups[*].items[*].parts[*].sku', '$.groups[*].items[*].parts[*].name', '$.groups[*].items[*].parts[*].vendor',
      '$.extras[*].sku', '$.extras[*].name', '$.extras[*].vendor'
    ]::jsonpath[]) AS p
  ) f
  WHERE v IS NOT NULL AND v <> ''
)
WHERE r."state" IS JSON;
