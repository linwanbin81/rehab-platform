CREATE TABLE observation_frames_0 (
    observation_id BIGINT PRIMARY KEY REFERENCES training_observation(id) ON DELETE CASCADE,
    frames_json CLOB NOT NULL,
    CONSTRAINT ck_frames_0_route CHECK (MOD(observation_id, 2) = 0)
);

CREATE TABLE observation_frames_1 (
    observation_id BIGINT PRIMARY KEY REFERENCES training_observation(id) ON DELETE CASCADE,
    frames_json CLOB NOT NULL,
    CONSTRAINT ck_frames_1_route CHECK (MOD(observation_id, 2) = 1)
);

INSERT INTO observation_frames_0(observation_id, frames_json)
SELECT id, frames_json FROM training_observation WHERE trainee_id IS NOT NULL AND MOD(id, 2) = 0;

INSERT INTO observation_frames_1(observation_id, frames_json)
SELECT id, frames_json FROM training_observation WHERE trainee_id IS NOT NULL AND MOD(id, 2) = 1;

CREATE ALIAS APPLY_REPORT_REVIEW FOR "edu.course.rehabnext.ReportReviewRoutine.apply";
