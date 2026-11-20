-- MySQL 8.4 schema for the same business tables as the H2 V1 to V11 migrations.

CREATE TABLE training_observation (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    exercise_code VARCHAR(40) NOT NULL,
    training_side VARCHAR(5) NOT NULL CHECK (training_side IN ('LEFT', 'RIGHT')),
    evaluation_mode VARCHAR(7) NOT NULL CHECK (evaluation_mode IN ('observe', 'target')),
    target_json LONGTEXT,
    frames_json LONGTEXT NOT NULL,
    rules_version VARCHAR(32) NOT NULL,
    valid_frames INTEGER NOT NULL CHECK (valid_frames >= 0),
    total_frames INTEGER NOT NULL,
    interrupted_attempts INTEGER NOT NULL CHECK (interrupted_attempts >= 0),
    duration_seconds DOUBLE NOT NULL CHECK (duration_seconds >= 0),
    created_at TIMESTAMP(6) NOT NULL,
    CONSTRAINT ck_observation_frame_counts CHECK (total_frames >= valid_frames)
) ENGINE=InnoDB DEFAULT CHARACTER SET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

CREATE TABLE observation_repetition (
    observation_id BIGINT NOT NULL,
    repetition_number INTEGER NOT NULL CHECK (repetition_number > 0),
    peak_degrees DOUBLE NOT NULL,
    exercise_seconds DOUBLE NOT NULL,
    hold_seconds DOUBLE NOT NULL,
    start_seconds DOUBLE NOT NULL,
    end_seconds DOUBLE NOT NULL,
    amplitude_met BOOLEAN,
    tempo_met BOOLEAN,
    hold_met BOOLEAN,
    PRIMARY KEY (observation_id, repetition_number),
    FOREIGN KEY (observation_id) REFERENCES training_observation(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARACTER SET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

ALTER TABLE training_observation ADD COLUMN submission_key VARCHAR(80);

ALTER TABLE training_observation ADD COLUMN capture_digest CHAR(64);

ALTER TABLE training_observation ADD CONSTRAINT uq_observation_submission UNIQUE (submission_key);

ALTER TABLE training_observation ADD CONSTRAINT ck_observation_submission_digest
    CHECK ((submission_key IS NULL) = (capture_digest IS NULL));

CREATE TABLE workspace_account (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    username VARCHAR(64) NOT NULL UNIQUE,
    display_name VARCHAR(100) NOT NULL,
    account_role VARCHAR(7) NOT NULL CHECK (account_role IN ('ADMIN', 'GUIDE', 'TRAINEE')),
    password_salt CHAR(32) NOT NULL,
    password_hash CHAR(64) NOT NULL,
    enabled BOOLEAN NOT NULL DEFAULT TRUE
) ENGINE=InnoDB DEFAULT CHARACTER SET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

CREATE TABLE workspace_login_session (
    token_digest CHAR(64) PRIMARY KEY,
    account_id BIGINT NOT NULL,
    expires_at TIMESTAMP(6) NOT NULL,
    FOREIGN KEY (account_id) REFERENCES workspace_account(id)
) ENGINE=InnoDB DEFAULT CHARACTER SET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

CREATE INDEX ix_workspace_login_account ON workspace_login_session(account_id);

CREATE TABLE workspace_trainee (
    account_id BIGINT PRIMARY KEY,
    guide_id BIGINT,
    FOREIGN KEY (account_id) REFERENCES workspace_account(id),
    FOREIGN KEY (guide_id) REFERENCES workspace_account(id)
) ENGINE=InnoDB DEFAULT CHARACTER SET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

CREATE INDEX ix_workspace_trainee_guide ON workspace_trainee(guide_id);

CREATE TABLE workspace_assignment (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    trainee_id BIGINT NOT NULL,
    guide_id BIGINT,
    author_id BIGINT NOT NULL,
    created_at TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    FOREIGN KEY (trainee_id) REFERENCES workspace_trainee(account_id),
    FOREIGN KEY (guide_id) REFERENCES workspace_account(id),
    FOREIGN KEY (author_id) REFERENCES workspace_account(id)
) ENGINE=InnoDB DEFAULT CHARACTER SET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

CREATE TABLE workspace_baseline (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    trainee_id BIGINT NOT NULL,
    author_id BIGINT NOT NULL,
    training_side VARCHAR(5) NOT NULL CHECK (training_side IN ('LEFT', 'RIGHT')),
    note VARCHAR(2000) NOT NULL,
    created_at TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    FOREIGN KEY (trainee_id) REFERENCES workspace_trainee(account_id),
    FOREIGN KEY (author_id) REFERENCES workspace_account(id)
) ENGINE=InnoDB DEFAULT CHARACTER SET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

CREATE INDEX ix_workspace_baseline_trainee ON workspace_baseline(trainee_id, id);

CREATE TABLE workspace_plan (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    title VARCHAR(120) NOT NULL,
    trainee_id BIGINT NOT NULL,
    author_id BIGINT NOT NULL,
    baseline_id BIGINT,
    scheduled_date DATE NOT NULL,
    published_at TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    FOREIGN KEY (trainee_id) REFERENCES workspace_trainee(account_id),
    FOREIGN KEY (author_id) REFERENCES workspace_account(id),
    FOREIGN KEY (baseline_id) REFERENCES workspace_baseline(id)
) ENGINE=InnoDB DEFAULT CHARACTER SET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

CREATE INDEX ix_workspace_plan_trainee ON workspace_plan(trainee_id, scheduled_date, id);

CREATE TABLE workspace_plan_item (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    plan_id BIGINT NOT NULL,
    item_number INTEGER NOT NULL CHECK (item_number > 0),
    exercise_code VARCHAR(40) NOT NULL,
    training_side VARCHAR(5) NOT NULL CHECK (training_side IN ('LEFT', 'RIGHT')),
    evaluation_mode VARCHAR(7) NOT NULL CHECK (evaluation_mode IN ('observe', 'target')),
    sets INTEGER NOT NULL CHECK (sets BETWEEN 1 AND 20),
    reps INTEGER NOT NULL CHECK (reps BETWEEN 1 AND 100),
    rules_version VARCHAR(32) NOT NULL,
    angle_min DOUBLE,
    angle_max DOUBLE,
    cycle_min DOUBLE,
    cycle_max DOUBLE,
    hold_seconds DOUBLE,
    CONSTRAINT uq_workspace_plan_item_order UNIQUE (plan_id, item_number),
    CONSTRAINT ck_workspace_plan_item_target CHECK (
        (evaluation_mode = 'observe' AND angle_min IS NULL AND angle_max IS NULL
            AND cycle_min IS NULL AND cycle_max IS NULL AND hold_seconds IS NULL)
        OR (evaluation_mode = 'target' AND angle_min IS NOT NULL AND angle_max IS NOT NULL
            AND cycle_min IS NOT NULL AND cycle_max IS NOT NULL AND hold_seconds IS NOT NULL)
    ),
    FOREIGN KEY (plan_id) REFERENCES workspace_plan(id)
) ENGINE=InnoDB DEFAULT CHARACTER SET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

ALTER TABLE training_observation ADD COLUMN plan_item_id BIGINT, ADD FOREIGN KEY (plan_item_id) REFERENCES workspace_plan_item(id);

ALTER TABLE training_observation ADD COLUMN set_number INTEGER;

ALTER TABLE training_observation ADD COLUMN trainee_id BIGINT, ADD FOREIGN KEY (trainee_id) REFERENCES workspace_account(id);

ALTER TABLE training_observation ADD COLUMN review_status VARCHAR(12) NOT NULL DEFAULT 'PENDING'
    CHECK (review_status IN ('PENDING', 'IN_REVIEW', 'FINALIZED'));

ALTER TABLE training_observation ADD COLUMN review_note VARCHAR(2000) NOT NULL DEFAULT '';

ALTER TABLE training_observation ADD CONSTRAINT ck_observation_plan_link CHECK (
    (plan_item_id IS NULL AND set_number IS NULL AND trainee_id IS NULL)
    OR (plan_item_id IS NOT NULL AND set_number IS NOT NULL AND set_number > 0 AND trainee_id IS NOT NULL)
);

CREATE INDEX idx_observation_trainee_created ON training_observation(trainee_id, created_at);

CREATE INDEX idx_observation_plan_item ON training_observation(plan_item_id);

CREATE TABLE observation_event_review (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    observation_id BIGINT NOT NULL,
    repetition_number INTEGER NOT NULL,
    metric VARCHAR(9) NOT NULL CHECK (metric IN ('amplitude', 'tempo', 'hold')),
    decision VARCHAR(9) NOT NULL CHECK (decision IN ('CONFIRMED', 'DISMISSED')),
    note VARCHAR(2000) NOT NULL,
    author_id BIGINT NOT NULL,
    created_at TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    FOREIGN KEY (observation_id, repetition_number)
        REFERENCES observation_repetition(observation_id, repetition_number) ON DELETE CASCADE,
    FOREIGN KEY (author_id) REFERENCES workspace_account(id)
) ENGINE=InnoDB DEFAULT CHARACTER SET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

CREATE INDEX idx_observation_event_review ON observation_event_review(observation_id, repetition_number, metric, id);

CREATE TABLE observation_report_review (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    observation_id BIGINT NOT NULL,
    review_status VARCHAR(12) NOT NULL CHECK (review_status IN ('IN_REVIEW', 'FINALIZED')),
    note VARCHAR(2000) NOT NULL,
    author_id BIGINT NOT NULL,
    created_at TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    FOREIGN KEY (observation_id) REFERENCES training_observation(id) ON DELETE CASCADE,
    FOREIGN KEY (author_id) REFERENCES workspace_account(id)
) ENGINE=InnoDB DEFAULT CHARACTER SET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

CREATE INDEX idx_observation_report_review ON observation_report_review(observation_id, id);

ALTER TABLE training_observation ADD COLUMN demonstration_json LONGTEXT;

ALTER TABLE workspace_plan_item ADD COLUMN posture_json LONGTEXT;

ALTER TABLE training_observation ADD COLUMN shoulder_json LONGTEXT;

CREATE TABLE observation_posture_review (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    observation_id BIGINT NOT NULL,
    repetition_number INTEGER NOT NULL,
    metric VARCHAR(9) NOT NULL CHECK (metric IN ('elbow','trunk','shift')),
    decision VARCHAR(9) NOT NULL CHECK (decision IN ('CONFIRMED','DISMISSED')),
    note VARCHAR(2000) NOT NULL,
    author_id BIGINT NOT NULL,
    created_at TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    FOREIGN KEY (observation_id,repetition_number) REFERENCES observation_repetition(observation_id,repetition_number) ON DELETE CASCADE,
    FOREIGN KEY (author_id) REFERENCES workspace_account(id)
) ENGINE=InnoDB DEFAULT CHARACTER SET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

CREATE INDEX ix_posture_review_latest ON observation_posture_review(observation_id,repetition_number,metric,id);

CREATE TABLE training_exercise (
    code VARCHAR(40) PRIMARY KEY,
    title VARCHAR(100) NOT NULL
) ENGINE=InnoDB DEFAULT CHARACTER SET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

ALTER TABLE workspace_plan_item ADD CONSTRAINT fk_plan_exercise
    FOREIGN KEY (exercise_code) REFERENCES training_exercise(code);

CREATE INDEX idx_plan_exercise ON workspace_plan_item(exercise_code, plan_id);

ALTER TABLE training_observation ADD COLUMN repetition_count BIGINT NOT NULL DEFAULT 0 CHECK (repetition_count >= 0);

CREATE INDEX idx_report_review_order ON training_observation(review_status, created_at DESC, id DESC);

CREATE INDEX idx_report_latest_set ON training_observation(plan_item_id, set_number, id DESC);

CREATE INDEX idx_report_order ON training_observation(created_at DESC, id DESC);

CREATE TABLE observation_preview (
    observation_id BIGINT PRIMARY KEY,
    sample_seconds DOUBLE NOT NULL CHECK (sample_seconds >= 0),
    png LONGBLOB NOT NULL,
    FOREIGN KEY (observation_id) REFERENCES training_observation(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARACTER SET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

CREATE TABLE observation_archive (
    observation_id BIGINT PRIMARY KEY,
    archive_key CHAR(36) NOT NULL DEFAULT (UUID()) UNIQUE,
    archived_at TIMESTAMP(6),
    next_attempt_at TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    FOREIGN KEY (observation_id) REFERENCES training_observation(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARACTER SET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

CREATE INDEX idx_archive_pending ON observation_archive(archived_at, next_attempt_at, observation_id);

CREATE TABLE observation_frames_0 (
    observation_id BIGINT PRIMARY KEY,
    frames_json LONGTEXT NOT NULL,
    FOREIGN KEY (observation_id) REFERENCES training_observation(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARACTER SET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

CREATE TABLE observation_frames_1 (
    observation_id BIGINT PRIMARY KEY,
    frames_json LONGTEXT NOT NULL,
    FOREIGN KEY (observation_id) REFERENCES training_observation(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARACTER SET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

CREATE TABLE flower_session (
    trainee_id BIGINT NOT NULL,
    session_id CHAR(36) NOT NULL,
    cycles INTEGER NOT NULL CHECK (cycles BETWEEN 1 AND 6000),
    duration_ms INTEGER NOT NULL,
    created_at TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    PRIMARY KEY (trainee_id, session_id),
    CONSTRAINT ck_flower_duration CHECK (duration_ms BETWEEN cycles * 300 AND 1800000),
    FOREIGN KEY (trainee_id) REFERENCES workspace_trainee(account_id)
) ENGINE=InnoDB DEFAULT CHARACTER SET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

CREATE INDEX idx_flower_session_recent ON flower_session(trainee_id, created_at DESC, session_id DESC);

CREATE FUNCTION REPORT_COVERAGE(valid_total BIGINT, frame_total BIGINT)
RETURNS DOUBLE DETERMINISTIC NO SQL
RETURN ROUND(100.0 * valid_total / NULLIF(frame_total, 0), 1);

DELIMITER $$

CREATE PROCEDURE APPLY_REPORT_REVIEW(IN report_id BIGINT, IN next_status VARCHAR(12),
    IN review_text VARCHAR(2000), IN reviewer_id BIGINT)
MODIFIES SQL DATA
BEGIN
    UPDATE training_observation
    SET review_status = next_status, review_note = review_text
    WHERE id = report_id AND review_status <> 'FINALIZED';

    IF ROW_COUNT() <> 1 THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'The report is absent or already finalized.';
    END IF;

    INSERT INTO observation_report_review(observation_id, review_status, note, author_id)
    VALUES (report_id, next_status, review_text, reviewer_id);
END$$

CREATE TRIGGER repetition_count_insert AFTER INSERT ON observation_repetition
FOR EACH ROW
UPDATE training_observation SET repetition_count = repetition_count + 1 WHERE id = NEW.observation_id$$

CREATE TRIGGER repetition_count_delete AFTER DELETE ON observation_repetition
FOR EACH ROW
UPDATE training_observation SET repetition_count = repetition_count - 1 WHERE id = OLD.observation_id$$

CREATE TRIGGER repetition_count_move AFTER UPDATE ON observation_repetition
FOR EACH ROW
BEGIN
    IF OLD.observation_id <> NEW.observation_id THEN
        UPDATE training_observation SET repetition_count = repetition_count - 1 WHERE id = OLD.observation_id;
        UPDATE training_observation SET repetition_count = repetition_count + 1 WHERE id = NEW.observation_id;
    END IF;
END$$

-- Parity is enforced by triggers so both foreign keys can retain ON DELETE CASCADE.
CREATE TRIGGER frames_even_insert BEFORE INSERT ON observation_frames_0
FOR EACH ROW
BEGIN
    IF MOD(NEW.observation_id, 2) <> 0 THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Even observation ID required.';
    END IF;
END$$

CREATE TRIGGER frames_even_update BEFORE UPDATE ON observation_frames_0
FOR EACH ROW
BEGIN
    IF MOD(NEW.observation_id, 2) <> 0 THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Even observation ID required.';
    END IF;
END$$

CREATE TRIGGER frames_odd_insert BEFORE INSERT ON observation_frames_1
FOR EACH ROW
BEGIN
    IF MOD(NEW.observation_id, 2) <> 1 THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Odd observation ID required.';
    END IF;
END$$

CREATE TRIGGER frames_odd_update BEFORE UPDATE ON observation_frames_1
FOR EACH ROW
BEGIN
    IF MOD(NEW.observation_id, 2) <> 1 THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Odd observation ID required.';
    END IF;
END$$

DELIMITER ;
