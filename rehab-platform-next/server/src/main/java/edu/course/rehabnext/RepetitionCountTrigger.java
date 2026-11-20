package edu.course.rehabnext;

import org.h2.api.Trigger;

import java.sql.Connection;
import java.sql.SQLException;
import java.util.Objects;

public final class RepetitionCountTrigger implements Trigger {
    @Override
    public void fire(Connection connection, Object[] oldRow, Object[] newRow) throws SQLException {
        Object before = oldRow == null ? null : oldRow[0];
        Object after = newRow == null ? null : newRow[0];
        if (Objects.equals(before, after)) return;
        if (before != null) adjust(connection, before, -1);
        if (after != null) adjust(connection, after, 1);
    }

    private void adjust(Connection connection, Object observationId, int delta) throws SQLException {
        try (var statement = connection.prepareStatement(
                "UPDATE training_observation SET repetition_count = repetition_count + ? WHERE id = ?")) {
            statement.setInt(1, delta);
            statement.setObject(2, observationId);
            statement.executeUpdate();
        }
    }
}
