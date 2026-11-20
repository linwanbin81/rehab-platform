package edu.course.rehabnext;

import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

import java.net.URI;
import java.util.List;
import java.util.Map;

import static edu.course.rehabnext.Observation.*;

@RestController
@RequestMapping("/api/v1")
class ObservationController {
    private final ObservationService observations;
    private final ReportQueries reports;
    private final WorkspaceAuth auth;
    private final PoseArchive archive;

    ObservationController(ObservationService observations, ReportQueries reports, WorkspaceAuth auth, PoseArchive archive) {
        this.observations = observations;
        this.reports = reports;
        this.auth = auth;
        this.archive = archive;
    }

    @GetMapping("/health")
    Map<String, String> health() {
        return Map.of("status", "ok", "application", "rehab-platform-next", "rulesVersion", RULES_VERSION);
    }

    @PostMapping(value = "/observations", consumes = MediaType.APPLICATION_JSON_VALUE)
    ResponseEntity<Report> create(@RequestBody Capture capture,
                                  @RequestHeader(value = "Idempotency-Key", required = false) String key,
                                  @RequestHeader(value = HttpHeaders.AUTHORIZATION, required = false) String authorization) {
        var saved = observations.save(capture, key, authorization);
        if (!saved.created()) return ResponseEntity.ok(saved.report());
        return ResponseEntity.created(URI.create("/api/v1/observations/" + saved.report().id())).body(saved.report());
    }

    @GetMapping("/observations")
    List<Summary> list(@RequestHeader(value = HttpHeaders.AUTHORIZATION, required = false) String authorization) {
        return observations.list(authorization);
    }

    @GetMapping("/observation-pages")
    ReportQueries.Page page(@RequestHeader(value = HttpHeaders.AUTHORIZATION, required = false) String authorization,
                            @RequestParam(defaultValue = "1") int page, @RequestParam(defaultValue = "20") int size,
                            @RequestParam(required = false) ReviewStatus review) {
        return reports.page(auth.require(authorization), page, size, review);
    }

    @GetMapping("/observation-statistics")
    ReportQueries.Statistics statistics(@RequestHeader(value = HttpHeaders.AUTHORIZATION, required = false) String authorization,
                                        @RequestParam(required = false) ReviewStatus review) {
        return reports.statistics(auth.require(authorization), review);
    }

    @GetMapping("/training-progress")
    List<Summary> progress(@RequestHeader(value = HttpHeaders.AUTHORIZATION, required = false) String authorization) {
        var actor = auth.require(authorization);
        WorkspaceAuth.requireRole(actor, WorkspaceAuth.TRAINEE);
        return reports.latestSets(actor);
    }

    @GetMapping(value = "/observations/{id}/preview", produces = MediaType.IMAGE_PNG_VALUE)
    ResponseEntity<byte[]> preview(@PathVariable long id,
                                    @RequestHeader(value = HttpHeaders.AUTHORIZATION, required = false) String authorization) {
        return observations.preview(id, authorization).map(image -> ResponseEntity.ok()
                .cacheControl(org.springframework.http.CacheControl.noStore()).contentType(MediaType.IMAGE_PNG)
                .header("X-Sample-Seconds", Double.toString(image.seconds())).body(image.png())).orElseGet(() -> ResponseEntity.notFound().build());
    }

    @GetMapping("/observations/{id}/samples")
    ResponseEntity<PoseArchive.Samples> samples(@PathVariable long id, @RequestParam(defaultValue = "0") int chunk,
                                                @RequestHeader(value = HttpHeaders.AUTHORIZATION, required = false) String authorization) {
        observations.requirePlannedReport(id, authorization);
        return ResponseEntity.ok().cacheControl(org.springframework.http.CacheControl.noStore()).body(archive.read(id, chunk));
    }

    @GetMapping("/observations/{id}")
    ResponseEntity<Report> get(@PathVariable long id,
                               @RequestHeader(value = HttpHeaders.AUTHORIZATION, required = false) String authorization) {
        return ResponseEntity.of(observations.find(id, authorization));
    }

    @GetMapping("/observations/{id}/review")
    Review review(@PathVariable long id,
                  @RequestHeader(value = HttpHeaders.AUTHORIZATION, required = false) String authorization) {
        return observations.review(id, authorization);
    }

    @PostMapping("/observations/{id}/event-reviews")
    Review updateEvent(@PathVariable long id, @RequestBody EventReviewRequest request,
                       @RequestHeader(value = HttpHeaders.AUTHORIZATION, required = false) String authorization) {
        return observations.updateEvent(id, request, authorization);
    }

    @PostMapping("/observations/{id}/review")
    Review updateReview(@PathVariable long id, @RequestBody ReviewRequest request,
                        @RequestHeader(value = HttpHeaders.AUTHORIZATION, required = false) String authorization) {
        return observations.updateReview(id, request, authorization);
    }

    @ExceptionHandler(ResponseStatusException.class)
    ResponseEntity<Map<String, String>> responseError(ResponseStatusException error) {
        var message = error.getReason() == null ? "无法处理此请求。" : error.getReason();
        return ResponseEntity.status(error.getStatusCode()).body(Map.of("message", message));
    }

    @ExceptionHandler(IllegalArgumentException.class)
    ResponseEntity<Map<String, String>> invalid(IllegalArgumentException error) {
        return ResponseEntity.badRequest().body(Map.of("message", error.getMessage()));
    }

    @ExceptionHandler(HttpMessageNotReadableException.class)
    ResponseEntity<Map<String, String>> unreadable() {
        return ResponseEntity.badRequest().body(Map.of("message", "无法读取采集数据，请重试保存。"));
    }

    @ExceptionHandler(ObservationService.SubmissionConflict.class)
    ResponseEntity<Map<String, String>> conflict(ObservationService.SubmissionConflict error) {
        return ResponseEntity.status(409).body(Map.of("message", error.getMessage()));
    }
}
