-- Course demo tasks only: no clinical ranges or loads are assigned automatically.
-- Preserve the old free-motion plan and its historical reports.
INSERT INTO workspace_plan (title, trainee_id, author_id, scheduled_date)
SELECT '视频引导练习（演示·仅观察）', trainee.id, profile.guide_id, CURRENT_DATE
FROM workspace_account trainee
JOIN workspace_trainee profile ON profile.account_id = trainee.id
JOIN workspace_account guide ON guide.id = profile.guide_id
WHERE trainee.username = 'trainee' AND trainee.enabled = TRUE
  AND guide.enabled = TRUE AND guide.account_role = 'GUIDE';

INSERT INTO workspace_plan_item
    (plan_id, item_number, exercise_code, training_side, evaluation_mode, sets, reps, rules_version)
SELECT plan.id, actions.item_number, actions.exercise_code, 'RIGHT', 'observe', 1, 5, 'camera-rules-2'
FROM workspace_plan plan
JOIN workspace_account trainee ON trainee.id = plan.trainee_id
CROSS JOIN (VALUES (1, 'assisted_abduction'), (2, 'pulley_flexion'), (3, 'supported_elbow'))
    AS actions(item_number, exercise_code)
WHERE trainee.username = 'trainee' AND plan.title = '视频引导练习（演示·仅观察）';
