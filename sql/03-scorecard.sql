-- Turn each result into 0 to 100 points: 0 at zero_at, 100 at target, a straight line between.
-- Too few records leaves points NULL, which means "unknown" and is never the same as 0.
CREATE VIEW measure_points AS
SELECT w.week_start, w.shop, w.measure, w.result, w.records, m.weight, m.target, m.min_records,
       CASE WHEN w.records >= m.min_records
            THEN 100.0 * MIN(1, MAX(0, (w.result - m.zero_at) / (m.target - m.zero_at)))
       END AS points
FROM weekly_measures w
JOIN measures m ON m.measure = w.measure;

CREATE VIEW scorecard AS
WITH scored AS (
  -- COUNT(points) skips NULLs, so a shop gets a score only when every measure has points.
  SELECT week_start, shop,
         CASE WHEN COUNT(points) = COUNT(*)
              THEN ROUND(SUM(points * weight) / SUM(weight), 1)
         END AS score
  FROM measure_points
  GROUP BY week_start, shop
)
SELECT week_start, shop, score,
       -- NULL when either week has no score, so no change is invented.
       ROUND(score - LAG(score) OVER (PARTITION BY shop ORDER BY week_start), 1) AS change,
       -- Equal scores share a rank and the next rank is skipped: 1, 2, 2, 4.
       CASE WHEN score IS NOT NULL
            THEN RANK() OVER (PARTITION BY week_start ORDER BY score DESC NULLS LAST)
       END AS rank
FROM scored;
