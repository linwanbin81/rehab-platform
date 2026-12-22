package edu.course.rehabnext;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;

import java.time.Duration;
import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.Semaphore;
import java.util.concurrent.TimeUnit;
import java.util.function.LongSupplier;
import java.util.function.Supplier;

@Component
final class LoginGuard {
    private static final int FAILURE_LIMIT = 5;
    private static final int MAX_TRACKED_USERS = 4096;
    private static final long WINDOW = Duration.ofMinutes(1).toNanos();
    private static final long CLEANUP_INTERVAL = Duration.ofSeconds(5).toNanos();

    private final Semaphore activeChecks;
    private final LongSupplier now;
    private final Map<String, Attempts> users = new HashMap<>();
    private long nextCleanup;

    @Autowired
    LoginGuard(@Value("${rehab.login.max-concurrent:4}") int maxConcurrent) {
        this(maxConcurrent, System::nanoTime);
    }

    LoginGuard(int maxConcurrent, LongSupplier now) {
        if (maxConcurrent < 1) throw new IllegalArgumentException("登录校验并发上限必须至少为 1。");
        this.activeChecks = new Semaphore(maxConcurrent);
        this.now = now;
        this.nextCleanup = now.getAsLong();
    }

    <T> T check(String username, Supplier<T> authenticate) {
        if (!activeChecks.tryAcquire()) throw busy();
        try {
            reserve(username);
            boolean authenticated = false;
            boolean credentialFailure = false;
            try {
                T result = authenticate.get();
                authenticated = true;
                return result;
            } catch (ResponseStatusException error) {
                credentialFailure = error.getStatusCode().equals(HttpStatus.UNAUTHORIZED);
                throw error;
            } finally {
                complete(username, authenticated, credentialFailure);
            }
        } finally {
            activeChecks.release();
        }
    }

    private synchronized void reserve(String username) {
        long time = now.getAsLong();
        if (time - nextCleanup >= 0) purgeExpired(time);
        var attempts = users.get(username);
        if (attempts == null) {
            if (users.size() >= MAX_TRACKED_USERS) throw busy();
            attempts = new Attempts();
            users.put(username, attempts);
        }
        if (attempts.expired(time)) attempts.failures = 0;
        if (attempts.failures + attempts.active >= FAILURE_LIMIT) {
            long retryAfter = attempts.failures >= FAILURE_LIMIT
                    ? TimeUnit.NANOSECONDS.toSeconds(attempts.expiresAt - time - 1) + 1 : 1;
            throw new RetryLogin(HttpStatus.TOO_MANY_REQUESTS,
                    "登录请求过于频繁，请在 " + retryAfter + " 秒后重试。", retryAfter);
        }
        attempts.active++;
    }

    private synchronized void complete(String username, boolean authenticated, boolean credentialFailure) {
        var attempts = users.get(username);
        attempts.active--;
        if (authenticated) attempts.failures = 0;
        if (credentialFailure) {
            long time = now.getAsLong();
            if (attempts.expired(time)) attempts.failures = 0;
            attempts.failures++;
            attempts.expiresAt = time + WINDOW;
        }
        if (attempts.active == 0 && attempts.failures == 0) users.remove(username);
    }

    private void purgeExpired(long time) {
        users.values().removeIf(attempts -> attempts.active == 0 && attempts.expired(time));
        nextCleanup = time + CLEANUP_INTERVAL;
    }

    private static RetryLogin busy() {
        return new RetryLogin(HttpStatus.SERVICE_UNAVAILABLE, "登录服务繁忙，请稍后重试。", 1);
    }

    private static final class Attempts {
        private int active;
        private int failures;
        private long expiresAt;

        private boolean expired(long time) {
            return failures != 0 && time - expiresAt >= 0;
        }
    }

    private static final class RetryLogin extends ResponseStatusException {
        private final HttpHeaders headers = new HttpHeaders();

        private RetryLogin(HttpStatus status, String message, long seconds) {
            super(status, message);
            headers.set(HttpHeaders.RETRY_AFTER, Long.toString(seconds));
        }

        @Override
        public HttpHeaders getHeaders() {
            return HttpHeaders.readOnlyHttpHeaders(headers);
        }
    }
}
