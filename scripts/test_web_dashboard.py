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
import struct
import zlib
import json

from playwright.sync_api import sync_playwright

SITE = Path(__file__).resolve().parents[1] / "site"
NOW = datetime.now(ZoneInfo("America/Sao_Paulo"))
START = NOW.replace(minute=0, second=0, microsecond=0)
HOURS = [(START + timedelta(hours=i)).strftime("%Y-%m-%dT%H:%M") for i in range(24)]
DAYS = [(NOW.date() + timedelta(days=i)).isoformat() for i in range(10)]
PNG = base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYGD4DwABBAEAX+XDSwAAAABJRU5ErkJggg==")
# PNGs RGBA sem dependências. O centro de Guarda-Mor fica em (65,108) no bloco 47/70, Z7.
def radar_png(offset=None):
    def chunk(kind,data):
        return struct.pack(">I",len(data))+kind+data+struct.pack(">I",zlib.crc32(kind+data))
    raw=bytearray(256*1025)
    if offset is not None:
        for y in range(105,112):
            start=y*1025+1+4*(62+offset)
            raw[start:start+28]=bytes((255,210,0,255))*7
    return (bytes.fromhex("89504e470d0a1a0a") + chunk(b'IHDR',struct.pack(">IIBBBBB",256,256,8,6,0,0,0))+
            chunk(b'IDAT',zlib.compress(raw))+chunk(b'IEND',b''))

TILES=[radar_png(d) for d in (-38,-32,-26,None)]
CURRENT = {"time":NOW.strftime("%Y-%m-%dT%H:%M"), "temperature_2m": 24, "relative_humidity_2m": 80, "precipitation": 0, "weather_code": 2,
           "wind_speed_10m": 10, "wind_direction_10m": 360, "wind_gusts_10m": 22}
HOURLY = {"time": HOURS}
for key, value in {**CURRENT, "dew_point_2m": 18, "precipitation_probability": 45,
                   "pressure_msl": 1010, "cape": 450, "convective_inhibition": -10,
                   "lifted_index": -1, "thunderstorm_probability": 10, "lightning_potential": 0}.items():
    if key != "time":
        HOURLY[key] = [value] * len(HOURS)
DAILY = {"time": DAYS, "precipitation_probability_max": [0, 25, 55, 80, 77, 42, None, 53, 99, 100],
         "precipitation_sum": [0, 1, 3, 8, 12, 0, None, 3, 9, 10.5], "weather_code": [0, 2, 61, 80, 95, 0, None, 2, 80, 95]}
FORECAST = {"current": CURRENT, "hourly": HOURLY, "daily": DAILY}

class Handler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass

def check_map(page, width):
    def click(button):
        page.locator("#"+button).click()

    host = page.locator("#map")
    assert page.locator(".map-ring").count() == 4
    click("mapRings")
    assert page.locator(".map-ring").count() == 0
    click("mapRings")
    original = int(host.get_attribute("data-zoom"))
    click("mapIn")
    assert int(host.get_attribute("data-zoom")) == original+1
    assert page.locator("#mapZoomNote").is_visible()
    assert page.locator(".own-radar-base img").first.get_attribute("src").split("/")[-3] == str(original+1)
    page.wait_for_function("qRadar.textContent.includes('recente')")
    assert page.locator(".own-radar-rain img").first.get_attribute("src").split("/")[-5] == "7"
    click("mapOut")
    assert int(host.get_attribute("data-zoom")) == original
    host.evaluate("el=>el.scrollIntoView({block:'center'})")
    rect = host.bounding_box()
    x, y = rect["x"] + rect["width"]/2, rect["y"] + rect["height"]/2
    page.mouse.move(x,y)
    page.mouse.down()
    page.mouse.move(x+60,y+35,steps=5)
    page.mouse.up()
    assert "km de" in page.locator("#mapOffset").inner_text()
    click("mapHome")
    assert page.locator("#mapOffset").inner_text()=="Guarda-Mor"
    host.press("ArrowRight")
    assert "km de" in page.locator("#mapOffset").inner_text()
    host.press("Home")
    if width==390:
        # Dois dedos, sem dados de localização reais.
        host.evaluate("el=>el.scrollIntoView({block:'center'})")
        rect = host.bounding_box()
        x, y = rect["x"] + rect["width"]/2, rect["y"] + rect["height"]/2
        session = page.context.new_cdp_session(page)
        session.send("Emulation.setTouchEmulationEnabled", {"enabled":True,"maxTouchPoints":2})
        for action, gap in [("touchStart",35),("touchMove",55),("touchMove",75),("touchEnd",0)]:
            points=[dict(x=x+direction*gap,y=y,id=i+1) for i,direction in enumerate([-1,1])] if gap else []
            session.send("Input.dispatchTouchEvent", dict(type=action,touchPoints=points))
        page.wait_for_function("document.getElementById('map').dataset.zoom == "+str(original+1),timeout=5000)
        session.detach()
        click("mapCity")
    if width in (390,1440):
        click("radarPrev")
        page.wait_for_function("qRadar.textContent.includes('Histórico')")
        assert page.locator(".echo-next").count()==0
        assert page.locator(".echo-pointer").count()==0
        assert "Histórico" in page.locator("#flowPeriod").inner_text()
        assert page.locator("#windRoute").inner_text()=="SO → NE"
        click("radarPlay")
        page.wait_for_function("qRadar.textContent.includes('recente')")
        click("radarPlay")
        assert "Animar" in page.locator("#radarPlay").inner_text()
    assert page.evaluate("window.locationCalls") == 0
    click("mapGPS")
    assert "negada" in page.locator("#mapMessage").inner_text()
    assert page.locator(".own-radar-name").inner_text()=="Guarda-Mor"
    page.evaluate("window.gpsMode='allow'")
    click("mapGPS")
    page.locator(".gps-pin").wait_for(timeout=4000)
    assert "Minha posição" in page.locator(".own-radar-name").inner_text()
    assert "Guarda-Mor" in page.locator("#mapReference").inner_text()
    assert page.locator("#flowCity").inner_text()=="Guarda-Mor"
    assert page.locator("#citySelect").input_value()=="guarda-mor-mg"
    assert page.evaluate("!JSON.stringify(localStorage).includes('-18.123456')")
    click("mapCity")
    assert page.locator(".gps-pin").count() == 0
    assert page.locator(".own-radar-name").inner_text()=="Guarda-Mor"


