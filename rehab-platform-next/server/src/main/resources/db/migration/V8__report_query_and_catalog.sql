CREATE TABLE training_exercise (
    code VARCHAR(40) PRIMARY KEY,
    title VARCHAR(100) NOT NULL
);

INSERT INTO training_exercise(code, title) VALUES
    ('assisted_abduction', '立位辅助外展'),
    ('pulley_flexion', '牵引辅助前屈'),
    ('supported_elbow', '肘关节力量训练'),
    ('shoulder_flexion', '肩前屈'),
    ('shoulder_abduction', '肩外展'),
    ('elbow_flexion', '肘屈伸');

ALTER TABLE workspace_plan_item ADD CONSTRAINT fk_plan_exercise
    FOREIGN KEY (exercise_code) REFERENCES training_exercise(code);
CREATE INDEX idx_plan_exercise ON workspace_plan_item(exercise_code, plan_id);

ALTER TABLE training_observation ADD COLUMN repetition_count BIGINT NOT NULL DEFAULT 0 CHECK (repetition_count >= 0);
UPDATE training_observation o SET repetition_count =
    (SELECT COUNT(*) FROM observation_repetition r WHERE r.observation_id = o.id);

CREATE TRIGGER refresh_observation_repetition_count
    AFTER INSERT, UPDATE, DELETE ON observation_repetition
    FOR EACH ROW CALL "edu.course.rehabnext.RepetitionCountTrigger";

CREATE ALIAS REPORT_COVERAGE FOR "edu.course.rehabnext.ReportAnalytics.coverage";
CREATE INDEX idx_report_review_order ON training_observation(review_status, created_at DESC, id DESC);
CREATE INDEX idx_report_latest_set ON training_observation(plan_item_id, set_number, id DESC);
CREATE INDEX idx_report_order ON training_observation(created_at DESC, id DESC);

CREATE TABLE observation_preview (
    observation_id BIGINT PRIMARY KEY REFERENCES training_observation(id) ON DELETE CASCADE,
    sample_seconds DOUBLE PRECISION NOT NULL CHECK (sample_seconds >= 0),
    png BINARY LARGE OBJECT NOT NULL
);
