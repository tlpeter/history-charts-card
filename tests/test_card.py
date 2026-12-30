"""The card in a real Home Assistant, in a real browser."""

import asyncio
from datetime import datetime, timedelta
import json
import os
from pathlib import Path
import re

from ha import HOUR, ROOT, SUMS, ZONE, Server
from playwright.async_api import async_playwright
import pytest

TYPE = "custom:history-charts-card"
CLIMATE = ["sensor.living_temperature", "sensor.living_humidity"]
METERS = {"entities": ["sensor.meter_low", "sensor.meter_high"], "return_entities": ["sensor.meter_return"], "title": "Electricity"}


@pytest.fixture(scope="module")
def loop():
    loop = asyncio.new_event_loop()
    yield loop
    loop.close()


@pytest.fixture(scope="module")
def server(loop, tmp_path_factory):
    server = Server(tmp_path_factory.mktemp("ha"))
    loop.run_until_complete(server.start())
    yield server
    server.stop()


class Page:
    """One dashboard in a new browser."""

    def __init__(self, server, cards, width=460, dark=False, language="en", height=1000):
        self.server, self.cards, self.width, self.dark, self.language, self.height, self.errors = server, [{"type": TYPE, **c} for c in cards], width, dark, language, height, []

    async def __aenter__(self):
        await self.server.dashboard(self.cards)
        self.play = await async_playwright().start()
        self.browser = await self.play.chromium.launch(executable_path=os.environ.get("CHROME") or None)
        context = await self.browser.new_context(viewport={"width": self.width, "height": self.height}, color_scheme="dark" if self.dark else "light", device_scale_factor=2)
        token = json.dumps({**self.server.token, "hassUrl": self.server.url, "clientId": f"{self.server.url}/", "expires": 9999999999999})
        await context.add_init_script(f"localStorage.hassTokens = {json.dumps(token)}; localStorage.selectedLanguage = {json.dumps(json.dumps(self.language))}; localStorage.dockedSidebar = '\"always_hidden\"';")
        self.page = await context.new_page()
        self.page.on("pageerror", lambda e: self.errors.append(str(e)))
        await self.page.goto(f"{self.server.url}/test-charts/0")
        self.card = self.page.locator("history-charts-card").first
        await self.card.locator("ha-card").wait_for(timeout=60000)
        await self.still()
        return self

    async def __aexit__(self, *_):
        await self.browser.close()
        await self.play.stop()

    async def still(self):
        await self.page.wait_for_function("() => { const all = []; const walk = r => r.querySelectorAll('*').forEach(e => { if (e.localName === 'history-charts-card') all.push(e); if (e.shadowRoot) walk(e.shadowRoot); }); walk(document); return all.length && all.every(c => c.busy === false && (c.error || c.sections.every(s => s.data))); }", timeout=60000)

    async def tab(self, name):
        await self.card.get_by_role("button", name=name, exact=True).first.click()
        await self.still()


def number(text):
    return float(re.search(r"[\d.,]+", text)[0].replace(",", ""))


def test_meter_below_each_other(loop, server):
    async def run():
        async with Page(server, [{"entity": "sensor.gas_meter"}], height=1800) as p:
            now = datetime.now(ZONE)
            today = now.replace(hour=0, minute=0, second=0, microsecond=0)
            midnight, hour = int(today.timestamp()), int(now.timestamp()) // HOUR * HOUR
            f = SUMS["sensor.gas_meter"][2]
            assert await p.card.evaluate("c => c.sections.map(s => s.view).join()") == "week,month,year,compare"
            values = "(c, i) => c.sections[i].data.panels[0].series[0].values"
            week, month, year = [await p.card.evaluate(values, i) for i in range(3)]
            assert (len(week), len(month)) == (168, 31) and len(year) in (365, 366)
            whole = sum(f(t) for t in range(midnight, hour, HOUR))
            extra = month[-1] - whole  # the unfinished hour, 0.1 per five minutes, counted once
            assert -1e-6 <= extra <= 1.3 and abs(extra * 10 - round(extra * 10)) < 1e-3, (month[-1], whole)
            yesterday = int((today - timedelta(days=1)).timestamp())
            assert abs(month[-2] - sum(f(t) for t in range(yesterday, midnight, HOUR))) < 1e-6
            assert abs(week[-2] - f(hour - HOUR)) < 1e-6
            assert month == year[-31:]
            tiles = await p.card.evaluate("c => c.tiles.map(t => t.used)")
            assert abs(tiles[0] - month[-1]) < 1e-6 and abs(tiles[1] - sum(month[-now.day:])) < 1e-6
            assert abs(tiles[2] - whole - extra - sum(f(t) for t in range(int(datetime(now.year, 1, 1, tzinfo=ZONE).timestamp()), midnight, HOUR))) < 1e-3
            last = p.card.locator("[data-view=year]")
            await last.get_by_role("button", name="Year before").click()
            await last.get_by_role("button", name="Trend").click()
            assert await p.card.evaluate("c => c.sections[2].shown(c.sections[2].data.panels[0]).length") == 3
            await last.get_by_role("button", name="1m", exact=True).click()
            assert 28 <= await last.locator("path.mark").count() <= 32
            assert await p.card.evaluate("c => c.sections[1].zoom") is None, "every chart has its own zoom"
            both = p.card.locator("[data-view=compare]")
            assert [x.strip() for x in await both.locator(".legend button").all_inner_texts()] == [str(now.year - i) for i in (2, 1, 0)]
            await both.get_by_role("button", name="Quarter").click()
            await both.get_by_text("Q3").wait_for()
            assert not p.errors
    loop.run_until_complete(run())


