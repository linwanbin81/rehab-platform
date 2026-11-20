package edu.course.rehabnext;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

@Repository
class CaptureFrames {
    private final JdbcTemplate database;
    CaptureFrames(JdbcTemplate database) { this.database = database; }

    void insert(long id, String frames) {
        database.update("INSERT INTO " + table(id) + " (observation_id, frames_json) VALUES (?, ?)", id, frames);
    }

    String read(long id) {
        return database.queryForObject("SELECT frames_json FROM " + table(id) + " WHERE observation_id = ?", String.class, id);
    }

    private String table(long id) {
        return id % 2 == 0 ? "observation_frames_0" : "observation_frames_1";
    }
}
