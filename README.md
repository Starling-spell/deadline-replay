# DeadlineReplay

DeadlineReplay monitors response deadlines by replaying a fixed sequence of published observer logs. Deploy with a commit-pinned GitHub directory, the ordered SHA-256 digests of `log-1.txt` through `log-N.txt`, and a response window from 1 through 1,440 minutes. Logs use a shared positive minute clock. Any caller can replay the next slot.

The leader and validators independently fetch and read the full log. They verify the pinned bytes and extract the inclusive observation cutoff plus each observed intake or delivery. The contract compares the entire source and exact normalized event list. It rejects ambiguous extractions, retroactive events, repeated request IDs, and completions without open requests.

`get_request(id)` reports the request slot, completion slot, and timestamps. `OPEN` means the observer has not reached the deadline. `MISSED` means the observed time has reached the deadline without a recorded completion. Deliveries at or before the deadline are `TIMELY`. Deliveries after it are `LATE`. The observation cutoff advances only with an accepted log, and replays do not double-count events.

`get_log(slot)` returns the exact source and normalized events. `progress()` exposes the observation cutoff and remaining slots. The fixtures are fictional observer logs. Each result is relative to the pinned observer's reported coverage and facts.

```sh
pip install -r requirements-dev.txt
genvm-lint check contracts/DeadlineReplay.py
python -m pytest tests -q
```

[StudioNet verification](LIVE_PROOFS.md) · [Submission text](SUBMISSION.md)
