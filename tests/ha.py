"""Starts a real, empty Home Assistant with three years of made-up data. For the tests only."""

import asyncio
from datetime import datetime, timedelta
import json
import math
from pathlib import Path
import shutil
import socket
import sqlite3
import subprocess
import sys
import time
from zoneinfo import ZoneInfo

import aiohttp

ROOT = Path(__file__).parent.parent
ZONE = ZoneInfo("Europe/Amsterdam")
HOUR = 3600


def sensor(name, state, unit, kind, cls):
    return {"name": name, "unique_id": name, "state": str(state), **({"unit_of_measurement": unit} if unit else {}), **({"device_class": kind} if kind else {}), **({"state_class": cls} if cls else {})}


def day_part(ts):
    return ((ts % 86400) / 86400) * 2 * math.pi


def year_part(ts):
    return ((ts % (365.25 * 86400)) / (365.25 * 86400)) * 2 * math.pi


MEANS = {
    "sensor.living_temperature": ("°C", "temperature", lambda t: 19.5 - 2 * math.cos(year_part(t)) - math.cos(day_part(t)) + 0.4 * math.sin(t / 7000)),
    "sensor.living_humidity": ("%", "unitless", lambda t: 52 + 8 * math.cos(year_part(t)) + 4 * math.sin(day_part(t))),
    "sensor.house_power": ("W", "power", lambda t: 320 + 180 * math.sin(day_part(t)) + 250 * (math.sin(t / 3000) > 0.8)),
}
SUMS = {
    "sensor.meter_low": ("kWh", "energy", lambda t: 0.18 + 0.05 * math.cos(year_part(t))),
    "sensor.meter_high": ("kWh", "energy", lambda t: 0.25 + 0.1 * math.sin(day_part(t))),
    "sensor.meter_return": ("kWh", "energy", lambda t: max(0, -math.cos(day_part(t)) * 0.5 * (1 - math.cos(year_part(t))))),
    "sensor.compressor_hours": ("h", "duration", lambda t: float((t // HOUR) % 24 >= 24 - max(0, 9 + 11 * math.cos(year_part(t)) + 5 * math.sin(t // 86400 * 2.3)))),
    "sensor.gas_meter": ("m³", "volume", lambda t: 0.12 + 0.1 * math.cos(year_part(t))),
}
TEMPLATES = [
    sensor("Living temperature", round(MEANS["sensor.living_temperature"][2](time.time()), 1), "°C", "temperature", "measurement"), sensor("Living humidity", round(MEANS["sensor.living_humidity"][2](time.time()), 1), "%", "humidity", "measurement"),
    sensor("House power", round(MEANS["sensor.house_power"][2](time.time()), 1), "W", "power", "measurement"), sensor("Meter low", 5000, "kWh", "energy", "total_increasing"), sensor("Meter high", 6000, "kWh", "energy", "total_increasing"),
    sensor("Meter return", 3000, "kWh", "energy", "total_increasing"), sensor("Gas meter", 2500, "m³", "gas", "total_increasing"), sensor("Compressor hours", 9000, "h", "duration", "total_increasing"), sensor("No class", 7, "ppm", None, None), sensor("Words", "hello", None, None, None),
]


class Server:
    def __init__(self, folder: Path):
        self.folder = folder
        with socket.socket() as sock:
            sock.bind(("127.0.0.1", 0))
            self.port = sock.getsockname()[1]
        self.url = f"http://127.0.0.1:{self.port}"

    async def start(self):
        config = {"http": {"server_host": "127.0.0.1", "server_port": self.port}, "homeassistant": {"time_zone": "Europe/Amsterdam", "unit_system": "metric"}, "frontend": None, "config": None, "history": None, "recorder": {"commit_interval": 0},
                  "template": [{"sensor": TEMPLATES}], "input_boolean": {"pump": {"name": "Pump"}, "lamp": {"name": "Hall lamp"}}}
        (self.folder / "configuration.yaml").write_text(json.dumps(config))  # JSON is YAML too
        (self.folder / "www").mkdir()
        shutil.copy(ROOT / "history-charts-card.js", self.folder / "www")
        self.run()
        try:
            await self.first()
            self.stop()
            self.history()
            self.run()
            await self.ready()
            try:  # keep the test port
                await self.call("http/config/promote")
            except RuntimeError:
                pass  # not needed on this version
        except BaseException:
            self.stop()
            print((self.folder / "output.txt").read_text()[-8000:])
            raise

    def run(self):
        self.log = open(self.folder / "output.txt", "a")
        self.process = subprocess.Popen([sys.executable, "-m", "homeassistant", "--config", str(self.folder)], stdout=self.log, stderr=self.log, cwd=self.folder)

    def stop(self):
        self.process.terminate()
        try:
            self.process.wait(60)
        except subprocess.TimeoutExpired:
            self.process.kill()
        self.log.close()

    async def wait(self, http, path, good):
        for _ in range(300):
            if self.process.poll() is not None:
                raise RuntimeError("Home Assistant stopped")
            try:
                async with http.get(self.url + path) as answer:
                    if answer.status == 200 and good(await answer.json()):
                        return
            except aiohttp.ClientError:
                pass
            await asyncio.sleep(1)
        raise RuntimeError("Home Assistant does not start")

    async def first(self):
        client = f"{self.url}/"
        async with aiohttp.ClientSession() as http:
            await self.wait(http, "/api/onboarding", lambda _: True)
            async with http.post(f"{self.url}/api/onboarding/users", json={"client_id": client, "name": "Test", "username": "admin", "password": "example-admin", "language": "en"}) as answer:
                code = (await answer.json())["auth_code"]
            async with http.post(f"{self.url}/auth/token", data={"grant_type": "authorization_code", "code": code, "client_id": client}) as answer:
                self.token = await answer.json()
            self.header = {"Authorization": f"Bearer {self.token['access_token']}"}
            for step, data in (("core_config", {}), ("analytics", {}), ("integration", {"client_id": client, "redirect_uri": client})):
                async with http.post(f"{self.url}/api/onboarding/{step}", json=data, headers=self.header) as answer:
                    await answer.read()
        await self.ready()
        now = int(datetime.now().timestamp()) // HOUR * HOUR
        begin = int(datetime(datetime.now().year - 2, 3, 1, tzinfo=ZONE).timestamp())
        utc = lambda ts: datetime.fromtimestamp(ts, ZONE).isoformat()  # noqa: E731
        for kind, group in ((0, SUMS), (1, MEANS)):
            for entity, (unit, unit_class, f) in group.items():
                stats, total = [], 0
                for ts in range(begin, now, HOUR):
                    value = f(ts)
                    total += value
                    stats.append({"start": utc(ts), **({"mean": value, "min": value * 0.97, "max": value * 1.04} if kind else {"state": total, "sum": total})})
                await self.call("recorder/import_statistics", metadata={"mean_type": kind, "has_sum": not kind, "name": None, "source": "recorder", "statistic_id": entity, "unit_class": unit_class, "unit_of_measurement": unit}, stats=stats)
        for _ in range(120):  # it is saved in the background
            rows = await self.call("recorder/statistics_during_period", start_time=utc(now - 3 * HOUR), statistic_ids=[*SUMS, *MEANS], period="hour", types=["mean", "sum"])
            if len(rows) == len(SUMS) + len(MEANS):
                break
            await asyncio.sleep(1)
        else:
            raise RuntimeError("The made-up data was not saved")

    def history(self):
        """Five-minute numbers and switches cannot be imported, so they go straight in the database."""
        db = sqlite3.connect(self.folder / "home-assistant_v2.db")
        now = int(datetime.now().timestamp()) // 300 * 300
        ids = dict(db.execute("select statistic_id, id from statistics_meta"))
        for entity, (_, _, f) in MEANS.items():
            db.execute("delete from statistics_short_term where metadata_id=?", (ids[entity],))
            db.executemany("insert into statistics_short_term (created_ts, metadata_id, start_ts, mean, min, max) values (?,?,?,?,?,?)", [(t, ids[entity], t, f(t), f(t) - 0.1, f(t) + 0.1) for t in range(now - 7 * 86400, now - 300, 300)])
        hour = now // HOUR * HOUR
        for entity, (_, _, f) in SUMS.items():  # the hour that is not finished: 0.1 per five minutes
            db.execute("delete from statistics_short_term where metadata_id=?", (ids[entity],))
            total = db.execute("select sum from statistics where metadata_id=? order by start_ts desc limit 1", (ids[entity],)).fetchone()[0]
            db.executemany("insert into statistics_short_term (created_ts, metadata_id, start_ts, state, sum) values (?,?,?,?,?)", [(t, ids[entity], t, total, total + (max(0, (t - hour) / 300 + 1) * 0.1 if entity != "sensor.compressor_hours" else 0)) for t in range(hour - 600, now, 300)])
        metas = dict(db.execute("select entity_id, metadata_id from states_meta"))
        def states(entity, rows):
            db.execute("update states set old_state_id=null where metadata_id=?", (metas[entity],))
            db.execute("delete from states where metadata_id=?", (metas[entity],))
            db.executemany("insert into states (state, metadata_id, last_updated_ts, last_reported_ts, origin_idx) values (?,?,?,?,0)", [(s, metas[entity], t, t) for t, s in rows])
        states("input_boolean.pump", [(now - 8 * 86400, "off")] + [x for d in range(7, -1, -1) for h in (14, 8, 2) for x in ((now - d * 86400 - h * HOUR, "on"), (now - d * 86400 - h * HOUR + 1200, "off"))])
        states("input_boolean.lamp", [(now - 9 * 86400, "off"), (now - 5 * HOUR, "on"), (now - 2 * HOUR, "unavailable"), (now - HOUR, "off")])
        states("sensor.no_class", [(now - 9 * 86400 + i * 1800, str(400 + 200 * math.sin(i / 9))) for i in range(9 * 48)])
        db.commit()
        db.close()

    async def ready(self):
        async with aiohttp.ClientSession(headers=self.header) as http:
            await self.wait(http, "/api/config", lambda c: c["state"] == "RUNNING")

    async def call(self, command, **data):
        async with aiohttp.ClientSession() as http, http.ws_connect(f"{self.url.replace('http', 'ws')}/api/websocket", max_msg_size=0) as ws:
            await ws.receive_json()
            await ws.send_json({"type": "auth", "access_token": self.token["access_token"]})
            assert (await ws.receive_json())["type"] == "auth_ok"
            await ws.send_json({"id": 1, "type": command, **data})
            answer = await ws.receive_json()
            if not answer["success"]:
                raise RuntimeError(f"{command}: {answer['error']}")
            return answer["result"]

    async def dashboard(self, cards):
        if not any(d["url_path"] == "test-charts" for d in await self.call("lovelace/dashboards/list")):
            await self.call("lovelace/resources/create", res_type="module", url="/local/history-charts-card.js")
            await self.call("lovelace/dashboards/create", url_path="test-charts", title="Charts", mode="storage", show_in_sidebar=True, require_admin=False)
        await self.call("lovelace/config/save", url_path="test-charts", config={"views": [{"title": "Charts", "type": "sections", "max_columns": 3, "sections": [{"type": "grid", "cards": [c]} for c in cards]}]})
