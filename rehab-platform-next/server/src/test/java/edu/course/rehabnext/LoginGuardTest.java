package edu.course.rehabnext;

import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

import java.time.Duration;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicLong;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class LoginGuardTest {
    @Test
    void successfulLoginClearsFailuresAndCooldownExpires() {
        var now = new AtomicLong();
        var guard = new LoginGuard(2, now::get);
        failLogins(guard, 4);
        assertEquals("ok", guard.check("trainee", () -> "ok"));
        failLogins(guard, 5);

        var limited = assertThrows(ResponseStatusException.class, () -> guard.check("trainee", () -> "ok"));
        assertEquals(HttpStatus.TOO_MANY_REQUESTS, limited.getStatusCode());
        assertEquals("60", limited.getHeaders().getFirst("Retry-After"));
        now.addAndGet(Duration.ofSeconds(59).toNanos());
        var almostReady = assertThrows(ResponseStatusException.class, () -> guard.check("trainee", () -> "ok"));
        assertEquals("1", almostReady.getHeaders().getFirst("Retry-After"));
        now.addAndGet(Duration.ofSeconds(1).toNanos());
        assertEquals("ok", guard.check("trainee", () -> "ok"));
    }

    @Test
    void busySlotRejectsImmediatelyAndIsReleasedAfterError() throws Exception {
        var guard = new LoginGuard(1, System::nanoTime);
        var entered = new CountDownLatch(1);
        var release = new CountDownLatch(1);
        var worker = Executors.newSingleThreadExecutor();
        try {
            var running = worker.submit(() -> guard.check("first", () -> {
                entered.countDown();
                try {
                    if (!release.await(5, TimeUnit.SECONDS)) throw new IllegalStateException("test timed out");
                } catch (InterruptedException error) {
                    Thread.currentThread().interrupt();
                    throw new IllegalStateException(error);
                }
                throw new ResponseStatusException(HttpStatus.UNAUTHORIZED);
            }));
            assertTrue(entered.await(5, TimeUnit.SECONDS));
            var busy = assertThrows(ResponseStatusException.class, () -> guard.check("second", () -> "ok"));
            assertEquals(HttpStatus.SERVICE_UNAVAILABLE, busy.getStatusCode());
            assertEquals("1", busy.getHeaders().getFirst("Retry-After"));
            release.countDown();
            assertThrows(java.util.concurrent.ExecutionException.class, () -> running.get(5, TimeUnit.SECONDS));
            assertEquals("ok", guard.check("second", () -> "ok"));
        } finally {
            release.countDown();
            worker.shutdownNow();
        }
    }

    @Test
    void concurrentAttemptReservesTheLastSlotForItsAccount() throws Exception {
        var guard = new LoginGuard(2, System::nanoTime);
        failLogins(guard, 4);
        var entered = new CountDownLatch(1);
        var release = new CountDownLatch(1);
        var worker = Executors.newSingleThreadExecutor();
        try {
            var running = worker.submit(() -> guard.check("trainee", () -> {
                entered.countDown();
                try {
                    if (!release.await(5, TimeUnit.SECONDS)) throw new IllegalStateException("test timed out");
                } catch (InterruptedException error) {
                    Thread.currentThread().interrupt();
                    throw new IllegalStateException(error);
                }
                return "ok";
            }));
            assertTrue(entered.await(5, TimeUnit.SECONDS));
            var limited = assertThrows(ResponseStatusException.class, () -> guard.check("trainee", () -> "ok"));
            assertEquals(HttpStatus.TOO_MANY_REQUESTS, limited.getStatusCode());
            assertEquals("ok", guard.check("second", () -> "ok"));
            release.countDown();
            assertEquals("ok", running.get(5, TimeUnit.SECONDS));
        } finally {
            release.countDown();
            worker.shutdownNow();
        }
    }

    private static void failLogins(LoginGuard guard, int count) {
        for (int attempt = 0; attempt < count; attempt++) {
            var failure = assertThrows(ResponseStatusException.class, () -> guard.check("trainee", () -> {
                throw new ResponseStatusException(HttpStatus.UNAUTHORIZED);
            }));
            assertEquals(HttpStatus.UNAUTHORIZED, failure.getStatusCode());
        }
    }
}
