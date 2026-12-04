# StudioNet verification

- [Deployed contract](https://explorer-studio.genlayer.com/address/0x8D3876D171F6A559C7516FA90FBec6aa25d790d4)
- [Deployed source](https://github.com/Starling-spell/deadline-replay/blob/c68e1d0b5d15f7dd1e069c22861fb59ad44b8060/contracts/DeadlineReplay.py)
- [Receipt data, source logs, and state snapshots](PROOFS.json)

StudioNet finalized the deployment and both replays with validator majority agreement. The deployed code and both stored logs matched the published source.

| Operation | Receipt | Agree votes |
| --- | --- | ---: |
+| deploy | [StudioNet transaction](https://explorer-studio.genlayer.com/transactions/0xff1aa11223f2f1f66cb2abe650b697a1939a3450085cb00bb788c30f1be27950) | 4 |
| log-1 | [StudioNet transaction](https://explorer-studio.genlayer.com/transactions/0x1a5b9c35f281968c85bb7540e3b04e29fcfe9fd8b9d2b2ea90b88c5c86bf0d85) | 3 |
| log-2 | [StudioNet transaction](https://explorer-studio.genlayer.com/transactions/0x79e346a1522690474e9239c0ae1f8d1cd9f3f88f474b5be45137b1f6b9640f74) | 3 |

The deployment uses a five-minute response window. Observation coverage advanced to minute 10 after the first replay and minute 15 after the second.

| Request | Deadline | Status through minute 10 | Observed completion | Status through minute 15 |
| --- | ---: | --- | ---: | --- |
| ALPHA | 8 | `MISSED` | 11 | `LATE` |
| BETA | 13 | `OPEN` | 13 | `TIMELY` |

Run `npm ci` and `node scripts/live.mjs --verify-only` to check the receipts, stored logs, and final state.
