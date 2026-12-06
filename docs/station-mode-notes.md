# Station mode (the stand): what is built, what is held back

Status: built locally on branch `diagnosis-extended`, switched on only by the address (`?station=1`). All wording is a DRAFT for the owner; the printed wording is also for the lawyer. Nothing here is published.

## What the stand does today

- The same checks (quick, and the extended one when it is switched on), on a screen other people can see.
- Start page `/kaspchem/station`: opening it clears whatever an earlier person left in the tab. Two plain choices (extended check, quick check). No QR code, no "continue on your phone" step.
- "End and delete" on every screen (asks once, then clears the tab and returns to the start page). The same wipe runs after a stretch without activity, with a warning first.
- "Hide screen": a neutral cover for the moment someone walks up.
- Personal findings (health, bereavement, family events, a person other than the respondent) are not shown on the shared screen until the participant chooses to show them. They print as a neutral line unless shown.
- Print: one A4 sheet, no name, phone, ID number or raw answers; official addresses shown as text; a tick box per item.
- Nothing is sent anywhere and nothing is stored beyond the tab.

## Owner decision, 2026-12-06: the stand does not rely on a QR code

Most visitors are expected to use a basic phone (no QR scan, no browsing). So the stand shows no QR code and offers no "continue on my phone" step. The finishing actions are:

1. Print the summary. **Built.**
2. Receive the summary by e-mail, only after consent and only after the privacy and security approval. **Not built, not switched on.**
3. Continue with a representative or an organised request, when such a route is active and approved. **Not built, not switched on.**
4. End and securely delete the family's data from the stand before the next visitor. **Built.**

The QR support stays in the code, dormant: `FEATURES.qr = false` in `kaspchem/assets/station.js`, the MIT-licensed vendored library `kaspchem/assets/vendor/qrcode-generator.js` (loaded only when the switch is on), and its tests. Nothing in the stand shows or loads it.

## Held back for later (each needs its own decision before any work)

- **E-mail of the summary.** Needs: consent wording (what is sent, to whom, how long it is kept), who holds the mail provider, what is stored (preferably nothing), a way to refuse, privacy and security approval, and a decision that a real e-mail may be sent at all. The earlier rule stands: no real e-mail without approval.
- **Hand-over to a representative / organised request.** Needs: an active, approved route (provider or in-house), consent for the details passed on, and the same request gate that the public site already uses. It must not appear while no route is active.
- **QR as an optional extra.** Only if the owner later asks for it; switching `FEATURES.qr` on is a one-line change, but the wording and the QR test cases would be reviewed first.
