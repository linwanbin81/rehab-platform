CREATE TABLE observation_archive (
    observation_id BIGINT PRIMARY KEY REFERENCES training_observation(id) ON DELETE CASCADE,
    archive_key UUID DEFAULT RANDOM_UUID() NOT NULL UNIQUE,
    archived_at TIMESTAMP WITH TIME ZONE,
    next_attempt_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX idx_archive_pending ON observation_archive(archived_at, next_attempt_at, observation_id);

INSERT INTO observation_archive(observation_id)
SELECT id FROM training_observation WHERE trainee_id IS NOT NULL;
