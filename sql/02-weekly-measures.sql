-- One row per week, shop and measure: the result, and how many records it rests on.
-- CROSS JOIN builds every week and shop first, so a shop that sent nothing still
-- appears (with 0 records) instead of vanishing.
CREATE VIEW weekly_measures AS

-- Average of the days we have, against the daily target. A missing day is not a day of zero sales.
SELECT w.week_start, s.shop, 'sales' AS measure,
       AVG(f.sales_ngn) / s.daily_target_ngn AS result,
       COUNT(f.row_id) AS records
FROM weeks w
CROSS JOIN shops s
LEFT JOIN sales f ON f.shop = s.shop AND f.day BETWEEN w.week_start AND date(w.week_start, '+6 days')
GROUP BY w.week_start, s.shop

UNION ALL

-- Share of checked items that were on the shelf.
SELECT w.week_start, s.shop, 'stock',
       1 - SUM(f.items_out) * 1.0 / SUM(f.items_checked),
       COUNT(f.row_id)
FROM weeks w
CROSS JOIN shops s
LEFT JOIN stock f ON f.shop = s.shop AND f.day BETWEEN w.week_start AND date(w.week_start, '+6 days')
GROUP BY w.week_start, s.shop

UNION ALL

-- Share of deliveries that came by their due date. Not here yet counts as late.
SELECT w.week_start, s.shop, 'deliveries',
       AVG(CASE WHEN f.row_id IS NULL THEN NULL WHEN f.arrived <= f.due THEN 1.0 ELSE 0.0 END),
       COUNT(f.row_id)
FROM weeks w
CROSS JOIN shops s
LEFT JOIN deliveries f ON f.shop = s.shop AND f.due BETWEEN w.week_start AND date(w.week_start, '+6 days')
GROUP BY w.week_start, s.shop;
