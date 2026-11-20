package edu.course.rehabnext;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;

import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

import static edu.course.rehabnext.WorkspaceAuth.TRAINEE;
import static edu.course.rehabnext.WorkspaceAuth.requireRole;
import static org.springframework.http.HttpStatus.CONFLICT;

@Service
class FlowerSessions {
    private static final int MAX_DURATION_MS = 30 * 60_000;
    private static final int MIN_CYCLE_MS = 300;
    private static final RowMapper<Session> READ = (row, index) -> new Session(
            UUID.fromString(row.getString("session_id")), row.getInt("cycles"), row.getInt("duration_ms"),
            row.getObject("created_at", OffsetDateTime.class));

    private final JdbcTemplate jdbc;

    FlowerSessions(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    record Summary(Integer cycles, Integer durationMs) {}
    record Session(UUID sessionId, int cycles, int durationMs, OffsetDateTime createdAt) {}

    List<Session> recent(WorkspaceAuth.Actor actor) {
        requireRole(actor, TRAINEE);
        return jdbc.query("""
                SELECT session_id, cycles, duration_ms, created_at FROM flower_session
                WHERE trainee_id = ? ORDER BY created_at DESC, session_id DESC LIMIT 10
                """, READ, actor.id());
    }

    Session save(WorkspaceAuth.Actor actor, UUID id, Summary summary) {
        requireRole(actor, TRAINEE);
        Integer cycles = summary.cycles();
        Integer duration = summary.durationMs();
        if (cycles == null || cycles < 1 || duration == null || duration > MAX_DURATION_MS
                || duration < (long) cycles * MIN_CYCLE_MS) {
            throw new IllegalArgumentException("请完成至少一次手势开合后再保存。");
        }

        try {
            jdbc.update("""
                    INSERT INTO flower_session (trainee_id, session_id, cycles, duration_ms)
                    VALUES (?, ?, ?, ?)
                    """, actor.id(), id.toString(), cycles, duration);
        } catch (DuplicateKeyException retry) {
            Session existing = find(actor.id(), id);
            if (existing.cycles() == cycles && existing.durationMs() == duration) return existing;
            throw new ResponseStatusException(CONFLICT, "这次互动已经保存，提交内容与已存记录不同。");
        }
        return find(actor.id(), id);
    }

    private Session find(long traineeId, UUID id) {
        return jdbc.queryForObject("""
                SELECT session_id, cycles, duration_ms, created_at FROM flower_session
                WHERE trainee_id = ? AND session_id = ?
                """, READ, traineeId, id.toString());
    }
}
