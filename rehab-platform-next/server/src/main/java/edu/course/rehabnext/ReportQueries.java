package edu.course.rehabnext;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;

import static edu.course.rehabnext.Observation.ReviewStatus;
import static edu.course.rehabnext.Observation.Summary;

@Repository
class ReportQueries {
    private static final String SOURCE = " FROM training_observation o ";
    private static final String DIMENSIONS = """
            JOIN workspace_plan_item i ON i.id = o.plan_item_id
            JOIN workspace_plan p ON p.id = i.plan_id
            JOIN workspace_account a ON a.id = o.trainee_id
            """;
    private static final String FIELDS = """
            o.id, o.plan_item_id, o.set_number, o.trainee_id, a.display_name, p.title,
            o.exercise_code, o.training_side, o.evaluation_mode, o.created_at, o.review_status, o.repetition_count
            """;
    private static final String ORDER = " ORDER BY o.created_at DESC, o.id DESC";
    private static final RowMapper<Summary> SUMMARY = (row, index) -> new Summary(
            row.getLong("id"), row.getLong("plan_item_id"), row.getInt("set_number"), row.getLong("trainee_id"),
            row.getString("display_name"), row.getString("title"), row.getString("exercise_code"),
            row.getString("training_side"), row.getString("evaluation_mode"), row.getObject("created_at", OffsetDateTime.class),
            row.getInt("repetition_count"), ReviewStatus.valueOf(row.getString("review_status")));

    private final JdbcTemplate database;
    ReportQueries(JdbcTemplate database) { this.database = database; }

    record Page(List<Summary> items, int page, int size, long total) {}
    record Totals(long reports, long repetitions, long finalized, Double coveragePercent) {}
    record CrossRow(String exercise, String side, String mode, long reports, long repetitions,
                    long finalized, Double coveragePercent) {}
    record Statistics(Totals totals, List<CrossRow> breakdown) {}
    private record Scope(String where, List<Object> arguments) {}

    List<Summary> legacy(WorkspaceAuth.Actor actor) {
        var scope = scope(actor, null);
        return database.query("SELECT " + FIELDS + SOURCE + DIMENSIONS + scope.where() + ORDER, SUMMARY, scope.arguments().toArray());
    }

    @Transactional(readOnly = true, isolation = org.springframework.transaction.annotation.Isolation.REPEATABLE_READ)
    public Page page(WorkspaceAuth.Actor actor, int page, int size, ReviewStatus review) {
        if (page < 1 || size < 1 || size > 100) throw new IllegalArgumentException("页码须大于 0，每页须为 1 至 100 条。");
        var scope = scope(actor, review);
        long total = database.queryForObject("SELECT COUNT(*) " + SOURCE + scope.where(), Long.class, scope.arguments().toArray());
        var arguments = new ArrayList<>(scope.arguments());
        arguments.add(size);
        arguments.add((page - 1L) * size);
        var rows = database.query("SELECT " + FIELDS + SOURCE + DIMENSIONS + " JOIN (SELECT o.id " + SOURCE
                + scope.where() + ORDER + " LIMIT ? OFFSET ?) page_ids ON page_ids.id = o.id" + ORDER, SUMMARY, arguments.toArray());
        return new Page(rows, page, size, total);
    }

    List<Summary> latestSets(WorkspaceAuth.Actor actor) {
        return database.query("SELECT " + FIELDS + SOURCE + DIMENSIONS + """
                JOIN (
                    SELECT plan_item_id, set_number, MAX(id) AS latest_id
                    FROM training_observation WHERE trainee_id = ?
                    GROUP BY plan_item_id, set_number
                ) recent ON recent.latest_id = o.id
                WHERE o.trainee_id = ?
                """, SUMMARY, actor.id(), actor.id());
    }

    @Transactional(readOnly = true, isolation = org.springframework.transaction.annotation.Isolation.REPEATABLE_READ)
    public Statistics statistics(WorkspaceAuth.Actor actor, ReviewStatus review) {
        var scope = scope(actor, review);
        var groups = database.query("""
                SELECT o.exercise_code, o.training_side, o.evaluation_mode,
                       COUNT(*) AS reports, SUM(o.repetition_count) AS repetitions,
                       COUNT(CASE WHEN o.review_status = 'FINALIZED' THEN 1 END) AS finalized,
                       SUM(o.valid_frames) AS valid_frames, SUM(o.total_frames) AS total_frames,
                       REPORT_COVERAGE(SUM(o.valid_frames), SUM(o.total_frames)) AS coverage
                """ + SOURCE + scope.where() + """
                GROUP BY o.exercise_code, o.training_side, o.evaluation_mode
                ORDER BY o.exercise_code, o.training_side, o.evaluation_mode
                """, (row, index) -> new Aggregate(new CrossRow(row.getString("exercise_code"), row.getString("training_side"),
                row.getString("evaluation_mode"), row.getLong("reports"), row.getLong("repetitions"),
                row.getLong("finalized"), row.getObject("coverage", Double.class)), row.getLong("valid_frames"), row.getLong("total_frames")),
                scope.arguments().toArray());
        var breakdown = groups.stream().map(Aggregate::row).toList();
        long valid = groups.stream().mapToLong(Aggregate::valid).sum();
        long frames = groups.stream().mapToLong(Aggregate::frames).sum();
        var totals = new Totals(breakdown.stream().mapToLong(CrossRow::reports).sum(), breakdown.stream().mapToLong(CrossRow::repetitions).sum(),
                breakdown.stream().mapToLong(CrossRow::finalized).sum(), ReportAnalytics.coverage(valid, frames));
        return new Statistics(totals, breakdown);
    }

    private record Aggregate(CrossRow row, long valid, long frames) {}

    private Scope scope(WorkspaceAuth.Actor actor, ReviewStatus review) {
        var scope = new StringBuilder(" WHERE ");
        var arguments = new ArrayList<>();
        switch (actor.role()) {
            case WorkspaceAuth.ADMIN -> scope.append("o.trainee_id IS NOT NULL");
            case WorkspaceAuth.GUIDE -> {
                scope.append("o.trainee_id IN (SELECT account_id FROM workspace_trainee WHERE guide_id = ?)");
                arguments.add(actor.id());
            }
            case WorkspaceAuth.TRAINEE -> { scope.append("o.trainee_id = ?"); arguments.add(actor.id()); }
            default -> scope.append("1 = 0");
        }
        if (review != null) { scope.append(" AND o.review_status = ?"); arguments.add(review.name()); }
        return new Scope(scope + "\n", arguments);
    }
}
