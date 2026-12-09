# Integration issue register

Carry forward [the P16.08 integration register](../p16-08/INTEGRATION_ISSUE_REGISTER.md), including INT-22, INT-49, INT-59, INT-70 and INT-81 with their published dispositions. Preserve MOB-LAB-23 and MOB-RAD-27 as PASS and MOB-PH-12 and MOB-EM-12 as PARTIAL at their original scope. The synthetic Communication fixtures do not resolve any open backend issue.

| Item | Status | Evidence or dependency |
| --- | --- | --- |
| D-9 | Regression gate | Requires Chrome on the release-style export and prior W61 page-error assertion. |
| D-10 | Covered locally | Render and client scenarios verify replay of original body and key after an unknown outcome. |
| Physical delivery and endpoint verification | NOT TESTED | Requires an authorized provider and device. |
| Runtime isolation in a real environment | NOT TESTED | Requires approved backend, CORS/proxy and real auth lifecycle validation in P17. |
| Native/Hermes distribution | NOT TESTED | Retain the P16.08 local-path limitation for release preparation. |
| VoiceOver and TalkBack | NOT TESTED | Physical assistive-technology testing belongs to P16.09-B. |
