"""Verify a real MongoDB upload, two BSON chunks and the SQL fallback on shutdown."""

import argparse
from contextlib import ExitStack
import json
from pathlib import Path
import subprocess
import tempfile
import time
import urllib.error

from benchmark import PROJECT, JAVA, TOOLS, open_connection, request, stop, unused_port, wait_for


def main():
    args = argparse.ArgumentParser(description=__doc__)
    args.add_argument("--java", type=Path, default=JAVA)
    args.add_argument("--mongo", type=Path, default=TOOLS / "mongodb-8.0.16/bin/mongod.exe")
    settings = args.parse_args()
    runtime = PROJECT / ".runtime"
    runtime.mkdir(exist_ok=True)
    directory = Path(tempfile.mkdtemp(prefix="mongo-archive-smoke-", dir=runtime))
    (directory / "data").mkdir()
    mongo_port, port = unused_port(), unused_port()
    api = f"http://127.0.0.1:{port}/api/v1"
    jar = PROJECT / "server/target/rehab-next-server-0.1.0.jar"
    with ExitStack() as stack:
        def run(name, *command):
            log = stack.enter_context((directory / f"{name}.log").open("wb"))
            process = subprocess.Popen(command, stdout=log, stderr=subprocess.STDOUT, cwd=directory)
            stack.callback(stop, process)
            return process

        mongo = run("mongo", str(settings.mongo.resolve()), "--dbpath", str(directory / "data"),
                    "--bind_ip", "127.0.0.1", "--port", str(mongo_port))
        wait_for(lambda: open_connection(mongo_port), [mongo])
        app = run("app", str(settings.java.resolve()), "-jar", str(jar), f"--server.port={port}",
                  "--spring.datasource.url=jdbc:h2:mem:archive_smoke;DB_CLOSE_DELAY=-1",
                  f"--rehab.mongo-uri=mongodb://127.0.0.1:{mongo_port}", "--rehab.archive-interval-ms=500")
        wait_for(lambda: request(api + "/health")["status"] == "ok", [mongo, app])

        def login(username):
            return request(api + "/workspace/login", payload={"username": username, "password": "Demo123!"})["token"]

        token = login("trainee")
        plans = request(api + "/plans", token)
        item = next(item["id"] for plan in plans for item in plan["items"] if item["exercise"] == "elbow_flexion")
        frames = [{"time": i / 10, "width": 640, "height": 480, "poses": 0, "points": []} for i in range(101)]
        report = request(api + "/observations", token, {"planItemId": item, "setNumber": 1, "frames": frames})
        path = api + f"/observations/{report['id']}/samples"
        wait_for(lambda: request(path, token)["storage"] == "mongodb", [mongo, app])
        first, last = request(path, token), request(path + "?chunk=1", token)
        assert first["storage"] == last["storage"] == "mongodb"
        assert first["frames"] + last["frames"] == frames
        assert first["chunks"] == 2 and last["totalFrames"] == 101
        try:
            request(path, login("teacher2"))
        except urllib.error.HTTPError as error:
            assert error.code == 403
        else:
            raise AssertionError("An unrelated guide read the archive")
        stop(mongo)
        fallback = request(path + "?chunk=1", token)
        assert fallback["storage"] == "sql" and fallback["frames"] == frames[100:]
        print(json.dumps({"mongodb_chunks": 2, "frames": 101, "foreign_guide_status": 403,
                          "fallback_storage": fallback["storage"], "logs": str(directory)}))


if __name__ == "__main__":
    main()
