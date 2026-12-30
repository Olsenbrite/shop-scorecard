-- rows_used is counted from the clean tables, not from the action column,
-- so this comparison can really fail. The build stops if it does.
CREATE VIEW row_balance AS
SELECT export,
       COUNT(*) AS rows_in,
       CASE export
         WHEN 'sales' THEN (SELECT COUNT(*) FROM sales)
         WHEN 'stock' THEN (SELECT COUNT(*) FROM stock)
         WHEN 'deliveries' THEN (SELECT COUNT(*) FROM deliveries)
       END AS rows_used,
       SUM(action = 'corrected') AS rows_corrected,
       SUM(action = 'excluded') AS rows_excluded
FROM import_rows
GROUP BY export;

-- Days with no usable row. No row arrived, or the one that did was excluded.
CREATE VIEW missing_days AS
WITH calendar AS (
  SELECT date(week_start, '+' || n.column1 || ' days') AS day, week_start
  FROM weeks
  CROSS JOIN (VALUES (0), (1), (2), (3), (4), (5), (6)) n
)
SELECT 'sales' AS export, c.week_start, s.shop, c.day FROM calendar c CROSS JOIN shops s
WHERE NOT EXISTS (SELECT 1 FROM sales f WHERE f.shop = s.shop AND f.day = c.day)
UNION ALL
SELECT 'stock', c.week_start, s.shop, c.day FROM calendar c CROSS JOIN shops s
WHERE NOT EXISTS (SELECT 1 FROM stock f WHERE f.shop = s.shop AND f.day = c.day);

-- Everything a reader should know about, in one list.
CREATE VIEW data_quality AS
SELECT action, file, line, raw, reason FROM import_rows WHERE action <> 'used'
UNION ALL
SELECT 'missing', week_start || '-' || export || '.csv', NULL, shop || ', ' || day,
       'No usable ' || export || ' row for this day. It is left out of the average, not counted as zero'
FROM missing_days;
