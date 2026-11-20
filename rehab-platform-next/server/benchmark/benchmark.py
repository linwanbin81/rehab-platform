"""Seed an isolated H2 database and benchmark the real Java HTTP report endpoints."""

import argparse
from concurrent.futures import ThreadPoolExecutor
from contextlib import ExitStack
import json
import os
from pathlib import Path
import socket
import statistics
import subprocess
import tempfile
import time
import urllib.request

HERE = Path(__file__).resolve().parent
PROJECT = HERE.parents[1]
TOOLS = PROJECT.parent / ".tools"
H2 = TOOLS / "m2/com/h2database/h2/2.3.232/h2-2.3.232.jar"
JAVA = TOOLS / "jdk-17.0.18-lite/bin/java.exe"


def unused_port():
    with socket.socket() as endpoint:
        endpoint.bind(("127.0.0.1", 0))
        return endpoint.getsockname()[1]


def stop(process):
    if process.poll() is None:
        process.terminate()
        try:
            process.wait(timeout=12)
        except subprocess.TimeoutExpired:
            process.kill()
            process.wait(timeout=5)


def wait_for(check, processes):
    deadline = time.monotonic() + 45
    while time.monotonic() < deadline:
        if any(process.poll() is not None for process in processes):
            raise RuntimeError("A test service unexpectedly exited. Check its log directory.")
        try:
            if check():
                return
        except OSError:
            pass
        time.sleep(.25)
    raise RuntimeError("A test service did not become ready within 45 seconds.")


def open_connection(port):
    with socket.create_connection(("127.0.0.1", port), timeout=1):
        return True


def request(url, token=None, payload=None):
    headers = {"Accept": "application/json"}
    if token:
        headers["Authorization"] = "Bearer " + token
    if payload:
        headers["Content-Type"] = "application/json"
    with urllib.request.urlopen(urllib.request.Request(
        url, headers=headers, data=json.dumps(payload).encode() if payload else None
    ), timeout=40) as response:
        return json.load(response)


def measure(api, path, token, expected, count, concurrency):
    def sample(_):
        started = time.perf_counter()
        response = request(api + path, token)
        assert expected(response), str(response)[:300]
        return (time.perf_counter() - started) * 1000

    for _ in range(3):
        sample(None)
    start = time.perf_counter()
    with ThreadPoolExecutor(max_workers=concurrency) as pool:
        latencies = sorted(pool.map(sample, range(count)))
    wall = time.perf_counter() - start
    return {
        "endpoint": path, "requests": count, "concurrency": concurrency,
        "p50_ms": round(statistics.median(latencies), 2),
        "p95_ms": round(latencies[(95 * count + 99) // 100 - 1], 2),
        "throughput_requests_per_second": round(count / wall, 2),
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--java", type=Path, default=JAVA)
    parser.add_argument("--h2", type=Path, default=H2)
    parser.add_argument("--requests", type=int, default=25)
    parser.add_argument("--concurrency", type=int, default=4)
    args = parser.parse_args()
    if args.requests < 1 or args.concurrency < 1:
        parser.error("requests and concurrency must be positive")
    runtime = PROJECT / ".runtime"
    runtime.mkdir(exist_ok=True)
    directory = Path(tempfile.mkdtemp(prefix="report-benchmark-", dir=runtime))
    print(f"Isolated logs and database: {directory}", flush=True)
    jar = PROJECT / "server/target/rehab-next-server-0.1.0.jar"
    h2_port, api_port = unused_port(), unused_port()
    api = f"http://127.0.0.1:{api_port}/api/v1"
    jdbc = f"jdbc:h2:tcp://127.0.0.1:{h2_port}/./benchmark"
    classpath = os.pathsep.join((str(args.h2.resolve()), str(PROJECT / "server/target/classes")))
    java = str(args.java.resolve())
    with ExitStack() as stack:
        def run(name, *arguments):
            log = stack.enter_context((directory / f"{name}.log").open("wb"))
            process = subprocess.Popen([java, *arguments], cwd=directory, stdout=log, stderr=subprocess.STDOUT)
            stack.callback(stop, process)
            return process

        h2 = run("h2", "-cp", classpath, "org.h2.tools.Server", "-tcp", "-tcpPort", str(h2_port),
                 "-baseDir", str(directory), "-ifNotExists")
        wait_for(lambda: open_connection(h2_port), [h2])
        app = run("app", "-jar", str(jar), f"--server.port={api_port}", f"--spring.datasource.url={jdbc}", "--rehab.mongo-uri=")
        wait_for(lambda: request(api + "/health")["status"] == "ok", [h2, app])
        subprocess.run([java, "-cp", classpath, "org.h2.tools.RunScript", "-url", jdbc,
                        "-user", "sa", "-script", str(HERE / "seed.sql")], cwd=directory, check=True, timeout=180)
        count_query = """SELECT COUNT(*) FROM observation_frames_0;
                         SELECT COUNT(*) FROM observation_frames_1;"""
        verified = subprocess.check_output([java, "-cp", classpath, "org.h2.tools.Shell",
                                            "-url", jdbc, "-user", "sa", "-password", "", "-sql", count_query],
                                           cwd=directory, text=True, timeout=20)
        assert verified.splitlines().count("100000") == 2, verified
        token = request(api + "/workspace/login", payload={"username": "teacher", "password": "Demo123!"})["token"]
        checks = [
            ("/observation-pages?page=1&size=10", lambda r: r["total"] == 200000 and len(r["items"]) == 10),
            ("/observation-pages?page=10000&size=10", lambda r: r["total"] == 200000 and len(r["items"]) == 10),
            ("/observation-statistics", lambda r: r["totals"]["reports"] == 200000),
        ]
        output = {
            "rows_per_capture_table": [100000, 100000],
            "scope": "local H2, isolated test data, one synthetic frame per report, GET only",
            "results": [measure(api, path, token, match, args.requests, args.concurrency) for path, match in checks],
        }
        (directory / "results.json").write_text(json.dumps(output, indent=2), encoding="utf-8")
        print(json.dumps(output, indent=2), flush=True)


if __name__ == "__main__":
    main()
