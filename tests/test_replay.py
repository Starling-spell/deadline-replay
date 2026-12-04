import hashlib
import json
import re
from pathlib import Path

import pytest


ROOT = Path(__file__).resolve().parents[1]
PATH = "Starling-spell/deadline-replay/" + "a" * 40 + "/fixtures"
FILES = [(ROOT / "fixtures" / f"log-{slot}.txt").read_bytes() for slot in (1, 2)]
DIGESTS = [hashlib.sha256(payload).hexdigest() for payload in FILES]


def event(minute, name, kind):
    return {"minute": minute, "id": name, "kind": kind}


FIRST = [event(3, "ALPHA", "REQUEST"), event(8, "BETA", "REQUEST")]
SECOND = [event(11, "ALPHA", "COMPLETE"), event(13, "BETA", "COMPLETE")]


@pytest.fixture
def replay(direct_deploy):
    return direct_deploy(str(ROOT / "contracts/DeadlineReplay.py"), PATH, json.dumps(DIGESTS), 5)


def mock(vm, slot, through, events, *, tamper=False):
    vm.clear_mocks()
    url = f"https://raw.githubusercontent.com/{PATH}/log-{slot}.txt"
    vm.mock_web(re.escape(url) + "$", {"method": "GET", "response": {
        "status": 200, "headers": {}, "body": FILES[slot - 1] + (b" " if tamper else b""),
    }})
    vm.mock_llm(".*DEADLINE REPLAY OBSERVER LOG.*", json.dumps({"through": through, "events": events}))


def test_deadlines_use_observed_time_and_exact_arrival(replay, direct_vm):
    mock(direct_vm, 1, 10, FIRST)
    assert replay.replay(1) == 10
    assert direct_vm.run_validator()
    assert replay.get_request("ALPHA")["status"] == "MISSED"
    assert replay.get_request("BETA")["status"] == "OPEN"
    mock(direct_vm, 2, 15, SECOND)
    assert replay.replay(2) == 15
    assert direct_vm.run_validator()
    assert replay.get_request("ALPHA") == {"status": "LATE", "requested_at": 3, "deadline": 8,
                                          "completed_at": 11, "request_slot": 1, "completion_slot": 2}
    assert replay.get_request("BETA") == {"status": "TIMELY", "requested_at": 8, "deadline": 13,
                                         "completed_at": 13, "request_slot": 1, "completion_slot": 2}
    assert replay.get_log(2)["source"].encode() == FILES[1]
    direct_vm.clear_mocks()
    assert replay.replay(1) == 10
    assert replay.progress() == {"replayed": 2, "remaining": 0, "observed_through": 15}


def test_validator_compares_exact_events_cutoff_and_bytes(replay, direct_vm):
    mock(direct_vm, 1, 10, FIRST)
    replay.replay(1)
    mock(direct_vm, 1, 10, FIRST[::-1])
    assert direct_vm.run_validator()
    mock(direct_vm, 1, 9, FIRST)
    assert not direct_vm.run_validator()
    mock(direct_vm, 1, 10, [FIRST[0], event(7, "BETA", "REQUEST")])
    assert not direct_vm.run_validator()
    mock(direct_vm, 1, 10, FIRST, tamper=True)
    assert not direct_vm.run_validator()


def test_skipped_segment_rejected(replay, direct_vm):
    with direct_vm.expect_revert("Replay the previous log slot first"):
        replay.replay(2)


def test_unmatched_completion_rejects_entire_segment(replay, direct_vm):
    mock(direct_vm, 1, 10, [FIRST[0], event(8, "BETA", "COMPLETE")])
    with direct_vm.expect_revert("Completion has no open request"):
        replay.replay(1)
    assert replay.get_request("ALPHA") == {"status": "NOT_OBSERVED"}
    assert replay.progress() == {"replayed": 0, "remaining": 2, "observed_through": 0}


def test_cross_segment_retroactive_event_rejected(replay, direct_vm):
    mock(direct_vm, 1, 10, FIRST)
    replay.replay(1)
    mock(direct_vm, 2, 15, [event(10, "ALPHA", "COMPLETE")])
    with direct_vm.expect_revert("Observer log acquisition or interpretation failed"):
        replay.replay(2)
    assert replay.get_request("ALPHA")["status"] == "MISSED"
    assert replay.progress() == {"replayed": 1, "remaining": 1, "observed_through": 10}
