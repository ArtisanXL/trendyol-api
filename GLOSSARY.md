# Trendyol Seller API

A client for the Trendyol marketplace, through which a seller lists products, fulfils orders and handles returns.

## Language

### Marketplace

**Seller**:
A merchant selling on Trendyol, identified by a numeric seller id.
_Avoid_: Merchant, vendor, supplier, store

**Listing tier**:
The seller's agreed product-listing capacity (for example 50k), which sets the request rates Trendyol allows.
_Avoid_: Plan, quota level

**Service group**:
A set of endpoints that share one rate limit in Trendyol's published limits.
_Avoid_: Rate bucket, endpoint group

**Endpoint declaration**:
What the client needs to call one Trendyol endpoint: method, path template, kind, pacing and response, and for a paged read its paging rules.
_Avoid_: Route

**Operation**:
One named thing a seller can ask Trendyol to do, named as Trendyol's reference names it (or after the library method where Trendyol has no reference page). Several operations can share one endpoint declaration, as when they differ only in a parameter set.
_Avoid_: Endpoint, call, route

**Experimental**:
The verification state of an operation that has not yet been seen to succeed on stage with every documented parameter set, or whose effect was never observed. An operation that is not experimental is verified.
_Avoid_: Unverified, beta, unstable

**Kind**:
Whether an endpoint is a read or a write, meaning whether a lost response leaves the outcome unknown. Declared per endpoint; it is not the HTTP verb.
_Avoid_: Verb, method type

**Accepted write**:
A write Trendyol answered with a 2xx status, so it took effect (for a batch request: was queued) even when its answer cannot be read. It is never sent again; the seller reads it back instead, allowing for it not being visible yet.
_Avoid_: Successful write, completed write, confirmed write

**Paged read**:
A read whose results come in numbered pages of a chosen size. Each one has its own paging rules: the largest, allowed and default page sizes, and whether pages past 10,000 items need a page token.
_Avoid_: Paged listing, pagination, list endpoint

**Page token**:
An opaque value Trendyol returns so a paged read can continue past its first 10,000 items.
_Avoid_: Cursor

**Stream cursor**:
The opaque position the order stream returns while more pages remain; valid only with the same filters.
_Avoid_: Page token, offset

**Stage**:
Trendyol's test environment, where test orders can be created without touching real customers.
_Avoid_: Sandbox, staging, test environment

**Date window**:
A start and an end in epoch milliseconds that a read filters by, given both or neither, with an endpoint's own span and look-back limits.
_Avoid_: Date range, period

**Look-back**:
How far into the past a date window may start; the client's `maxLookbackDays`, 85 by default.
_Avoid_: Retention, history limit

**Storefront**:
The country site of Trendyol a call is made for, sent as the `storefrontcode` header; Turkey (`TR`) by default.
_Avoid_: Market, region, locale

### Catalogue

**Product**:
A listing offered by a seller, made of content shared across variants plus its variants.
_Avoid_: Listing, article

**Variant**:
One sellable version of a product, identified by its barcode, with its own price and stock.
_Avoid_: Option, size/colour row

**Barcode**:
The seller-assigned identifier of a variant.
_Avoid_: SKU, stock code

**Approved / unapproved product**:
A product that has or has not passed Trendyol's content review; the two are updated through different endpoints.
_Avoid_: Live / draft

**Batch request**:
An asynchronous write of many products or prices, acknowledged with a batch request id and processed later.
_Avoid_: Bulk job, task

**Batch request result**:
The per-item outcome of a batch request, available from Trendyol for a limited time after processing.
_Avoid_: Batch status

### Fulfilment

**Order**:
A customer's purchase, split by Trendyol into one or more packages.
_Avoid_: Purchase

**Package**:
The shipment unit of an order, holding one or more lines; Trendyol identifies it by package id.
_Avoid_: Shipment, parcel

**Line**:
One product entry in a package, with a quantity.
_Avoid_: Order item, line item

**Split**:
Dividing a package into several packages so they can ship separately.
_Avoid_: Partition

**Alternative delivery**:
Fulfilling a package outside Trendyol's normal cargo flow, for example by seller cargo link, digital delivery or manual hand-over.
_Avoid_: Manual shipping

**Common label**:
A shipping barcode Trendyol issues so the seller can print one cargo label for a package.
_Avoid_: Cargo label

**Test order**:
An order created on stage to exercise fulfilment and claim flows.
_Avoid_: Mock order

### Returns

**Claim**:
A customer's return request on an order, made of claim items.
_Avoid_: Return, refund request

**Claim item**:
One returned unit within a claim, with its own status.
_Avoid_: Return line

**Claim issue**:
The seller's rejection of a claim item, with a reason.
_Avoid_: Dispute, objection

### Notifications

**Webhook**:
A seller-registered URL to which Trendyol pushes event notifications, active or inactive.
_Avoid_: Callback, subscription

### Responses

**Identity field**:
A record's own key in a Trendyol answer: the value a seller passes back to address that record again, such as a package id or a barcode. A key that points at another record is not an identity field.
_Avoid_: Key field, required field

**Structural field**:
A field of a paged read's envelope that decides whether and how to fetch the next page, such as the page content, the page count or a page token.
_Avoid_: Envelope field, paging field

**Forgiving field**:
Any field of a Trendyol answer that is neither an identity field nor a structural field; a value of the wrong type in it reads as absent instead of making the answer unusable.
_Avoid_: Lenient field, optional field

**Forgiven value**:
A value Trendyol sent in a forgiving field that the client could not read and so passed on as absent, or a list entry or nested object it left out. An absent or null value is not a forgiven value.
_Avoid_: Dropped field, invalid value, coerced value, parse warning, null field

### Testing

**Fake Trendyol**:
An in-memory stand-in for Trendyol that answers the client's requests.
_Avoid_: Mock server, fake API, stub

**Capture**:
A sanitized real Trendyol response, kept as raw wire data.
_Avoid_: Fixture, snapshot
