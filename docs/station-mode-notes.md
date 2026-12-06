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

## Wiping on a shared computer: what the page does, what it cannot do (review of 2026-12-06)

The owner asked whether "end and delete" is really enough for a public stand: clearing the tab's memory is not the same as deleting everything from the computer. This is what was checked, from the code and from tests (no real stand computer, printer or other browser has been tried yet).

**What the page does.** "End and delete" (and the start screen, the idle timeout, and a page restored from the back-forward cache) clears the tab's session storage and every site key in local storage (`kasp...`, so also the accessibility choices of the earlier person, which a first version left behind; fixed in this branch), empties the screen, removes the print sheet, and replaces the page with the start screen. Answers are never put in an address, a page title or the history entries (the entries hold only a question count). Nothing is sent: no answer leaves the page, and the requests are for public content files. The start screen has no input fields, so there is nothing for autofill or a password manager to keep.

**What the page cannot do, and what must be set on the stand computer.**
1. **Session restore.** If a visitor closes the tab or window without pressing "end and delete", the browser's own session store may bring the tab back with its session data ("reopen closed tab", or restore after a crash). Whether a given browser does this must be tried on the real browser. Fix on the computer: a dedicated browser profile in kiosk mode (no tab strip, no "reopen"), or a private window that is closed after every visitor, and "clear on exit" for the profile. A page-level option exists (wipe when the page is left or closed) but its cost is that a refresh, including pull-to-refresh on a tablet, would also lose the answers; it is not built, it needs a decision.
2. **Browser sync and extensions.** A signed-in profile can copy history and open tabs to an account on another device. Use a profile that is not signed in, with sync off and no extensions.
3. **Printing.** The sheet has no identifiers and no raw answers, and personal findings print only if the participant showed and ticked them. But paper stays at the printer, and "Save as PDF" or "Microsoft Print to PDF" would leave a file on the computer. On the stand: a physical printer only, PDF printers removed or disabled, the print queue and spool folder cleared, printers that keep job history set not to, and a person who takes the paper from the tray.
4. **The operating system.** Features that capture the screen or clipboard (screenshot tools, screen-recall features, clipboard history, remote support tools) are outside the page. Use a dedicated locked-down user account, automatic sign-out, those features off, and no remote access during a stand.
5. **Shoulder surfing** is handled on the page (personal findings masked until shown, "hide screen", idle wipe), but not by the page alone: screen angle and a privacy filter matter.

**Held for the owner's decision:** the wipe-on-leave option in point 1 (risk: lost progress on refresh), and whether the stand computer setup above becomes a written checklist handed to whoever runs the stand (recommended).
