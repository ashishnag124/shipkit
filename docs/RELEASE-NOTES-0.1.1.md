# ShipKit 0.1.1

## Download

- [Apple Silicon (M1 and newer)](https://github.com/ashishnag124/shipkit/releases/latest/download/ShipKit-Apple-Silicon.dmg)
- [Intel Macs](https://github.com/ashishnag124/shipkit/releases/latest/download/ShipKit-Intel.dmg)

Not sure which? Apple menu → About This Mac: **Chip** means Apple Silicon, **Processor** (Intel) means Intel.

If you already have ShipKit 0.1.0, it should offer this version by itself the next time you open it. That update path has not been tested yet; if nothing happens, download it again from the links above.

## What's new

- **Email sending (optional).** A new question in "What you'll build" and a new step set up [Resend](https://resend.com) so the apps Claude builds can send email, such as sign-in links and order confirmations:
  - makes a Resend account and stores its API key on your Mac, checked against Resend;
  - if your domain is on Cloudflare, adds the three records Resend needs, after showing you exactly what will be added. It never changes or deletes an existing record and stops if one with the same name is already there;
  - if your domain was left untouched, changes nothing and gives the records to whoever manages the domain;
  - can send one test email when you click the button;
  - tells Claude what works: the sending domain, a suggested from-address and where the key is kept.

## Known limits

Everything in the [0.1.0 notes](RELEASE-NOTES-0.1.0.md) still applies, with these changes:

- **The email step has only been run with simulated accounts.** No real Resend account, key, domain or email has been through it. Resend's prices, sign-up and dashboard click paths, and the exact records it asks for were taken from its docs on 2026-12-07.
- The key must be a **Full access** key; a sending-only key is rejected.
- ShipKit doesn't add a whole-domain email policy record (DMARC). Claude can help with that once sending works.
- Two items the 0.1.0 notes listed as open were already improved in 0.1.0: the test page failure is shown as numbered steps with Open Cloudflare as the main button, and the window scrolls to the test page button after the final check.

## Reporting a problem

[Open an issue](https://github.com/ashishnag124/shipkit/issues). Say what you clicked and what you saw, and paste the text from **Copy diagnostics** (it has no passwords or keys).
