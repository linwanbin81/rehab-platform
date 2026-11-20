-- Run only against the empty, isolated database created by benchmark.py.
INSERT INTO training_observation
    (id, exercise_code, training_side, evaluation_mode, frames_json, rules_version, valid_frames,
     total_frames, interrupted_attempts, duration_seconds, created_at, plan_item_id, set_number, trainee_id)
SELECT 1000 + n.x, i.exercise_code, i.training_side, i.evaluation_mode, '[]', i.rules_version,
       0, 1, 0, 0, DATEADD('SECOND', n.x, TIMESTAMP WITH TIME ZONE '2026-01-01 00:00:00+00'),
       i.id, 1, p.trainee_id
FROM SYSTEM_RANGE(1, 200000) n
CROSS JOIN workspace_plan p JOIN workspace_plan_item i ON i.plan_id = p.id
WHERE p.title = '肘屈伸观察练习';

INSERT INTO observation_frames_0(observation_id, frames_json)
SELECT id, '[{"time":0,"width":640,"height":480,"poses":0,"points":[]}]'
FROM training_observation WHERE MOD(id, 2) = 0;

INSERT INTO observation_frames_1(observation_id, frames_json)
SELECT id, '[{"time":0,"width":640,"height":480,"poses":0,"points":[]}]'
FROM training_observation WHERE MOD(id, 2) = 1;

INSERT INTO observation_archive(observation_id)
SELECT id FROM training_observation;
