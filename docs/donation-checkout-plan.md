# Donation checkout preview and future connection

The reviewable prototype is at `/admin/#donations`, opened from **Donation checkout
preview** on Admin home and the navigation menu. The congregation's `/donate/` page
continues to use its existing payment forms. Publishing the admin design does not
activate a new checkout.
DAF and Zelle are outside this card/ACH prototype. Retain their existing public
choices and the temporary Ravs Fund Zelle pause in any future replacement.

## What works now

One form collects fund/purpose, amount, one-time or monthly frequency, donor name,
email, optional phone, billing address and an optional dedication. Card/debit and
ACH choices share the donor details. Review displays the chosen destination,
amount, frequency, billing details and payment method before a sample confirmation.
ACH and monthly previews include a consent step. The final screen explicitly says
that no payment was processed and does not claim an actual receipt was sent.

All payment-number fields are read-only, masked examples. The component has no
payment SDK, API credentials, payment endpoint, live-mode switch or hidden payment
pages. The sole external lookup is deliberately typed address text sent to Photon,
described below. It saves no donor data, payment data or draft to browser storage.
Start over clears the in-memory form and cancels address lookups. Use sample details fills
reserved example contact data. Do not enter real card, CVV or bank details here.

## Phone formatting and real address suggestions

Phone numbers format locally while typing and pasting. US and Canadian numbers
normalize to `(732) 555-0100`, including a leading 1 or +1. International prefixes
and pasted extensions are supported without truncating unusual numbers. The self-contained
formatter pins MIT-licensed libphonenumber-js 1.13.18, with the license retained in
the distributed script. Regenerate with `node scripts/vendor-donation-phone.cjs`;
ordinary builds need no package download.

The preview uses [Photon's public search API](https://github.com/komoot/photon) for
real OpenStreetMap street/address results, without an API key. Its documented
reasonable-use allowance is suitable for this limited admin preview. Requests
start at four characters, debounce for 450ms, start no more than once per 1.2s,
return at most six results and use a small, temporary in-memory cache. The chosen
country filters results; US searches use a fixed Lakewood preference, not device
geolocation. Requests omit credentials and referrers and contain only address
text, country and fixed search parameters. Names, phones, emails and payment
information are never included. Suggestions display provider/data attribution.

Choose a result by pointer or keyboard to fill the available street, city,
state/province and postal code. Some OSM results identify only a street, not a
particular house. Those rows explicitly say Street match, retain only the house
number the person typed, and never claim address validation. Missing details stay
editable. Manual entry remains available for no results, network failures and
file-mode offline use. Abort stale requests on editing, country changes, leaving
the field, reset, switching stages and navigation. Ignore late responses.

Photon's demo service does not guarantee coverage or availability. Before moving
this checkout to public production, review lookup traffic, privacy and service
terms and choose a managed or self-hosted service if needed. Address autocomplete
does not replace postal validation or the payment provider's billing checks.

## Destination mapping to verify with each account owner

These keys identify prototype choices only. A hosted-page URL does not establish
which merchant account or legal recipient receives the funds.

| Prototype key | Display name | Existing hosted page |
| --- | --- | --- |
| `bais-medrash` | Bais Medrash | `https://secure.cardknox.com/bmoflakewoodcommons1` |
| `ravs-fund` | Ravs Fund | `https://secure.cardknox.com/ravsfundtzorcheishchuna` |
| `building` | Eiruv / Building Fund | `https://secure.cardknox.com/lckerenhabinyan` |
| `neileich` | Neileich | `https://secure.cardknox.com/neileich` |
| `keren-zechariah` | Keren Zichron Zechariah | `https://secure.cardknox.com/kerenzichronzechariah` |

The Bais Medrash purpose list follows the existing website, including General
donation, Aliyos, Membership, Hall, Mikva, Ner tamid, Rabbi Fendel's learning
programs, Eiruv, Tzorchei Yom Tov, Ravs Fund, Kimcha Dpischa and Matanos Le'evyonim.
Confirm the provider's exact custom-field values. In particular, the Bais Medrash
Ravs Fund purpose must not be silently treated as the separate Ravs Fund account.
Confirm whether any of these hosted pages share credentials or recipients.

The hosted pages could not be read by the research tool. Required custom fields,
supported countries, account capabilities and receipt behavior remain unverified.
The prototype's country choices and consent wording are design examples that need
review against the real account settings before launch.

## Future implementation, after credentials are available

1. Create a separate payment service with a fixed allowlist mapping these fund keys
   to verified merchant accounts and allowed purpose values. Confirm USD, card/debit,
   ACH, recurring access and any fees for each account. Reject unavailable methods.
2. Put private transaction credentials in server-managed secrets. The admin PIN and
   browser storage are not appropriate places for payment keys. Only the provider's
   permitted public iFields key for the selected account belongs in the browser.
3. Replace masked sample fields with provider-hosted secure fields. Raw card, CVV
   and bank account numbers must go to the provider, never our form handler, logs,
   analytics, browser storage or application database. Confirm the supported ACH
   tokenization flow before enabling it.
4. Choose the verified merchant account before initializing payment fields. If the
   destination changes to a different merchant, reinitialize the secure fields and
   discard the previous token. Do not assume a token is valid for every account.
   Ordinary donor details can stay in the form.
5. On confirmation, post an opaque operation ID, allowed fund/purpose keys, integer
   amount in cents, frequency, donor details, recorded consent and provider tokens
   to our payment service. Validate everything on the server and derive the merchant
   from the server's mapping. Never accept a merchant ID or private key supplied by
   the browser as routing authority.
6. Keep an idempotent operation record for each intended donation. Repeated taps,
   network retries and webhook retries must not produce another charge or recurring
   schedule. Reconcile uncertain outcomes with the provider before retrying a sale.
   Do not treat a timeout as proof of decline or blindly create a new operation ID.
7. Handle bank verification, card authentication/3DS and declines in the visible
   checkout. For ACH, distinguish submitted/pending from settled. Show success only
   after a trusted server response and process subsequent provider updates.
8. Implement monthly giving through the supported recurring service, with explicit
   consent, accurate first-charge timing, schedule deduplication and a defined
   cancellation path. Obtain approved ACH authorization and recurring wording.
9. Confirm which account sends the receipt, recipient legal name, tax information,
   donor anonymity settings if needed, purpose metadata and reconciliation records.
   Do not email sensitive payment details or create duplicate receipts.
10. Test only with provider sandbox credentials and test payment instruments first.
    Verify every destination, method, purpose, recurring schedule, decline, challenge,
    pending ACH, timeout, retry and receipt. Keep the current public donation page
    available until the owner reviews and explicitly approves a tested replacement.

## Provider references

- [PaymentSITE and hosted-page limitations](https://docs.solapayments.com/products/paymentsite)
- [iFields and public/private key separation](https://docs.solapayments.com/products/ifields)
- [Transaction API](https://docs.solapayments.com/api/transaction)
- [ACH transactions](https://docs.solapayments.com/api/transaction/check-ach)
- [Customer and recurring API](https://docs.solapayments.com/api/recurring)

## Verification

Run `node --test tests/donation-preview.mjs tests/admin-home.mjs`, both site build
commands, then `node tests/donation-preview-browser.cjs`. The browser checks use
synthetic donor details and prove that reviewing and confirming a preview create
no payment request, provider frame, payment operation, recurring schedule, email or
browser-storage entry. Address tests allow only the specified lookup and verify
its query contents, selection, keyboard/touch controls, error fallback and stale
response handling. Recheck the original public donation options and offline
admin preview, and inspect phone and desktop screenshots before publishing.
