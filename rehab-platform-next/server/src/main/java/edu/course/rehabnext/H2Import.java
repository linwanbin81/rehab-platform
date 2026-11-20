package edu.course.rehabnext;

import org.flywaydb.core.Flyway;

import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Types;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

final class H2Import {
    // Parent tables precede their children so all foreign keys stay active during import.
    private static final List<String> TABLES = List.of(
            "workspace_account", "workspace_trainee", "workspace_assignment", "workspace_baseline",
            "training_exercise", "workspace_plan", "workspace_plan_item", "training_observation",
            "observation_repetition", "observation_event_review", "observation_posture_review",
            "observation_report_review", "observation_frames_0", "observation_frames_1",
            "observation_preview", "observation_archive", "flower_session");
    private static final String MYSQL_MIGRATIONS = "classpath:db/mysql-migration";

    private H2Import() {}

    static void run(String file) throws SQLException {
        Path sourceFile = Path.of(file).toAbsolutePath().normalize();
        String path = sourceFile.toString().replace('\\', '/');
        if (!path.endsWith(".mv.db") || path.contains(";") || !Files.isRegularFile(sourceFile)) {
            throw new IllegalArgumentException("Specify an existing H2 .mv.db file.");
        }
        String url = System.getenv("REHAB_MYSQL_URL");
        if (url == null || !url.startsWith("jdbc:mysql:")) {
            throw new IllegalArgumentException("Set REHAB_MYSQL_URL to a new, empty MySQL schema.");
        }
        String user = System.getenv().getOrDefault("REHAB_MYSQL_USER", "rehab_app");
        String password = System.getenv().getOrDefault("REHAB_MYSQL_PASSWORD", "");
        String sourceUrl = "jdbc:h2:file:" + path.substring(0, path.length() - ".mv.db".length())
                + ";IFEXISTS=TRUE;ACCESS_MODE_DATA=r";

        try (var source = DriverManager.getConnection(sourceUrl, "sa", "")) {
            migrate(url, user, password, true);
            try (var target = DriverManager.getConnection(url, user, password)) {
                target.setAutoCommit(false);
                try {
                    requireEmpty(target);
                    for (String table : TABLES) {
                        if (table.equals("flower_session") && !tableExists(source, table)) continue;
                        long copied = copy(source, target, table);
                        if (rowCount(target, table) != copied) throw new SQLException("Row count mismatch for " + table);
                        System.out.println(table + ": " + copied);
                    }
                    verifyRepetitionCounts(target);
                    target.commit();
                } catch (SQLException | RuntimeException error) {
                    target.rollback();
                    throw error;
                }
            }
        }
        migrate(url, user, password, false);
        System.out.println("H2 import complete. Sign in again to start a new session.");
    }

    private static void migrate(String url, String user, String password, boolean schemaOnly) {
        var config = Flyway.configure().dataSource(url, user, password).locations(MYSQL_MIGRATIONS);
        if (schemaOnly) config.target("1");
        config.load().migrate();
    }

    private static void requireEmpty(Connection target) throws SQLException {
        var tables = new ArrayList<>(TABLES);
        tables.add("workspace_login_session");
        for (String table : tables) {
            if (rowCount(target, table) != 0) throw new SQLException("Target contains existing data in " + table);
        }
    }

    private static boolean tableExists(Connection source, String table) throws SQLException {
        try (var rows = source.getMetaData().getTables(null, "PUBLIC", table.toUpperCase(Locale.ROOT), null)) {
            return rows.next();
        }
    }

    private static long copy(Connection source, Connection target, String table) throws SQLException {
        try (var read = source.createStatement(); var rows = read.executeQuery("SELECT * FROM " + table)) {
            var info = rows.getMetaData();
            var columns = new ArrayList<Column>();
            for (int index = 1; index <= info.getColumnCount(); index++) {
                String name = info.getColumnName(index).toLowerCase(Locale.ROOT);
                // The MySQL repetition trigger rebuilds this value as repetitions are copied.
                if (table.equals("training_observation") && name.equals("repetition_count")) continue;
                if (!name.matches("[a-z][a-z0-9_]*")) throw new SQLException("Unexpected source column: " + name);
                columns.add(new Column(index, name, info.getColumnType(index), info.getColumnTypeName(index)));
            }
            var names = columns.stream().map(Column::name).toList();
            var placeholders = java.util.Collections.nCopies(columns.size(), "?");
            String insert = "INSERT INTO " + table + " (" + String.join(", ", names) + ") VALUES ("
                    + String.join(", ", placeholders) + ")";
            long count = 0;
            try (var write = target.prepareStatement(insert)) {
                while (rows.next()) {
                    int parameter = 1;
                    for (Column column : columns) write.setObject(parameter++, column.read(rows));
                    write.executeUpdate();
                    count++;
                }
            }
            return count;
        }
    }

    private record Column(int index, String name, int type, String typeName) {
        Object read(ResultSet rows) throws SQLException {
            if ("UUID".equals(typeName)) return rows.getString(index);
            return switch (type) {
                case Types.CLOB, Types.NCLOB -> rows.getString(index);
                case Types.BLOB, Types.BINARY, Types.VARBINARY, Types.LONGVARBINARY -> rows.getBytes(index);
                default -> rows.getObject(index);
            };
        }
    }

    private static long rowCount(Connection connection, String table) throws SQLException {
        try (var statement = connection.createStatement();
             var row = statement.executeQuery("SELECT COUNT(*) FROM " + table)) {
            row.next();
            return row.getLong(1);
        }
    }

    private static void verifyRepetitionCounts(Connection target) throws SQLException {
        try (var statement = target.createStatement();
             var rows = statement.executeQuery("""
                     SELECT o.id FROM training_observation o
                     WHERE o.repetition_count <> (SELECT COUNT(*) FROM observation_repetition r WHERE r.observation_id = o.id)
                     LIMIT 1
                     """)) {
            if (rows.next()) throw new SQLException("Repetition count mismatch for report " + rows.getLong(1));
        }
    }
}
