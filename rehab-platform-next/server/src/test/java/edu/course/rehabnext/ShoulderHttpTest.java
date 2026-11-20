package edu.course.rehabnext;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import java.util.*;
import static edu.course.rehabnext.Observation.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest(properties = "spring.datasource.url=${REHAB_SHOULDER_TEST_URL:jdbc:h2:mem:shoulder_test;DB_CLOSE_DELAY=-1}")
@AutoConfigureMockMvc
class ShoulderHttpTest {
    @Autowired MockMvc browser;
    @Autowired ObjectMapper json;
    @Test void featuresMatchSharedGoldenFixtures() throws Exception {
        var fixtures = json.readTree(getClass().getResourceAsStream("/shoulder-fixtures.json"));
        for (var fixture : fixtures) {
            var features = ShoulderAnalysis.inspect(json.treeToValue(fixture.path("frame"), Frame.class),
                    fixture.path("exercise").asText(), fixture.path("side").asText());
            var actual = json.valueToTree(features);
            for (String metric : List.of("angle", "elbowFlexion", "trunkTilt")) {
                var expected = fixture.path("expected").path(metric);
                if (expected.isNull()) assertTrue(actual.path(metric).isNull(), fixture.path("name").asText() + metric);
                else assertEquals(expected.asDouble(), actual.path(metric).asDouble(), .0001, fixture.path("name").asText() + metric);
            }
            assertEquals(fixture.path("expected").path("view").asText(), actual.path("view").asText());
        }
    }
    @Test void publishedPostureTargetsAreAuthoritativeAndTheirFailuresRequireReview() throws Exception {
        var guide = login("teacher"); var trainee = login("trainee");
        var posture = Map.of("elbowMin", 0, "elbowMax", 30, "trunkMax", 8, "shiftMax", .1);
        var target = Map.of("angleMin", 60, "angleMax", 110, "cycleMin", 1, "cycleMax", 10, "hold", 0, "posture", posture);
        var item = Map.of("exercise", "assisted_abduction", "side", "RIGHT", "mode", "target", "sets", 1, "reps", 1, "target", target);
        var plan = json.readTree(browser.perform(post("/api/v1/plans").header("Authorization", "Bearer " + guide.path("token").asText())
                .contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsBytes(Map.of("title", "专项规则测试", "traineeId", trainee.path("actor").path("id").asLong(),
                        "scheduledDate", "2026-11-25", "items", List.of(item)))))
                .andExpect(status().isCreated()).andExpect(jsonPath("$.items[0].target.posture.elbowMax").value(30)).andReturn().getResponse().getContentAsByteArray());
        String key = UUID.randomUUID().toString();
        var payload = new HashMap<String, Object>();
        payload.put("planItemId", plan.path("items").get(0).path("id").asLong()); payload.put("setNumber", 1);
        payload.put("frames", cycle(true)); payload.put("setup", Map.of("view", "front", "confirmed", true));
        payload.put("target", Map.of("posture", Map.of("elbowMin", 0, "elbowMax", 180, "trunkMax", 60, "shiftMax", 1)));
        String traineeAuth = "Bearer " + trainee.path("token").asText();
        var saved = json.readTree(browser.perform(post("/api/v1/observations").header("Authorization", traineeAuth).header("Idempotency-Key", key)
                .contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsBytes(payload)))
                .andExpect(status().isCreated()).andExpect(jsonPath("$.shoulder.repetitions[0].checks.elbow").value(false))
                .andExpect(jsonPath("$.shoulder.repetitions[0].status").value("deviation"))
                .andExpect(jsonPath("$.target.posture.elbowMax").value(30)).andReturn().getResponse().getContentAsByteArray());
        String path = "/api/v1/observations/" + saved.path("id").asLong();
        var restored = browser.perform(get(path).header("Authorization", traineeAuth)).andExpect(status().isOk()).andReturn().getResponse();
        assertEquals(saved, json.readTree(restored.getContentAsByteArray()));
        String guideAuth = "Bearer " + guide.path("token").asText();
        browser.perform(post(path + "/review").header("Authorization", guideAuth).contentType(MediaType.APPLICATION_JSON)
                .content("{\"note\":\"checked\",\"finalize\":true}")).andExpect(status().isBadRequest());
        browser.perform(post(path + "/event-reviews").header("Authorization", guideAuth).contentType(MediaType.APPLICATION_JSON)
                .content("{\"repetition\":1,\"metric\":\"elbow\",\"decision\":\"CONFIRMED\",\"note\":\"observed\"}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.events[0].metric").value("elbow"));
        browser.perform(post(path + "/review").header("Authorization", guideAuth).contentType(MediaType.APPLICATION_JSON)
                .content("{\"note\":\"checked\",\"finalize\":true}")).andExpect(status().isOk());
        payload.put("setup", Map.of("view", "side", "confirmed", true));
        browser.perform(post("/api/v1/observations").header("Authorization", traineeAuth).header("Idempotency-Key", key)
                .contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsBytes(payload))).andExpect(status().isConflict());
    }
    private JsonNode login(String username) throws Exception {
        return json.readTree(browser.perform(post("/api/v1/workspace/login").contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsBytes(Map.of("username", username, "password", "Demo123!"))))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsByteArray());
    }
    @Test @SuppressWarnings("unchecked") void longBoundaryOcclusionCannotBeCountedAsReliablePosture() {
        var raw=cycle(false,135,114);
        for(int i=14;i<33;i++) {
            var points=(List<Map<String,Double>>)raw.get(i).get("points");
            var wrist=new HashMap<>(points.get(16));wrist.put("visibility",0d);points.set(16,wrist);
        }
        var frames=json.convertValue(raw,new com.fasterxml.jackson.core.type.TypeReference<List<Frame>>(){});
        var result=new MotionAnalysis().analyze(new Capture("assisted_abduction","RIGHT","target",
                new Target(60d,110d,1d,30d,0d,new PostureTarget(0d,30d,8d,.1)),frames,null,null,new Setup("front",true)));
        assertEquals(1,result.repetitions().size());
        assertNull(result.shoulder().repetitions().get(0).checks().get("elbow"));
    }
    private List<Map<String, Object>> cycle(boolean bent) {
        return cycle(bent,50,30);
    }
    private List<Map<String, Object>> cycle(boolean bent,int total,int raisedEnd) {
        var frames = new ArrayList<Map<String, Object>>();
        for (int i = 0; i < total; i++) {
            double angle = i >= 14 && i < raisedEnd ? Math.PI / 2 : 0;
            double flex = bent && i >= 14 && i < raisedEnd ? Math.toRadians(65) : 0;
            var points = new ArrayList<Map<String, Double>>();
            for (int j = 0; j < 33; j++) points.add(point(320, 240));
            points.set(12, point(320, 140)); points.set(24, point(320, 340)); points.set(11, point(180, 140));
            points.set(14, point(320 + 70 * Math.sin(angle), 140 + 70 * Math.cos(angle)));
            points.set(16, point(320 + 70 * Math.sin(angle) + 70 * Math.sin(angle + flex), 140 + 70 * Math.cos(angle) + 70 * Math.cos(angle + flex)));
            frames.add(Map.of("time", i / 10d, "width", 640, "height", 480, "poses", 1, "points", points));
        }
        return frames;
    }
    private Map<String, Double> point(double x, double y) { return Map.of("x", x / 640, "y", y / 480, "visibility", 1d); }
}
