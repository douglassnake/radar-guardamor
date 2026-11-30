#!/usr/bin/env python3
"""Deterministic browser smoke test. Fixtures are never published or shown to users."""
from datetime import datetime, timedelta
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from urllib.parse import urlparse, parse_qs
from zoneinfo import ZoneInfo
import base64

from playwright.sync_api import sync_playwright

SITE = Path(__file__).resolve().parents[1] / "site"
NOW = datetime.now(ZoneInfo("America/Sao_Paulo"))
START = NOW.replace(minute=0, second=0, microsecond=0)
HOURS = [(START + timedelta(hours=i)).strftime("%Y-%m-%dT%H:%M") for i in range(24)]
DAYS = [(NOW.date() + timedelta(days=i)).isoformat() for i in range(5)]
PNG = base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p1sAAAAASUVORK5CYII=")
CURRENT = {"temperature_2m": 24, "relative_humidity_2m": 80, "precipitation": 0, "weather_code": 2,
           "wind_speed_10m": 10, "wind_direction_10m": 90, "wind_gusts_10m": 22}
HOURLY = {"time": HOURS}
for key, value in {**CURRENT, "dew_point_2m": 18, "precipitation_probability": 45,
                   "pressure_msl": 1010, "cape": 450, "convective_inhibition": -10,
                   "lifted_index": -1, "thunderstorm_probability": 10, "lightning_potential": 0}.items():
    HOURLY[key] = [value] * len(HOURS)
DAILY = {"time": DAYS, "precipitation_probability_max": [0, 25, 55, 80, 100],
         "precipitation_sum": [0, 1, 3, 8, 12], "weather_code": [0, 2, 61, 80, 95]}
FORECAST = {"current": CURRENT, "hourly": HOURLY, "daily": DAILY}

class Handler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass

def main():
    server = ThreadingHTTPServer(("127.0.0.1", 0), partial(Handler, directory=str(SITE)))
    Thread(target=server.serve_forever, daemon=True).start()
    base = f"http://127.0.0.1:{server.server_port}"

    def mock(route):
        url = urlparse(route.request.url)
        if url.netloc == f"127.0.0.1:{server.server_port}":
            return route.continue_()
        if url.netloc.endswith("open-meteo.com") and "/v1/" in url.path:
            query = parse_qs(url.query)
            count = len(query.get("latitude", [""])[0].split(","))
            return route.fulfill(json=[FORECAST] * count if count > 1 else FORECAST,
                                 headers={"Access-Control-Allow-Origin": "*"})
        if url.netloc == "api.rainviewer.com":
            return route.fulfill(json={"host": "https://tilecache.rainviewer.com",
                "radar": {"past": [{"time": int(NOW.timestamp())-600, "path": "/mock1"},
                                   {"time": int(NOW.timestamp()), "path": "/mock2"}]}},
                headers={"Access-Control-Allow-Origin": "*"})
        if url.path.endswith(".png"):
            return route.fulfill(body=PNG, content_type="image/png")
        return route.abort()

    try:
        with sync_playwright() as p:
            browser = p.chromium.launch()
            for width in (390, 768, 1100, 1440):
                context = browser.new_context(viewport={"width": width, "height": 900},
                                              service_workers="block")
                context.route("**/*", mock)
                page = context.new_page()
                errors = []
                page.on("pageerror", lambda error: errors.append(str(error)))
                page.goto(base, wait_until="domcontentloaded", timeout=30000)
                page.locator("#rain5dGrid .rain-day-track").first.wait_for(timeout=20000)
                assert page.locator("#rain5dGrid .rain-day-card").count() == 5
                assert page.locator("#rain2hGrid .rain-hour-card").count() == 2
                assert "100%" in page.locator("#rain5dSummary").inner_text()
                page.locator(".own-radar-stage").wait_for(timeout=15000)
                page.wait_for_function("document.querySelector('.own-radar-base img') !== null")
                assert page.locator("#map").count() == 1
                assert page.locator(".own-radar-stage").count() == 1
                assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 2"), f"overflow: {width}"
                display = page.locator(".app-shell").evaluate("el => getComputedStyle(el).display")
                assert (display == "grid") == (width >= 1100), (width, display)
                if width >= 1100:
                    a = page.locator(".rain-next2").bounding_box()
                    b = page.locator(".rain-next5").bounding_box()
                    assert abs(a["y"] - b["y"]) <= 2, (width, a, b)
                    assert b["x"] >= a["x"] + a["width"] - 2
                    assert page.locator("#map").bounding_box()["height"] >= 430
                    radar = page.locator(".dashboard-radar").bounding_box()
                    cptec = page.locator("#cptecPanel").bounding_box()
                    assert abs(radar["y"] - cptec["y"]) <= 2
                page.locator("#aboutRisk").click()
                assert page.locator("#riskDialog").is_visible()
                page.locator('#riskDialog [data-close="riskDialog"]').click()
                page.locator("#installHelp").click()
                assert page.locator("#installDialog").is_visible()
                page.locator('#installDialog [data-close="installDialog"]').click()
                page.locator("#citySelect").select_option("paracatu-mg")
                page.wait_for_function("document.getElementById('appTitle').textContent.includes('Paracatu')")
                page.locator("#rain5dGrid .rain-day-track").first.wait_for(timeout=20000)
                assert not errors, errors
                context.close()
                print(f"OK: {width}px")
            browser.close()
    finally:
        server.shutdown()
        server.server_close()

if __name__ == "__main__":
    main()
