#!/usr/bin/env python3
import json
import observations
import math
import os
import urllib.parse
import urllib.request
from datetime import datetime, timezone, timedelta
from pathlib import Path

CITY = {"id":"guarda-mor-mg","name":"Guarda-Mor","state":"MG","lat":-17.770833,"lon":-47.097778}
TZ_OFFSET = timedelta(hours=-3)
STATE_PATH = Path("data/v5_state.json")
SUMMARY_PATH = Path("site/data/guardamor/v5.json")
MAX_QUEUE = 2500
MAX_VERIFICATIONS = 5000
MIN_OFFICIAL_SAMPLES = 20
RAIN_EVENT_MM_H = 1.0

MODELS = {
    "ECMWF": ("https://api.open-meteo.com/v1/ecmwf", 0.40, 0.35),
    "GFS": ("https://api.open-meteo.com/v1/gfs", 0.30, 0.30),
    "ICON": ("https://api.open-meteo.com/v1/dwd-icon", 0.30, 0.35),
}

IDF = {
    "station_code":"01747005",
    "station_name":"Guarda-Mor",
    "operator":"CPRM / Serviço Geológico do Brasil",
    "lat":-17.7725,
    "lon":-47.098611,
    "operation_since":1973,
    "series":"1974–2018",
    "a":778.7,
    "b":0.1834,
    "c":10.0,
    "d":0.7399,
    "valid_minutes":[5,1440],
    "valid_return_years":[2,100],
}


def now_local():
    return datetime.now(timezone(TZ_OFFSET)).replace(tzinfo=None)


def iso_hour(dt):
    return dt.replace(minute=0, second=0, microsecond=0).isoformat(timespec="minutes")


def load_json(path, default):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError:
        return default


