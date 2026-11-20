package edu.course.rehabnext;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.stereotype.Component;
import java.io.IOException;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import static edu.course.rehabnext.Observation.*;

@Component
final class DemonstrationAnalysis {
    private final JsonNode profiles;
    private final MotionAnalysis analysis = new MotionAnalysis();
    DemonstrationAnalysis(ObjectMapper json) throws IOException {
        try (var source = getClass().getResourceAsStream("/demonstrations.json")) {
            if (source == null) throw new IOException("Missing demonstration catalog");
            profiles = json.readTree(source);
        }
    }

    DemonstrationEvidence evaluate(Capture capture, Result result) {
        var profile = profiles.get(capture.exercise());
        if (profile == null) return null;
        var reference = profile.path("reference");
        var template = new ArrayList<Double>();
        reference.path("samples").forEach(value -> template.add(value.asDouble()));
        var comparisons = new ArrayList<TrajectoryComparison>();
        for (var repetition : result.repetitions()) {
            Double difference = null;
            String reason = reference.path("reason").asText();
            if ("ready".equals(reference.path("status").asText())) {
                var values = new ArrayList<Double>();
                int total = 0;
                Double previousValid = null;
                boolean gap = false;
                for (var frame : capture.frames()) {
                    if (frame.time() < repetition.start() - .001 || frame.time() > repetition.end() + .001) continue;
                    total++;
                    var angle = analysis.measure(frame, "RIGHT".equals(capture.side()),
                            "supported_elbow".equals(capture.exercise()) || "elbow_flexion".equals(capture.exercise()));
                    if (angle != null) {
                        if (previousValid != null && frame.time() - previousValid > .8) gap = true;
                        previousValid = frame.time();
                        values.add(angle);
                    }
                }
                if (total < 3 || values.size() < total * .8 || gap) {
                    reason = "本次动作缺少连续可靠的观测，未比较轨迹。";
                } else {
                    difference = shapeDifference(values, template);
                    reason = difference == null ? "本次可观察的角度变化不足，未比较轨迹。"
                            : "同机位、同动作的归一化角度形状差异；幅度和节奏另按个人目标评价。";
                    if (difference != null) difference = Math.round(difference * 10000) / 10000d;
                }
            }
            comparisons.add(new TrajectoryComparison(comparisons.size() + 1, difference, reason));
        }
        return new DemonstrationEvidence(profile.path("id").asText(), profile.path("title").asText(),
                profile.path("version").asText(), profile.path("sha256").asText(),
                reference.path("status").asText(), reference.path("reason").asText(),
                reference.has("start") ? reference.path("start").asDouble() : null,
                reference.has("end") ? reference.path("end").asDouble() : null,
                reference.path("model").asText(null), List.copyOf(comparisons));
    }

    static Double shapeDifference(List<Double> observed, List<Double> reference) {
        double[] a = normalize(observed), b = normalize(reference);
        if (a == null || b == null) return null;
        double[][] costs = new double[33][33];
        int[][] lengths = new int[33][33];
        for (var row : costs) Arrays.fill(row, Double.POSITIVE_INFINITY);
        costs[0][0] = 0;
        for (int i = 1; i <= 32; i++) for (int j = Math.max(1, i - 8); j <= Math.min(32, i + 8); j++) {
            int x = i - 1, y = j - 1;
            if (costs[i - 1][j] < costs[x][y]) { x = i - 1; y = j; }
            if (costs[i][j - 1] < costs[x][y]) { x = i; y = j - 1; }
            costs[i][j] = costs[x][y] + Math.abs(a[i - 1] - b[j - 1]);
            lengths[i][j] = lengths[x][y] + 1;
        }
        return costs[32][32] / lengths[32][32];
    }

    private static double[] normalize(List<Double> values) {
        if (values.size() < 3 || values.stream().anyMatch(value -> value == null || !Double.isFinite(value))) return null;
        double min = values.stream().mapToDouble(Double::doubleValue).min().orElse(0);
        double range = values.stream().mapToDouble(Double::doubleValue).max().orElse(0) - min;
        if (range < 5) return null;
        double[] result = new double[32];
        for (int i = 0; i < 32; i++) {
            double at = i * (values.size() - 1) / 31d;
            int low = (int) Math.floor(at), high = (int) Math.ceil(at);
            result[i] = (values.get(low) + (values.get(high) - values.get(low)) * (at - low) - min) / range;
        }
        return result;
    }
}
