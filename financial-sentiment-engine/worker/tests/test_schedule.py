import threading
import time

import pytest

import main

I = 300


def test_next_start_is_counted_from_cycle_start_not_end():
    # A 40s cycle starting at 1000 is followed by one at 1300, not at 1340.
    assert main.next_cycle_start(1000, 1040, I) == 1300


def test_cycle_ending_exactly_on_the_boundary_starts_next_one_now():
    assert main.next_cycle_start(1000, 1300, I) == 1300


def test_overrun_skips_missed_slots():
    assert main.next_cycle_start(1000, 1301, I) == 1600  # one slot missed
    assert main.next_cycle_start(1000, 1950, I) == 2200  # two slots missed


class FakeClock:
    def __init__(self, t=0.0):
        self.t = t
        self.sleeps = []

    def __call__(self):
        return self.t

    def sleep(self, seconds):
        self.sleeps.append(seconds)
        self.t += seconds


def test_run_forever_keeps_a_fixed_cadence():
    clock = FakeClock()
    starts = []
    durations = iter([40, 70, 10, 299])

    def job():
        starts.append(clock.t)
        clock.t += next(durations)

    main.run_forever(job, interval=I, clock=clock, sleep=clock.sleep, max_cycles=4)
    assert starts == [0, 300, 600, 900]


def test_run_forever_skips_rather_than_overlaps(caplog):
    clock = FakeClock()
    starts = []
    durations = iter([10, 700, 10])

    def job():
        starts.append(clock.t)
        clock.t += next(durations)

    main.run_forever(job, interval=I, clock=clock, sleep=clock.sleep, max_cycles=3)
    # The 700s cycle started at 300 and ended at 1000: the 600 and 900 slots are skipped, the next runs at 1200.
    assert starts == [0, 300, 1200]
    assert "skipping 2 cycle(s)" in caplog.text


def test_run_forever_survives_a_failing_cycle():
    clock = FakeClock()
    calls = []

    def job():
        calls.append(clock.t)
        if len(calls) == 1:
            raise RuntimeError("boom")

    main.run_forever(job, interval=I, clock=clock, sleep=clock.sleep, max_cycles=2)
    assert calls == [0, 300]


def test_run_with_timeout_returns_value_and_reraises():
    assert main.run_with_timeout(lambda: 42, 5) == 42
    with pytest.raises(ValueError):
        main.run_with_timeout(lambda: (_ for _ in ()).throw(ValueError("x")), 5)


def test_run_with_timeout_gives_up_on_a_hung_call():
    release = threading.Event()
    started = time.monotonic()
    with pytest.raises(TimeoutError):
        main.run_with_timeout(lambda: release.wait(30), 0.2)
    assert time.monotonic() - started < 5
    release.set()


def test_hung_news_fetch_counts_as_fetch_failure(monkeypatch):
    release = threading.Event()

    class HangingTicker:
        def __init__(self, symbol):
            pass

        @property
        def news(self):
            release.wait(30)
            return []

    monkeypatch.setattr(main.yf, "Ticker", HangingTicker)
    monkeypatch.setattr(main, "YAHOO_CALL_TIMEOUT", 0.2)
    assert main.scrape_news("AAPL") is main.FETCH_FAILED
    release.set()


def test_ollama_client_has_a_timeout():
    assert main.client._client.timeout.read == main.OLLAMA_TIMEOUT
