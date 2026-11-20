CREATE TABLE flower_session (
    trainee_id BIGINT NOT NULL REFERENCES workspace_trainee(account_id),
    session_id UUID NOT NULL,
    cycles INTEGER NOT NULL CHECK (cycles BETWEEN 1 AND 6000),
    duration_ms INTEGER NOT NULL CHECK (duration_ms BETWEEN cycles * 300 AND 1800000),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (trainee_id, session_id)
);

CREATE INDEX idx_flower_session_recent ON flower_session(trainee_id, created_at DESC, session_id DESC);
