"""Leituras horárias da V23. Datas externas em UTC, alvos internos em Brasília."""
from datetime import datetime, timedelta, timezone
from math import asin, cos, isfinite, radians, sin, sqrt
from urllib.parse import quote, urlencode
from urllib.error import HTTPError
import re

LOCAL = timezone(timedelta(hours=-3))
LOCAL_KM = 15
REGION_KM = 100
FRESH_MIN = 120
MATCH_MIN = 10
INMET = "https://apitempo.inmet.gov.br/"
PED = "https://sws.cemaden.gov.br/PED/rest/"


def number(value, lo, hi):
    if isinstance(value, bool):
        return None
    try:
        v = float(str(value).replace(",", "."))
    except (ValueError, TypeError):
        return None
    return v if isfinite(v) and lo <= v <= hi else None


def rows(data):
    if isinstance(data, dict):
        data = data.get("dados", data.get("data", [data]))
    return [r for r in data if isinstance(r, dict)] if isinstance(data, list) else []


def station(city, network, code, name, latitude, longitude):
    lat, lon = number(latitude, -90, 90), number(longitude, -180, 180)
    if lat is None or lon is None or not re.fullmatch(r"[A-Za-z0-9_-]{2,24}", str(code or "")):
        return None
    a, b = radians(city["lat"]), radians(lat)
    d = sin((a-b)/2)**2 + cos(a)*cos(b)*sin(radians(city["lon"]-lon)/2)**2
    km = 12742 * asin(sqrt(min(1, d)))
    if km > REGION_KM:
        return None
    return dict(network=network, code=str(code), name=str(name or code).strip()[:72],
                lat=lat, lon=lon, distance_km=round(km, 2), local=km <= LOCAL_KM)


def measurement(info, stamp, now, rain, gust=None):
    if not info or not stamp or (rain is None and gust is None):
        return None
    try:
        dt = datetime.fromisoformat(str(stamp).replace("Z", "+00:00"))
    except ValueError:
        return None
    if not dt.tzinfo:
        dt = dt.replace(tzinfo=timezone.utc)
    dt = dt.astimezone(LOCAL)
    age = (now - dt.replace(tzinfo=None)).total_seconds() / 60
    if not 0 <= age <= FRESH_MIN:
        return None
    return dict(station=info, time=dt.isoformat(timespec="seconds"), rain=rain, gust=gust,
                official=True, local=info["local"])


def inmet(city, now, fetch, token):
    # Um boletim nacional por hora. A segunda consulta recupera leituras atrasadas.
    utc = now.replace(tzinfo=LOCAL).astimezone(timezone.utc)
    result = []
    for offset in (0, 1):
        hour = utc - timedelta(hours=offset)
        path = f"estacao/dados/{hour:%Y-%m-%d}/{hour:%H}00"
        if token:
            path = "token/" + path + "/" + quote(token, safe="")
        try:
            payload = fetch(INMET + path, timeout=12)
        except (OSError, ValueError) as exc:
            if isinstance(exc, HTTPError) and exc.code == 404:
                continue
            if result:
                break
            raise
        for row in rows(payload):
            info = station(city, "INMET", row.get("CD_ESTACAO"), row.get("DC_NOME"),
                           row.get("VL_LATITUDE"), row.get("VL_LONGITUDE"))
            if not info:
                continue
            clock = str(row.get("HR_MEDICAO", "")).strip().zfill(4)
            if not re.fullmatch(r"\d{2}00", clock) or row.get("HR_MEDICAO") in (None, ""):
                continue
            date = str(row.get("DT_MEDICAO", ""))[:10]
            if date != hour.strftime("%Y-%m-%d") or clock != hour.strftime("%H00"):
                continue
            speed = number(row.get("VEN_RAJ"), 0, 120)
            item = measurement(info, f"{date}T{clock[:2]}:00Z", now, number(row.get("CHUVA"), 0, 400),
                               round(speed*3.6, 2) if speed is not None else None)
            if item:
                result.append(item)
    return result


def cemaden(city, now, fetch, token):
    def query(path, **params):
        url = PED + path + "?" + urlencode(dict(formato="JSON", **params))
        return rows(fetch(url, headers={"token": token}, timeout=10))

    candidates = []
    for row in query("pcds-cadastro/dados-cadastrais", uf="MG", tipoestacao=1):
        info = station(city, "CEMADEN", row.get("codestacao"), row.get("nome"),
                       row.get("latitude"), row.get("longitude"))
        if info and row.get("codibge") and not row.get("dh_inicio_inativo"):
            candidates.append((info, row["codibge"]))
    result = []
    for info, ibge in sorted(candidates, key=lambda x: x[0]["distance_km"])[:5]:
        try:
            data = query("pcds-acum/acumulados-recentes", codestacao=info["code"], codibge=ibge)
        except (OSError, ValueError):
            continue
        for row in data:
            if str(row.get("codestacao")) != info["code"]:
                continue
            item = measurement(info, row.get("datahora"), now, number(row.get("acc1hr"), 0, 400))
            if item:
                result.append(item)
    return result


def collect(city, now, fetch, environ):
    result, status = [], {}
    for name, reader, key in (("INMET", inmet, "INMET_TOKEN"), ("CEMADEN", cemaden, "CEMADEN_TOKEN")):
        token = environ.get(key, "").strip()
        if name == "CEMADEN" and not token:
            status[name] = "sem credencial"
            continue
        try:
            items = reader(city, now, fetch, token)
            result.extend(items)
            status[name] = "disponível" if items else "sem leitura recente"
        except HTTPError as exc:
            status[name] = "acesso restrito" if exc.code in (401, 403) else f"HTTP {exc.code}"
        except (OSError, ValueError, TypeError, OverflowError):
            status[name] = "indisponível"
    result.sort(key=lambda x: (not x["local"], -datetime.fromisoformat(x["time"]).timestamp(),
                               x["station"]["distance_km"]))
    return result, status


def match(items, target, metric):
    valid = []
    for obs in items:
        if not obs["local"] or obs.get(metric) is None:
            continue
        stamp = datetime.fromisoformat(obs["time"]).astimezone(LOCAL).replace(tzinfo=None)
        delta = abs((stamp-target).total_seconds())
        if delta <= MATCH_MIN * 60:
            valid.append((delta, obs["station"]["distance_km"], obs))
    return min(valid, key=lambda x: x[:2])[2] if valid else None
