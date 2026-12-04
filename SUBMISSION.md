# DeadlineReplay — Deadline Monitoring from Pinned Observer Logs

**Contribution type**

Builder → Intelligent Contracts

## Description

DeadlineReplay reconstructs a timeline from published observer logs and evaluates request deadlines. Each replay retrieves the pinned source inside a GenLayer nondeterministic block. The leader and validators independently verify its SHA-256 and read the complete text. Each extracts the observation cutoff, request IDs, event kinds, and exact minute values. The validator compares the full source record and normalized event sequence without a tolerance.

The contract advances its observation cutoff only after a log passes consensus and agrees with the timeline. Request records are updated by observed intake and completion events. Deadlines can become missed as coverage advances, and a later completion can establish late delivery. A completion at the exact deadline is timely. Callers supply only the next log slot. Every request links back to the replayed sources.

The demo uses fictional observer logs. Its conclusions are scoped to the catalog's reports and coverage.

## Live verification

The deployment and both log replays finalized on StudioNet with validator majority agreement. With a five-minute window, ALPHA was missed as of the first observation cutoff and later recorded as late. BETA stayed open after the first replay and completed at its exact deadline. Five direct tests passed.

- [Repository](https://github.com/Starling-spell/deadline-replay)
- [StudioNet contract](https://explorer-studio.genlayer.com/address/0x8D3876D171F6A559C7516FA90FBec6aa25d790d4)
- [Live proof and receipts](LIVE_PROOFS.md)
