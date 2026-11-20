package edu.course.rehabnext;

import java.sql.Connection;
import java.sql.SQLException;

public final class ReportReviewRoutine {
    private ReportReviewRoutine() {}

    public static void apply(Connection connection, long reportId, String status, String note, long authorId) throws SQLException {
        try (var update = connection.prepareStatement("""
                UPDATE training_observation SET review_status = ?, review_note = ?
                WHERE id = ? AND review_status <> 'FINALIZED'
                """)) {
            update.setString(1, status);
            update.setString(2, note);
            update.setLong(3, reportId);
            if (update.executeUpdate() != 1) throw new SQLException("The report is absent or already finalized.");
        }
        try (var history = connection.prepareStatement("""
                INSERT INTO observation_report_review(observation_id, review_status, note, author_id)
                VALUES (?, ?, ?, ?)
                """)) {
            history.setLong(1, reportId);
            history.setString(2, status);
            history.setString(3, note);
            history.setLong(4, authorId);
            history.executeUpdate();
        }
    }
}
