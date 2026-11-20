package edu.course.rehabnext;

public final class ReportAnalytics {
    private ReportAnalytics() {}

    public static Double coverage(long valid, long total) {
        return total == 0 ? null : Math.round(1000.0 * valid / total) / 10.0;
    }
}
