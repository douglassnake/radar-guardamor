"""Testes determinísticos da telemetria V23."""
from datetime import datetime, timedelta
import unittest
from unittest.mock import Mock
from urllib.error import HTTPError

import observations as obs
from collect_v5 import CITY, verify, adaptive_weights, MODELS

NOW = datetime(2026, 12, 29, 21, 17)
HOUR = NOW.replace(minute=0)
ROW = dict(CD_ESTACAO="TESTE", DC_NOME="Estação de ensaio", VL_LATITUDE=-17.77,
           VL_LONGITUDE=-47.1, DT_MEDICAO="2026-12-30", HR_MEDICAO="0000", CHUVA="0,0", VEN_RAJ="10")
GAUGE = dict(codestacao="TESTE", codibge=123, latitude=-17.77, longitude=-47.1)
RAIN = dict(codestacao="TESTE", datahora="2026-12-30T00:08:00", acc1hr=4.5)


class Measurements(unittest.TestCase):
    def test_inmet_midnight_zero_and_gust(self):
        items, status = obs.collect(CITY, NOW, Mock(return_value=[ROW]), {})
        self.assertEqual(len(items), 1)
        self.assertEqual(items[0]["time"], "2026-12-29T21:00:00-03:00")
        self.assertEqual((items[0]["rain"], items[0]["gust"]), (0, 36))
        self.assertEqual(status["CEMADEN"], "sem credencial")

    def test_secondary_failure_keeps_valid_data(self):
        fetch = Mock(side_effect=[[ROW], TimeoutError()])
        items = obs.inmet(CITY, NOW, fetch, "")
        self.assertEqual(items[0]["rain"], 0)

    def test_bad_readings(self):
        rows = [dict(ROW, **patch) for patch in [
            dict(VEN_RAJ="NaN", CHUVA=-9999), dict(HR_MEDICAO=""),
            dict(VL_LATITUDE=None), dict(VL_LONGITUDE=0), dict(HR_MEDICAO=100),
            dict(HR_MEDICAO=2200, DT_MEDICAO="2026-12-29")]]
        self.assertEqual(obs.inmet(CITY, NOW, Mock(return_value=rows), ""), [])

    def test_cemaden_utc_and_time_window(self):
        records = [RAIN, dict(RAIN, codestacao="OUTRO"), dict(RAIN, acc1hr=None),
                   dict(RAIN, datahora="2026-12-30T00:18:00"),
                   dict(RAIN, datahora="2026-12-29T20:12:00")]
        items = obs.cemaden(CITY, NOW, Mock(side_effect=[[GAUGE], records]), "fixture")
        self.assertEqual(len(items), 1)
        self.assertEqual(obs.match(items, HOUR, "rain")["rain"], 4.5)
        self.assertIsNone(obs.match(items, HOUR-timedelta(hours=1), "rain"))
        self.assertIsNone(obs.match(items, HOUR, "gust"))

    def test_regional_not_local(self):
        items = obs.inmet(CITY, NOW, Mock(return_value=[dict(ROW, VL_LATITUDE=-17.22)]), "")
        self.assertTrue(items)
        self.assertIsNone(obs.match(items, HOUR, "rain"))
        self.assertIsNone(obs.match(items, HOUR, "gust"))

    def test_failure_isolation(self):
        deny = HTTPError("https://example.org", 403, "Forbidden", {}, None)
        fetch = Mock(side_effect=[deny, [GAUGE], [RAIN]])
        items, status = obs.collect(CITY, NOW, fetch, {"CEMADEN_TOKEN": "fixture"})
        self.assertEqual(status["INMET"], "acesso restrito")
        self.assertEqual(items[0]["station"]["network"], "CEMADEN")

    def test_late_data_and_no_double_count(self):
        state = {"queue":[dict(target=HOUR.isoformat(), rain=1, gust=40)], "verifications":[]}
        verify(state, NOW, [], {HOUR.isoformat()[:13]:dict(rain=2, gust=45)})
        record = state["verifications"][0]
        self.assertFalse(record["rain_official"])
        items = obs.inmet(CITY, NOW, Mock(return_value=[ROW]), "")
        for _ in range(2):
            verify(state, NOW, items, {})
        self.assertEqual(len(state["verifications"]), 1)
        self.assertTrue(record["rain_official"] and record["gust_official"])
        self.assertEqual((record["rain_error"], record["gust_error"]), (1, 4))
        self.assertFalse(record["event_obs"])

    def test_without_forecast_reference_or_future(self):
        items = obs.inmet(CITY, NOW, Mock(return_value=[ROW]), "")
        state = {"queue":[dict(target=(HOUR+timedelta(hours=i)).isoformat(), rain=1)
                          for i in (0, 1)], "verifications":[]}
        verify(state, NOW, items, {})
        self.assertEqual(len(state["queue"]), 1)
        self.assertTrue(state["verifications"][0]["rain_official"])

    def test_threshold(self):
        metrics = {m: {"official":dict(rain_n=20, rmse_rain=1, gust_n=0)} for m in MODELS}
        metrics["ICON"]["official"]["rain_n"] = 19
        self.assertFalse(adaptive_weights(metrics, "rain")["active"])
        metrics["ICON"]["official"]["rain_n"] = 20
        self.assertTrue(adaptive_weights(metrics, "rain")["active"])
        self.assertFalse(adaptive_weights(metrics, "gust")["active"])


if __name__ == "__main__":
    unittest.main()