def main():
    server = ThreadingHTTPServer(("127.0.0.1", 0), partial(Handler, directory=str(SITE)))
    Thread(target=server.serve_forever, daemon=True).start()
    base = f"http://127.0.0.1:{server.server_port}"

    scenario = {}
    def mock(route):
        url = urlparse(route.request.url)
        if url.netloc == f"127.0.0.1:{server.server_port}":
            if url.path.endswith("v5.json"):
                data = json.loads((SITE / "data/guardamor/v5.json").read_text())
                stamp = (NOW - timedelta(minutes=scenario.get("station_age", 10))).isoformat()
                data.update(release=23, generated_at=NOW.isoformat(), observations=[
                    dict(official=True, local=True, time=stamp, rain=0,
                         station=dict(name="Teste", network="INMET", distance_km=3))])
                return route.fulfill(json=data)
            return route.continue_()
        if url.netloc.endswith("open-meteo.com") and "/v1/" in url.path:
            if scenario.get("offline") or (scenario.get("single") and url.path in ("/v1/gfs", "/v1/dwd-icon")):
                return route.abort()
            query = parse_qs(url.query)
            if "cloud_cover_700hPa" in query.get("hourly", [""])[0]:
                hours=[(START+timedelta(hours=h)).strftime("%Y-%m-%dT%H:%M") for h in range(-3,2)]
                cover=0 if scenario.get("clear_sky") else 70
                return route.fulfill(json={"elevation":700,"hourly":{
                    "time":hours, "wind_direction_10m":[225]*5, "wind_speed_10m":[24]*5,
                    "cloud_cover_700hPa":[cover]*5,"geopotential_height_700hPa":[3100]*5,
                    "wind_speed_700hPa":[33]*5,"wind_direction_700hPa":[90]*5
                }},headers={"Access-Control-Allow-Origin":"*"})
            if "daily" in query and "precipitation_probability_max" in query["daily"][0]:
                scenario["forecast_days"] = query.get("forecast_days")
            count = len(query.get("latitude", [""])[0].split(","))
            return route.fulfill(json=[FORECAST] * count if count > 1 else FORECAST,
                                 headers={"Access-Control-Allow-Origin": "*"})
        if url.netloc == "api.rainviewer.com":
            if scenario.get("radar_error"):
                return route.abort()
            return route.fulfill(json={"host": "https://tilecache.rainviewer.com",
                "radar": {"past": [{"time": int(NOW.timestamp())-1200-scenario.get("delay",0), "path": "/mock0"},
                                   {"time": int(NOW.timestamp())-600-scenario.get("delay",0), "path": "/mock1"},
                                   {"time": int(NOW.timestamp())-scenario.get("delay",0), "path": "/mock2"}]}},
                headers={"Access-Control-Allow-Origin": "*"})
        if url.path.endswith(".png"):
            if "/coverage/" in url.path and scenario.get("mask_error"):
                return route.abort()
            if scenario.get('echo') and url.netloc=="tilecache.rainviewer.com":
                tile=TILES[3]
                if '/7/47/70/' in url.path and url.path.startswith('/mock'):
                    tile=TILES[int(url.path[5])]
                return route.fulfill(body=tile,content_type="image/png",headers={"Access-Control-Allow-Origin":"*"})
            return route.fulfill(body=PNG, content_type="image/png", headers={"Access-Control-Allow-Origin":"*"})
        return route.abort()

    try:
        with sync_playwright() as p:
            browser = p.chromium.launch()
            for width in (390, 768, 1100, 1440):
                scenario.clear()
                context = browser.new_context(viewport={"width": width, "height": 900},
                                              service_workers="block")
                context.route("**/*", mock)
                page = context.new_page()
                page.add_init_script("""window.locationCalls=0;
                Object.defineProperty(navigator,'geolocation',{value:{getCurrentPosition(ok,err){
                    window.locationCalls++;
                    const resolve=()=>ok({coords:{latitude:-18.123456,longitude:-47.654321,accuracy:7}});
                    if(window.gpsMode==='allow') resolve();
                    else if(window.gpsMode==='late') window.delayed=resolve;
                    else err({code:1});
                }}});""")
                errors = []
                page.on("pageerror", lambda error: errors.append(str(error)))
                page.goto(base, wait_until="domcontentloaded", timeout=30000)
                page.locator("#rainDailyGrid .rain-day-track").first.wait_for(timeout=20000)
                page.wait_for_function("rainDailySummary.textContent.includes('100%')")
                assert scenario.get("forecast_days") == ["10"]
                cards = page.locator("#rainDailyGrid .rain-day-card")
                assert cards.count() == 10
                assert cards.locator("time").evaluate_all("els=>els.map(el=>el.dateTime)") == DAYS
                assert cards.first.locator("strong").inner_text() == "0%"
                toggle = page.locator("#rainDailyToggle")
                if width == 390:
                    assert toggle.is_visible() and not cards.nth(5).is_visible()
                    toggle.click()
                    assert toggle.get_attribute("aria-expanded") == "true"
                else:
                    assert not toggle.is_visible()
                assert cards.last.is_visible()
                assert cards.last.locator("strong").inner_text() == "100%"
                assert "10,5 mm" in cards.last.inner_text()
                assert "Sem dado" in cards.nth(6).inner_text() and "0%" not in cards.nth(6).inner_text()
                assert "9 de 10" in page.locator("#rainDailyStatus").inner_text()
                assert cards.evaluate_all("els=>els.every(el=>el.scrollWidth<=el.clientWidth+1)")
                if width == 390:
                    toggle.click()
                    assert not cards.last.is_visible()
                    assert toggle.get_attribute("aria-expanded") == "false"
                else:
                    assert abs(cards.first.bounding_box()["y"]-cards.nth(5).bounding_box()["y"]) < 1
                assert page.locator("#rain2hGrid .rain-hour-card").count() == 2
                assert "100%" in page.locator("#rainDailySummary").inner_text()
                page.locator(".own-radar-stage").wait_for(timeout=15000)
                page.wait_for_function("document.querySelector('.own-radar-base img') !== null")
                assert page.locator("#map").count() == 1
                assert page.locator(".own-radar-stage").count() == 1
                assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 2"), f"overflow: {width}"
                display = page.locator(".app-shell").evaluate("el => getComputedStyle(el).display")
                assert (display == "grid") == (width >= 1100), (width, display)
                if width >= 1100:
                    a = page.locator(".rain-next2").bounding_box()
                    b = page.locator(".rain-daily").bounding_box()
                    assert abs(a["y"] - b["y"]) <= 2, (width, a, b)
                    assert b["x"] >= a["x"] + a["width"] - 2
                    assert page.locator("#map").bounding_box()["height"] >= 430
                    radar = page.locator(".dashboard-radar").bounding_box()
                    cptec = page.locator("#cptecPanel").bounding_box()
                    assert abs(radar["y"] - cptec["y"]) <= 2
                page.wait_for_function("qForecast.textContent.includes('3 de 3') && qRain.textContent.includes('0,0 mm')")
                page.wait_for_function("document.getElementById('qRadar').textContent.includes('recente')")
                page.wait_for_function("document.getElementById('qCoverage').textContent.includes('fora')")
                page.wait_for_function("echoPanel.dataset.state === 'missing'")
                scenario.update(echo=True)
                page.locator("#refreshBtn").click()
                page.wait_for_function("echoPanel.dataset.state === 'approach'", timeout=10000)
                page.locator(".echo-next").wait_for(state="attached")
                assert "min" in page.locator("#echoETA").inner_text()
                assert "Para L" in page.locator("#echoDirection").inner_text()
                assert "37 dBZ" in page.locator("#echoPeak").inner_text()
                assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 2")
                page.wait_for_function("cloudRoute.textContent === 'L → O' && windRoute.textContent === 'N → S'")
                assert page.locator("#cloudNeedle").get_attribute("transform")=="rotate(270 50 50)"
                assert page.locator("#windNeedle").get_attribute("transform")=="rotate(180 50 50)"
                assert "700 hPa" in page.locator("#cloudReading").inner_text()
                assert page.locator(".echo-pointer").count()==1
                assert page.locator("#flowCompass").is_visible()
                page.locator("#cloudLayer").click()
                assert page.locator("#cloudNeedle").is_hidden()
                assert page.locator("#windNeedle").is_visible()
                page.locator("#windLayer").click()
                assert page.locator("#flowCompass").is_hidden()
                page.locator("#windLayer").click()
                page.locator("#cloudLayer").click()
                check_map(page,width)
                page.locator("#rainYes").click()
                page.locator("#rainMm").fill("8.5")
                page.locator("#saveRainNote").click()
                assert "8,5 mm" in page.locator("#rainNoteHistory").inner_text()
                if width == 390:
                    scenario.update(station_age=150, single=True, delay=3600)
                    page.locator("#refreshBtn").click()
                    page.wait_for_function("qRadar.textContent.includes('Atrasado') && qForecast.textContent.includes('1 de 3')")
                    assert page.locator("#echoStats").is_hidden()
                    assert page.locator(".echo-next").count()==0
                    page.wait_for_function("qRain.textContent.includes('Sem medição')")
                    assert "um modelo" in page.locator("#riskSummary").inner_text()
                    # Cache da versão anterior com somente cinco datas.
                    page.evaluate("""() => {
                      const key=cityCacheKey(), d=JSON.parse(localStorage.getItem(key));
                      d.rainNext5Days=d.dailyRain.slice(0,5);
                      delete d.dailyRain;
                      localStorage.setItem(key,JSON.stringify(d));
                    }""")
                    scenario.update(offline=True, radar_error=True)
                    page.locator("#refreshBtn").click()
                    page.wait_for_function("qRadar.textContent.includes('Sem imagem') && qForecast.textContent.includes('salvos')")
                    page.wait_for_function("cloudLayer.disabled && cloudRoute.textContent==='Sem direção'")
                    assert page.locator("#cloudNeedle").is_hidden()
                    assert "5 de 10" in page.locator("#rainDailyStatus").inner_text()
                    assert cards.nth(5).locator("strong").text_content()=="—"
                    page.evaluate("""() => {
                      const key=cityCacheKey(), d=JSON.parse(localStorage.getItem(key));
                      d.generatedAt=new Date(Date.now()-3600000).toISOString();
                      localStorage.setItem(key,JSON.stringify(d));
                    }""")
                    page.locator("#refreshBtn").click()
                    page.wait_for_function("qForecast.textContent.includes('Sem previsão')")
                    assert page.locator("#riskLevel").inner_text() == "—"
                    scenario.clear()
                page.locator("#aboutRisk").click()
                assert page.locator("#riskDialog").is_visible()
                page.locator('#riskDialog [data-close="riskDialog"]').click()
                page.locator("#installHelp").click()
                assert page.locator("#installDialog").is_visible()
                page.locator('#installDialog [data-close="installDialog"]').click()
                page.evaluate("window.gpsMode='late'")
                page.locator("#mapGPS").click()
                scenario.update(mask_error=True,clear_sky=True)
                page.locator("#citySelect").select_option("paracatu-mg")
                page.wait_for_function("document.getElementById('appTitle').textContent.includes('Paracatu')")
                page.locator("#rainDailyGrid .rain-day-track").first.wait_for(timeout=20000)
                page.wait_for_function("qCoverage.textContent.includes('não confirmada')")
                page.wait_for_function("echoPanel.dataset.state === 'missing'")
                assert "Paracatu" in page.locator("#echoTitle").inner_text()
                assert page.locator("#echoStats").is_hidden()
                page.wait_for_function("cloudRoute.textContent==='Pouca cobertura'")
                assert page.locator("#flowCity").inner_text()=="Paracatu"
                assert page.locator("#cloudNeedle").is_hidden()
                page.evaluate("window.delayed()")
                assert page.locator(".gps-pin").count()==0
                assert page.locator("#qStation").is_hidden()
                assert "8,5 mm" not in page.locator("#rainNoteHistory").inner_text()
                assert page.locator(".own-radar-name").inner_text() == "Paracatu"
                assert not errors, errors
                context.close()
                print(f"OK: {width}px")
            browser.close()
    finally:
        server.shutdown()
        server.server_close()

if __name__ == "__main__":
    main()
