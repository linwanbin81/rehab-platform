package edu.course.rehabnext;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest(properties = "spring.datasource.url=${REHAB_DEMONSTRATION_TEST_URL:jdbc:h2:mem:demonstration_test;DB_CLOSE_DELAY=-1}")
@AutoConfigureMockMvc
class DemonstrationHttpTest {
    @Autowired MockMvc browser;
    @Autowired ObjectMapper json;

    @Test void demoTraineeCanOpenAllThreeVideoTasksWithoutChangingTheLegacyPlan() throws Exception {
        var login = browser.perform(post("/api/v1/workspace/login").contentType(MediaType.APPLICATION_JSON)
                .content("{\"username\":\"trainee\",\"password\":\"Demo123!\"}"))
                .andExpect(status().isOk()).andReturn().getResponse();
        var token = json.readTree(login.getContentAsByteArray()).path("token").asText();
        browser.perform(get("/api/v1/plans").header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].title").value("视频引导练习（演示·仅观察）"))
                .andExpect(jsonPath("$[0].items[0].exercise").value("assisted_abduction"))
                .andExpect(jsonPath("$[0].items[1].exercise").value("pulley_flexion"))
                .andExpect(jsonPath("$[0].items[2].exercise").value("supported_elbow"))
                .andExpect(jsonPath("$[0].items[0].mode").value("observe"))
                .andExpect(jsonPath("$[1].items[0].exercise").value("elbow_flexion"));
    }

    @Test void savesServerReferenceEvidenceAndRestoresTheSameSnapshot() throws Exception {
        var frames = new ArrayList<Map<String, Object>>();
        for (int i = 0; i <= 50; i++) {
            double angle = i < 12 ? 0 : i < 21 ? (i - 12) * 10 : i < 30 ? 90 : i < 39 ? (39 - i) * 10 : 0;
            frames.add(shoulderFrame(i / 10d, angle));
        }
        var response = browser.perform(post("/api/v1/observations").contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsBytes(Map.of("exercise", "assisted_abduction", "side", "RIGHT", "mode", "observe", "frames", frames))))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.demonstration.id").value("assisted_abduction-demo-1"))
                .andExpect(jsonPath("$.demonstration.comparisons[0].difference").isNumber())
                .andReturn().getResponse();
        var saved = json.readTree(response.getContentAsByteArray());
        var restored = browser.perform(get("/api/v1/observations/" + saved.path("id").asLong()))
                .andExpect(status().isOk()).andReturn().getResponse();
        assertEquals(saved, json.readTree(restored.getContentAsByteArray()));
    }

    @Test void shapeAlignmentDoesNotTreatMissingOrConstantAnglesAsAScore() {
        assertTrue(DemonstrationAnalysis.shapeDifference(List.of(0d,10d,30d,45d,30d,10d,0d),
                List.of(0d,20d,60d,90d,60d,20d,0d)) < .001);
        assertNull(DemonstrationAnalysis.shapeDifference(List.of(0d,0d,0d), List.of(0d,90d,0d)));
    }

    private Map<String, Object> shoulderFrame(double time, double angle) {
        var points = new ArrayList<Map<String, Double>>();
        for (int i = 0; i < 33; i++) points.add(point(320, 240, 1));
        double rotation = Math.toRadians(angle);
        points.set(12, point(320, 150, 1));
        points.set(24, point(320, 340, 1));
        points.set(14, point(320 + 70 * Math.sin(rotation), 150 + 70 * Math.cos(rotation), 1));
        points.set(16, point(320 + 140 * Math.sin(rotation), 150 + 140 * Math.cos(rotation), 1));
        return Map.of("time", time, "width", 640, "height", 480, "poses", 1, "points", points);
    }

    @Test void supportsSeatedElbowWithoutRequiringHipVisibility() throws Exception {
        browser.perform(post("/api/v1/observations").contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsBytes(Map.of("exercise", "supported_elbow", "side", "RIGHT", "mode", "observe",
                        "frames", List.of(frame(0, 90, false))))))
                .andExpect(status().isCreated()).andExpect(jsonPath("$.validFrames").value(1));
    }

    @Test void assistedShoulderStillNeedsTheTrunkReference() throws Exception {
        browser.perform(post("/api/v1/observations").contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsBytes(Map.of("exercise", "assisted_abduction", "side", "RIGHT", "mode", "observe",
                        "frames", List.of(frame(0, 90, false))))))
                .andExpect(status().isCreated()).andExpect(jsonPath("$.validFrames").value(0));
    }

    private Map<String, Object> frame(double time, double angle, boolean hipVisible) {
        var points = new ArrayList<Map<String, Double>>();
        for (int i = 0; i < 33; i++) points.add(point(320, 240, 1));
        double rotation = Math.toRadians(angle);
        points.set(12, point(320, 150, 1));
        points.set(14, point(320, 240, 1));
        points.set(16, point(320 + 80 * Math.sin(rotation), 240 + 80 * Math.cos(rotation), 1));
        points.set(24, point(320, 340, hipVisible ? 1 : 0));
        return Map.of("time", time, "width", 640, "height", 480, "poses", 1, "points", points);
    }
    private Map<String, Double> point(double x, double y, double confidence) {
        return Map.of("x", x / 640, "y", y / 480, "visibility", confidence);
    }
}
