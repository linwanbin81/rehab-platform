package edu.course.rehabnext;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.mongodb.ConnectionString;
import com.mongodb.MongoClientSettings;
import com.mongodb.MongoException;
import com.mongodb.client.MongoClient;
import com.mongodb.client.MongoClients;
import com.mongodb.client.MongoCollection;
import com.mongodb.client.model.ReplaceOptions;
import jakarta.annotation.PreDestroy;
import org.bson.Document;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

import java.io.IOException;
import java.time.OffsetDateTime;
import java.util.UUID;
import java.util.concurrent.TimeUnit;

import static com.mongodb.client.model.Filters.eq;

@Service
class PoseArchive {
    private static final int CHUNK_SIZE = 100;
    private static final Logger log = LoggerFactory.getLogger(PoseArchive.class);
    private final JdbcTemplate database;
    private final ObjectMapper json;
    private final CaptureFrames captureFrames;
    private final MongoClient client;
    private final MongoCollection<Document> chunks;

    PoseArchive(JdbcTemplate database, ObjectMapper json, CaptureFrames captureFrames, @Value("${rehab.mongo-uri:}") String uri,
                @Value("${rehab.mongo-database:rehab_pose}") String mongoDatabase) {
        this.database = database;
        this.json = json;
        this.captureFrames = captureFrames;
        client = uri.isBlank() ? null : MongoClients.create(MongoClientSettings.builder()
                .applyConnectionString(new ConnectionString(uri))
                .applyToClusterSettings(settings -> settings.serverSelectionTimeout(2, TimeUnit.SECONDS))
                .applyToSocketSettings(settings -> settings.readTimeout(4, TimeUnit.SECONDS))
                .build());
        chunks = client == null ? null : client.getDatabase(mongoDatabase).getCollection("pose_chunks");
    }

    record Samples(int chunk, int chunks, int totalFrames, String storage, JsonNode frames) {}
    private record ArchiveKey(UUID key, boolean archived, int frameCount) {}

    @Scheduled(fixedDelayString = "${rehab.archive-interval-ms:5000}")
    void flush() {
        if (chunks == null) return;
        var pending = database.query("""
                SELECT observation_id FROM observation_archive
                WHERE archived_at IS NULL AND next_attempt_at <= CURRENT_TIMESTAMP
                ORDER BY next_attempt_at, observation_id LIMIT 4
                """, (row, index) -> row.getLong(1));
        for (long id : pending) {
            int claimed = database.update("""
                    UPDATE observation_archive SET next_attempt_at = ?
                    WHERE observation_id = ? AND archived_at IS NULL AND next_attempt_at <= CURRENT_TIMESTAMP
                    """, OffsetDateTime.now().plusMinutes(1), id);
            if (claimed == 0) continue;
            try {
                var archive = key(id);
                var frames = frames(id);
                for (int chunk = 0; chunk < chunkCount(frames.size()); chunk++) {
                    var document = Document.parse("{\"frames\":" + slice(frames, chunk) + "}");
                    document.append("_id", documentId(archive.key(), chunk)).append("archiveId", archive.key().toString())
                            .append("observationId", id).append("chunk", chunk).append("schemaVersion", 1);
                    chunks.replaceOne(eq("_id", document.getString("_id")), document, new ReplaceOptions().upsert(true));
                }
                database.update("UPDATE observation_archive SET archived_at = CURRENT_TIMESTAMP WHERE observation_id = ?", id);
            } catch (MongoException | IllegalStateException error) {
                log.warn("Pose archive for observation {} will retry ({})", id, error.getClass().getSimpleName());
                if (error instanceof MongoException) break;
            }
        }
    }

    Samples read(long id, int chunk) {
        var archive = key(id);
        int count = chunkCount(archive.frameCount());
        if (chunk < 0 || chunk >= count) throw new IllegalArgumentException("采集分段超出范围。");
        if (chunks != null && archive.archived()) {
            try {
                var document = chunks.find(eq("_id", documentId(archive.key(), chunk))).first();
                if (document != null) return new Samples(chunk, count, archive.frameCount(), "mongodb",
                        json.valueToTree(document.getList("frames", Document.class)));
            } catch (MongoException error) {
                log.debug("Pose archive read falls back to SQL for observation {}", id);
            }
        }
        return new Samples(chunk, count, archive.frameCount(), "sql", slice(frames(id), chunk));
    }

    private ArchiveKey key(long id) {
        return database.queryForObject("""
                SELECT a.archive_key, a.archived_at, o.total_frames
                FROM observation_archive a JOIN training_observation o ON o.id = a.observation_id
                WHERE a.observation_id = ?
                """, (row, index) -> new ArchiveKey(UUID.fromString(row.getString(1)), row.getObject(2) != null, row.getInt(3)), id);
    }

    private JsonNode frames(long id) {
        try {
            return json.readTree(captureFrames.read(id));
        } catch (IOException error) {
            throw new IllegalStateException("无法读取训练关键点", error);
        }
    }

    private int chunkCount(int frames) { return Math.max(1, (frames + CHUNK_SIZE - 1) / CHUNK_SIZE); }
    private String documentId(UUID archive, int chunk) { return archive + ":" + chunk; }

    private JsonNode slice(JsonNode source, int chunk) {
        var result = json.createArrayNode();
        int start = chunk * CHUNK_SIZE;
        for (int index = start; index < Math.min(source.size(), start + CHUNK_SIZE); index++) result.add(source.get(index));
        return result;
    }

    @PreDestroy
    void close() { if (client != null) client.close(); }
}