def test_measurements(loop, server):
    async def run():
        async with Page(server, [{"entities": CLIMATE}], height=1800) as p:
            await p.page.wait_for_timeout(1000)  # the page itself is still moving
            week = p.card.locator("[data-view=week]")
            assert await week.locator("svg").count() == 1, "temperature and humidity together, with two axes"
            assert await p.card.evaluate("c => c.sections[0].drawn[0].ys.length") == 2
            chart = await week.locator("svg").bounding_box()
            await p.page.mouse.move(chart["x"] + 200, chart["y"] + 100, steps=3)
            await week.locator(".tip").wait_for(timeout=5000)
            await p.page.mouse.move(chart["x"] + 330, chart["y"] + 100, steps=3)  # in the last day, that has data
            tip = await week.locator(".tip").inner_text()
            assert "°C" in tip and "%" in tip
            await p.page.mouse.down()
            await p.page.mouse.move(chart["x"] + 360, chart["y"] + 100, steps=4)
            await p.page.mouse.up()
            assert await p.card.evaluate("c => c.sections[0].zoom[1] - c.sections[0].zoom[0]") < 24 * HOUR * 1000
            await week.get_by_role("button", name="Reset").click()
            assert await p.card.evaluate("c => c.sections[0].zoom") is None
            await week.locator("svg").focus()
            await p.page.keyboard.press("ArrowLeft")
            assert await week.locator(".tip").is_visible()
            await week.get_by_role("button", name="Table").click()
            assert await week.locator("table").count() == 1
            assert not p.errors
    loop.run_until_complete(run())


def test_buttons(loop, server):
    async def run():
        async with Page(server, [{"entity": "sensor.gas_meter", "layout": "tabs", "default_view": "month"}]) as p:
            assert await p.card.locator("section").count() == 1
            for name, view in (("Day", "day"), ("Week", "week"), ("Year", "year"), ("Compare", "compare")):
                await p.tab(name)
                assert await p.card.locator(f"[data-view={view}] svg").count() == 1, view
            assert not p.errors
    loop.run_until_complete(run())


def test_switches(loop, server):
    async def run():
        async with Page(server, [{"entities": ["input_boolean.pump", "input_boolean.lamp"]}]) as p:
            text = await p.card.locator("[data-view=day] svg").inner_html()
            assert "3 times on" in text and "once on" in text
            assert await p.card.locator("[data-view=year]").count() == 0
            assert "Hall lamp: Unavailable" in await p.card.locator(".log").inner_text()
            assert not p.errors
    loop.run_until_complete(run())


def test_messages(loop, server):
    async def run():
        cards = [{"entity": "sensor.gone"}, {"entity": "sensor.words"}, {"entities": ["sensor.gas_meter", "sensor.living_humidity"]}, {"entity": "sensor.no_class", "views": ["week", "year"]}, {"entities": []}]
        async with Page(server, cards, height=2600) as p:
            notes = [await c.locator(".note").inner_text() for c in await p.page.locator("history-charts-card").all()]
            for note, part in zip(notes, ("does not exist", "no numbers", "another kind", "no state class", "Choose a sensor")):
                assert part in note
            assert not p.errors
        async with Page(server, [{"entity": "sensor.no_class"}]) as p:
            assert await p.card.evaluate("c => c.sections[0].data.panels[0].series[0].points.length") > 300
    loop.run_until_complete(run())


def test_editor(loop, server):
    async def run():
        async with Page(server, [{"entities": CLIMATE}], width=1300, language="nl") as p:
            await p.page.goto(f"{server.url}/test-charts/0?edit=1")
            await p.card.wait_for()
            await p.page.wait_for_timeout(2000)
            await p.page.locator("hui-card-edit-mode").first.hover()
            await p.page.locator("hui-card-edit-mode .edit, hui-card-edit-mode .control").first.click()
            form = p.page.locator("hui-dialog-edit-card ha-form").first
            await form.wait_for(timeout=20000)
            for text in ("Sensoren of schakelaars", "Teruglevering", "Begin met"):
                await p.page.locator("hui-dialog-edit-card").get_by_text(text, exact=False).first.wait_for(timeout=20000)
            await p.page.wait_for_timeout(1500)
            if os.environ.get("SHOTS"):
                await p.page.screenshot(path=str(ROOT / "docs" / "editor.png"))
            assert not p.errors
    loop.run_until_complete(run())


@pytest.mark.skipif(not os.environ.get("SHOTS"), reason="only to make the pictures of the README")
def test_pictures(loop, server):
    async def run():
        folder = Path(ROOT / "docs")
        sets = {
            "meter": ([{"entity": "sensor.compressor_hours", "title": "Heat pump compressor"}], {"width": 940, "height": 1420, "dark": True}),
            "climate": ([{"entities": CLIMATE, "title": "Living room"}], {"width": 940, "height": 1520}),
            "cards": ([{**METERS, "layout": "tabs", "default_view": "month"}, {"entities": CLIMATE, "title": "Living room", "layout": "tabs"}, {"entities": ["input_boolean.pump", "input_boolean.lamp"], "title": "Switches", "layout": "tabs"}], {"width": 1300, "height": 680}),
            "phone": ([{"entity": "sensor.compressor_hours", "title": "Compressor"}], {"width": 390, "height": 1500, "language": "nl"}),
        }
        for name, (cards, options) in sets.items():
            async with Page(server, cards, **options) as p:
                await p.page.wait_for_timeout(1000)
                await p.page.screenshot(path=str(folder / f"{name}.png"))
    loop.run_until_complete(run())
