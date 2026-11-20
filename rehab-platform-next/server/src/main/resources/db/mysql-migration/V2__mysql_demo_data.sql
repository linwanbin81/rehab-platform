-- Seed only an empty workspace, including when advancing an imported schema.

INSERT INTO training_exercise(code, title)
SELECT catalog.code, catalog.title
FROM (
    SELECT 'assisted_abduction' AS code, '立位辅助外展' AS title
    UNION ALL SELECT 'pulley_flexion' AS code, '牵引辅助前屈' AS title
    UNION ALL SELECT 'supported_elbow' AS code, '肘关节力量训练' AS title
    UNION ALL SELECT 'shoulder_flexion' AS code, '肩前屈' AS title
    UNION ALL SELECT 'shoulder_abduction' AS code, '肩外展' AS title
    UNION ALL SELECT 'elbow_flexion' AS code, '肘屈伸' AS title
) catalog
WHERE NOT EXISTS (SELECT 1 FROM training_exercise);

SET @seed_workspace = NOT EXISTS (SELECT 1 FROM workspace_account);

INSERT INTO workspace_account (username, display_name, account_role, password_salt, password_hash)
SELECT demo.username, demo.display_name, demo.account_role, demo.password_salt, demo.password_hash
FROM (
    SELECT 'admin' AS username, '演示管理员' AS display_name, 'ADMIN' AS account_role, '99fb54c45ada4afcc1f7ca874362dc3a' AS password_salt, 'd91caabea38424d7ee38182f50f2cbd63f7dc0702bc8c8123724b468aed1c272' AS password_hash
    UNION ALL SELECT 'teacher', '指导者林老师', 'GUIDE', 'a848d15c2dbe937f5d571b75a3f87060', '17ad51e2e9c390e65a7d68363063cac837d20310f477f9d595216c4b600843a4'
    UNION ALL SELECT 'teacher2', '指导者周老师', 'GUIDE', 'cabeef4361f63cfa5372eb03e8426837', 'fb7967384161e9a17a33f875a660cc495236e940bee0cc5e13f0b8e2bfe2ef34'
    UNION ALL SELECT 'trainee', '训练者小陈', 'TRAINEE', '9b4960e69de1b62f6982d8d9da25358d', '1e272fbdafc97af22bad6d43651d43607844bb3a8f0d9716e4449eaf948ee084'
    UNION ALL SELECT 'trainee2', '训练者小杨', 'TRAINEE', '27418d7d7ddc8f95cf0d3d39f4442078', '9ee4738e730579f5d7fb6e2fff49be91aa82d54f72fc42d7ea6953ff8d9f1750'
) demo
WHERE @seed_workspace;

INSERT INTO workspace_trainee (account_id, guide_id)
SELECT trainee.id, guide.id
FROM workspace_account trainee
JOIN workspace_account guide ON (trainee.username = 'trainee' AND guide.username = 'teacher')
    OR (trainee.username = 'trainee2' AND guide.username = 'teacher2')
WHERE @seed_workspace;

INSERT INTO workspace_assignment (trainee_id, guide_id, author_id)
SELECT trainee.account_id, trainee.guide_id, admin.id
FROM workspace_trainee trainee CROSS JOIN workspace_account admin
WHERE admin.username = 'admin'
AND @seed_workspace;

INSERT INTO workspace_plan (title, trainee_id, author_id, scheduled_date)
SELECT '肘屈伸观察练习', trainee.id, guide.id, CURRENT_DATE
FROM workspace_account trainee CROSS JOIN workspace_account guide
WHERE trainee.username = 'trainee' AND guide.username = 'teacher'
AND @seed_workspace;

INSERT INTO workspace_plan_item (plan_id, item_number, exercise_code, training_side, evaluation_mode, sets, reps, rules_version)
SELECT id, 1, 'elbow_flexion', 'RIGHT', 'observe', 1, 5, 'camera-rules-1'
FROM workspace_plan
WHERE @seed_workspace;

INSERT INTO workspace_plan (title, trainee_id, author_id, scheduled_date)
SELECT '视频引导练习（演示·仅观察）', trainee.id, profile.guide_id, CURRENT_DATE
FROM workspace_account trainee
JOIN workspace_trainee profile ON profile.account_id = trainee.id
JOIN workspace_account guide ON guide.id = profile.guide_id
WHERE trainee.username = 'trainee' AND trainee.enabled = TRUE
  AND guide.enabled = TRUE AND guide.account_role = 'GUIDE'
AND @seed_workspace;

INSERT INTO workspace_plan_item
    (plan_id, item_number, exercise_code, training_side, evaluation_mode, sets, reps, rules_version)
SELECT plan.id, actions.item_number, actions.exercise_code, 'RIGHT', 'observe', 1, 5, 'camera-rules-2'
FROM workspace_plan plan
JOIN workspace_account trainee ON trainee.id = plan.trainee_id
CROSS JOIN (
    SELECT 1 AS item_number, 'assisted_abduction' AS exercise_code
    UNION ALL SELECT 2, 'pulley_flexion'
    UNION ALL SELECT 3, 'supported_elbow'
) AS actions
WHERE trainee.username = 'trainee' AND plan.title = '视频引导练习（演示·仅观察）'
AND @seed_workspace;
