-- ============================================================================
-- Task 2 — Diagnostic SQL for the "zero Retail conversations" incident
-- Schema: verticals, agents, conversations (see exercise prompt)
-- Goal: verify data existence, find mismatched vertical assignments, and
--       identify recent changes — fast, under demo-time pressure.
-- ============================================================================


-- ----------------------------------------------------------------------------
-- QUERY 1 — Does the data exist at all, and under which vertical?
-- If Retail shows a healthy count here but the API returns [], the problem is
-- API *scoping/filtering*, not missing data. If Retail is 0 or the rows are
-- attached to Insurance, the load targeted the wrong vertical.
-- ----------------------------------------------------------------------------
SELECT
    v.name                              AS vertical,
    count(c.id)                         AS conversation_count,
    count(*) FILTER (WHERE c.created_at >= now() - interval '2 days') AS last_2_days
FROM verticals v
LEFT JOIN conversations c ON c.vertical_id = v.id
GROUP BY v.name
ORDER BY conversation_count DESC;


-- ----------------------------------------------------------------------------
-- QUERY 2 — Find mismatched / orphaned vertical assignments.
-- Catches the classic bug where conversations were seeded under the wrong
-- vertical (e.g. Insurance) or with a NULL vertical_id, and where a
-- conversation's vertical disagrees with its agent's vertical.
-- ----------------------------------------------------------------------------
SELECT
    c.id                                AS conversation_id,
    c.created_at,
    cv.name                             AS conversation_vertical,
    av.name                             AS agent_vertical,
    a.name                              AS agent_name
FROM conversations c
LEFT JOIN verticals cv ON cv.id = c.vertical_id
LEFT JOIN agents     a ON a.id  = c.agent_id
LEFT JOIN verticals av ON av.id = a.vertical_id
WHERE c.vertical_id IS NULL                    -- orphaned rows
   OR c.vertical_id IS DISTINCT FROM a.vertical_id  -- convo vs agent mismatch
ORDER BY c.created_at DESC
LIMIT 100;


-- ----------------------------------------------------------------------------
-- QUERY 3 — What changed recently? (identify yesterday's load + edits)
-- Confirms the SE's "I loaded them yesterday" claim and surfaces rows that were
-- updated after creation (possible re-mapping / accidental edit).
-- ----------------------------------------------------------------------------
SELECT
    v.name                              AS vertical,
    c.created_at::date                  AS load_date,
    count(*)                            AS rows_loaded,
    count(*) FILTER (WHERE c.updated_at > c.created_at) AS rows_edited_after_load
FROM conversations c
LEFT JOIN verticals v ON v.id = c.vertical_id
WHERE c.created_at >= now() - interval '3 days'
GROUP BY v.name, c.created_at::date
ORDER BY load_date DESC, vertical;


-- ----------------------------------------------------------------------------
-- BONUS — Sanity check the agent list the dashboard is showing.
-- Verifies whether the *active* agents belong to Retail or Insurance, which
-- directly explains the "wrong agents" symptom.
-- ----------------------------------------------------------------------------
SELECT v.name AS vertical, count(*) AS active_agents,
       array_agg(a.name ORDER BY a.name) AS agents
FROM agents a
JOIN verticals v ON v.id = a.vertical_id
WHERE a.active
GROUP BY v.name
ORDER BY v.name;


-- ----------------------------------------------------------------------------
-- REMEDIATION (only after confirming root cause with the queries above).
-- Re-map yesterday's mis-assigned Retail conversations to the Retail vertical.
-- Wrap in a transaction so it's reversible if the count looks wrong.
-- ----------------------------------------------------------------------------
-- BEGIN;
-- UPDATE conversations
-- SET    vertical_id = (SELECT id FROM verticals WHERE name = 'Retail'),
--        updated_at  = now()
-- WHERE  created_at::date = CURRENT_DATE - 1
--   AND  vertical_id IS DISTINCT FROM (SELECT id FROM verticals WHERE name = 'Retail');
-- -- verify the affected count, then:
-- COMMIT;  -- or ROLLBACK;