def save_json(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def http_json(url, headers=None, timeout=25):
    req = urllib.request.Request(url, headers={"User-Agent":"RadarGuardaMor/23.0"})
    for name, value in (headers or {}).items():
        req.add_unredirected_header(name, value)
    with urllib.request.urlopen(req, timeout=timeout) as response:
        return json.loads(response.read().decode("utf-8-sig"))


def qs_url(base, params):
    return base + "?" + urllib.parse.urlencode(params)


def finite(v):
    try:
        x = float(v)
        return x if math.isfinite(x) else None
    except Exception:
        return None


def parse_dt(value):
    if not value:
        return None
    s = str(value).replace("Z", "+00:00")
    try:
        dt = datetime.fromisoformat(s)
        if dt.tzinfo:
            dt = dt.astimezone(timezone(TZ_OFFSET)).replace(tzinfo=None)
        return dt
    except Exception:
        return None


def model_fetch(name, endpoint):
    params = {
        "latitude": CITY["lat"], "longitude": CITY["lon"],
        "timezone":"America/Sao_Paulo", "forecast_hours":18,
        "wind_speed_unit":"kmh",
        "hourly":"precipitation,wind_gusts_10m,cape,dew_point_2m",
    }
    raw = http_json(qs_url(endpoint, params))
    h = raw.get("hourly", {})
    return {"name":name, "time":h.get("time",[]), "rain":h.get("precipitation",[]), "gust":h.get("wind_gusts_10m",[]), "cape":h.get("cape",[]), "dew":h.get("dew_point_2m",[])}


def future_targets(model, issued):
    times = model["time"]
    parsed = []
    for i, t in enumerate(times):
        dt = parse_dt(t)
        if dt:
            parsed.append((i, dt))
    out=[]
    for lead in (3,6):
        desired = issued + timedelta(hours=lead)
        match = next(((i, dt) for i, dt in parsed if dt == desired), None)
        if not match:
            continue
        i, target = match
        out.append({
            "lead":lead, "target":target.isoformat(timespec="minutes"),
            "rain":finite(model["rain"][i] if i < len(model["rain"]) else None),
            "gust":finite(model["gust"][i] if i < len(model["gust"]) else None),
            "cape":finite(model["cape"][i] if i < len(model["cape"]) else None),
            "dew":finite(model["dew"][i] if i < len(model["dew"]) else None),
        })
    return out


def reference_fetch():
    params = {
        "latitude":CITY["lat"], "longitude":CITY["lon"], "timezone":"America/Sao_Paulo",
        "past_hours":30, "forecast_hours":1, "wind_speed_unit":"kmh",
        "hourly":"precipitation,wind_gusts_10m",
    }
    raw = http_json(qs_url("https://api.open-meteo.com/v1/forecast", params))
    h=raw.get("hourly",{})
    return {str(t)[:13]: {"rain":finite(h.get("precipitation",[])[i] if i < len(h.get("precipitation",[])) else None),
                          "gust":finite(h.get("wind_gusts_10m",[])[i] if i < len(h.get("wind_gusts_10m",[])) else None),
                          "time":t}
            for i,t in enumerate(h.get("time",[]))}


def idf_intensity(return_years, minutes):
    a,b,c,d=IDF["a"],IDF["b"],IDF["c"],IDF["d"]
    return a*(return_years**b)/((minutes+c)**d)


def metric_summary(records, model, official_only=False):
    rr=[r for r in records if r.get("model")==model]
    rain_rr=[r for r in rr if not official_only or r.get("rain_official")]
    gust_rr=[r for r in rr if not official_only or r.get("gust_official")]
    rain_err=[r["rain_error"] for r in rain_rr if finite(r.get("rain_error")) is not None]
    gust_err=[r["gust_error"] for r in gust_rr if finite(r.get("gust_error")) is not None]
    def mae(vals): return sum(abs(x) for x in vals)/len(vals) if vals else None
    def rmse(vals): return math.sqrt(sum(x*x for x in vals)/len(vals)) if vals else None
    events=[r for r in rain_rr if r.get("event_obs") is not None and r.get("event_pred") is not None]
    hits=sum(1 for r in events if r["event_obs"] and r["event_pred"])
    miss=sum(1 for r in events if r["event_obs"] and not r["event_pred"])
    fa=sum(1 for r in events if not r["event_obs"] and r["event_pred"])
    pod=hits/(hits+miss) if hits+miss else None
    far=fa/(hits+fa) if hits+fa else None
    csi=hits/(hits+miss+fa) if hits+miss+fa else None
    brier=sum((float(r["event_pred"])-float(r["event_obs"]))**2 for r in events)/len(events) if events else None
    n = len(rr) if not official_only else max(len(rain_rr), len(gust_rr))
    return {"n":n,"rain_n":len(rain_err),"gust_n":len(gust_err),"mae_rain":mae(rain_err),"rmse_rain":rmse(rain_err),"mae_gust":mae(gust_err),"rmse_gust":rmse(gust_err),"events_n":len(events),"pod":pod,"far":far,"csi":csi,"brier":brier}


def adaptive_weights(metrics, metric):
    base={name:(MODELS[name][1] if metric=="rain" else MODELS[name][2]) for name in MODELS}
    key="rmse_rain" if metric=="rain" else "rmse_gust"
    nkey="rain_n" if metric=="rain" else "gust_n"
    ready=all((metrics[name]["official"].get(nkey) or 0)>=MIN_OFFICIAL_SAMPLES for name in MODELS)
    if not ready:
        return {"active":False,"values":base,"reason":f"mínimo {MIN_OFFICIAL_SAMPLES} observações oficiais por modelo"}
    scale=3.0 if metric=="rain" else 15.0
    raw={}
    for name in MODELS:
        rmse=metrics[name]["official"].get(key)
        effective_rmse = rmse if rmse is not None else scale
        raw[name]=base[name]*(1/(1+effective_rmse/scale))
    total=sum(raw.values()) or 1
    return {"active":True,"values":{k:v/total for k,v in raw.items()},"reason":"ponderação por RMSE oficial"}


def verify(state, now, items, ref):
    # A telemetria pode chegar após a referência provisória. Atualizar o mesmo
    # registro evita duplicar os alvos de +3h e +6h ao repetir a coleta.
    keep = []
    for q in state["queue"]:
        target = parse_dt(q.get("target"))
        if not target or target < now - timedelta(hours=36):
            continue
        if target > now or not (ref.get(iso_hour(target)[:13]) or
                                any(observations.match(items, target, k) for k in ("rain", "gust"))):
            keep.append(q)
            continue
        state["verifications"].append({**q, "verified": now.isoformat(timespec="minutes")})
    state["queue"] = keep[-MAX_QUEUE:]
    state["verifications"] = state["verifications"][-MAX_VERIFICATIONS:]
    for rec in state["verifications"]:
        target = parse_dt(rec.get("target"))
        if not target or not now - timedelta(hours=36) <= target <= now:
            continue
        fallback = ref.get(iso_hour(target)[:13], {})
        for metric in ("rain", "gust"):
            if rec.get(metric + "_official"):
                continue
            obs = observations.match(items, target, metric)
            if obs:
                value = obs[metric]
                station = obs["station"]
                rec[metric + "_source"] = station["network"] + " " + station["code"]
                rec[metric + "_time"] = obs["time"]
                rec[metric + "_distance_km"] = station["distance_km"]
            elif rec.get("obs_" + metric) is None:
                value = finite(fallback.get(metric))
                rec[metric + "_source"] = "Open-Meteo referência assimilada/modelada"
            else:
                continue
            prediction = finite(rec.get(metric))
            rec["obs_" + metric] = value
            rec[metric + "_official"] = bool(obs)
            rec[metric + "_error"] = prediction-value if None not in (prediction, value) else None
            if metric == "rain":
                rec["event_obs"] = value >= RAIN_EVENT_MM_H if value is not None else None
                rec["event_pred"] = prediction >= RAIN_EVENT_MM_H if prediction is not None else None


def main():
    issued=now_local().replace(minute=0,second=0,microsecond=0)
    state=load_json(STATE_PATH,{"queue":[],"verifications":[]})
    state.setdefault("queue",[]); state.setdefault("verifications",[])

    models={}
    for name,(endpoint,_,_) in MODELS.items():
        try:
            models[name]=model_fetch(name,endpoint)
        except Exception as exc:
            print(name,"indisponível:",exc)

    seen={q.get("key") for q in state["queue"] + state["verifications"]}
    for name,m in models.items():
        for target in future_targets(m,issued):
            key=f"{name}|{iso_hour(issued)}|{target['lead']}"
            if key in seen: continue
            state["queue"].append({"key":key,"model":name,"issued":iso_hour(issued),**target})
            seen.add(key)
    state["queue"]=state["queue"][-MAX_QUEUE:]

    try: ref=reference_fetch()
    except Exception as exc:
        print("Referência indisponível:",exc); ref={}
    now = now_local()
    items, status = observations.collect(CITY, now, http_json, os.environ)
    print("Fontes V23:", status)
    verify(state, now, items, ref)
    primary = next((o for o in items if o["rain"] is not None), None)
    if primary is None:
        primary = {"official":False, "local":False, "rain":None, "time":None, "station":None}

    metrics={}
    for name in MODELS:
        metrics[name]={"all":metric_summary(state["verifications"],name,False),"official":metric_summary(state["verifications"],name,True)}

    latest_models={}
    for name,m in models.items():
        targets=future_targets(m,issued)
        latest_models[name]={"targets":targets}

    summary={
        "version":"5.2", "release":23,
        "generated_at":datetime.now(timezone.utc).isoformat(),
        "city":CITY,
        "observation":primary,
        "observations":items,
        "quality":{"networks":status, "local_km":observations.LOCAL_KM,
                   "region_km":observations.REGION_KM, "fresh_minutes":observations.FRESH_MIN,
                   "match_minutes":observations.MATCH_MIN, "minimum_samples":MIN_OFFICIAL_SAMPLES},
        "idf":{**IDF,"equation":"i = 778.7 * T^0.1834 / (t + 10)^0.7399","thresholds_1h_mm_h":{str(T):round(idf_intensity(T,60),1) for T in (2,5,10,25,50,100)}},
        "event_definition":{"rain_event_mm_h":RAIN_EVENT_MM_H,"brier":"binário/determinístico para o mesmo limiar","lead_definition":"alvo nominal em issued + 3 h e issued + 6 h"},
        "metrics":metrics,
        "weights":{"rain":adaptive_weights(metrics,"rain"),"gust":adaptive_weights(metrics,"gust")},
        "counts":{"queue":len(state["queue"]),"verifications":len(state["verifications"]),"official_rain":sum(m["official"]["rain_n"] for m in metrics.values()),
                  "official_gust":sum(m["official"]["gust_n"] for m in metrics.values())},
        "latest_forecasts":latest_models,
        "sources":{"idf":"SGB/CPRM Atlas Pluviométrico – estação Guarda-Mor 01747005","official_rain_candidate":"INMET / CEMADEN PED","provisional_reference":"Open-Meteo"}
    }
    save_json(STATE_PATH,state)
    save_json(SUMMARY_PATH,summary)
    print(json.dumps({"models":list(models),"queue":len(state['queue']),"verified":len(state['verifications']),"leituras":len(items)},ensure_ascii=False))

if __name__=="__main__":
    main()
