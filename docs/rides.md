# Ride Logging

## Current experience

Authenticated users can open `/rides`, choose or drop a `.fit` or `.gpx` cycling activity, review its normalized summary, and save it. Processing happens locally in the browser and shows a non-percentage loading state. Unsupported, empty, oversized (over 10 MB), malformed, and unusable activities produce a retryable error.

Saved rides appear newest activity first and open at `/rides/{rideId}`. The previous-rides list initially shows five rides and expands five at a time. New rides retain an aligned detail timeline and the detail route displays responsive power, speed, cadence, and elevation charts. Power, speed, and cadence use elapsed time on the horizontal axis; elevation uses cumulative distance. Older rides continue to display their summary with a detailed-data unavailable state.

The rides overview derives a recent weekly-distance chart, ride calendar, and weekly streaks from saved summary documents. It does not download detailed samples for historical rides.

The dashboard includes a compact latest-ride card with distance, duration, and
elevation. It links to the latest saved summary or to Ride Logging when no ride
has been saved.

The Rides page includes separate **View Routes** and **Plan a Route** actions. The
library at `/rides/routes` and planner at `/rides/routes/new` create, import, save,
edit, and export road-cycling courses without mixing planned routes into recorded-
ride history. See [`routes.md`](./routes.md) for route-library, import, routing,
persistence, Wahoo sync, setup, and device-compatibility details.

## Parsing and normalization

The existing `parseZwiftFit` parser uses the Garmin FIT SDK. The existing `analyzeGpx` parser reads GPX track points and derives distance, duration, speed, and elevation while retaining supported power, cadence, and heart-rate extensions. Both normalize into the shared `RideData` model before UI or persistence. `RideData.samples` is the canonical aligned timeline: elapsed seconds plus nullable power, speed in mph, cadence, elevation in feet, and cumulative distance in miles. Unit conversion happens during normalization.

Missing optional metrics remain `null` and are omitted from the summary. A missing optional sensor stream does not invalidate an otherwise usable ride.

## Persistence

Summary documents live at `users/{uid}/rides/{rideId}`. They contain owner UID, activity/import timestamps, original filename and source, original Storage path, and summary metrics for distance, time, speed, elevation, calories, power, cadence, and heart rate.

Large `RideData` analysis/sample arrays are intentionally not stored in Firestore. A new ride with timeline data stores a versioned `samples.v1.json` sidecar in Storage beside its original file and adds the optional sidecar path to its summary document. This keeps list, calendar, dashboard, and weekly-history reads small while allowing a detail page to fetch one ride's samples. The version wrapper allows the representation to evolve without guessing its shape.

The original file is stored at `users/{uid}/rides/{rideId}/original.fit` or `original.gpx`; detailed samples use `users/{uid}/rides/{rideId}/samples.v1.json`. Both upload before the summary document is created. If any save step fails, the client attempts to remove uploaded artifacts. Deletion now runs through the authenticated server so removing the ride and invalidating profile aggregates share one Firestore transaction; referenced Storage objects are then cleaned up best-effort. Authenticated users can access only ride documents and files beneath their own UID. Local development uses the Firestore and Storage emulators.

Ride summaries preserve source-reported `calories` and store computed provenance
separately in `calorieAnalysis`. Manual FIT/GPX uploads, Wahoo imports, and
explicit re-analysis all use the same pure estimator. Older summaries receive
missing metadata once when opened, without rewriting an existing estimate. See
[`rider-profile.md`](./rider-profile.md) for profile versioning, formulas,
confidence, and fallback policies.

## Versioned ride analytics

New and re-analyzed rides calculate detailed per-ride analytics on the server
after their normalized sample sidecar is durable. Wahoo imports use the same
server service. The compact, versioned result and its recoverable processing
state are stored on the ride summary document; time-series samples remain in
Storage. Existing rides are discovered as missing or outdated without a data
migration. See [`ride-analytics.md`](./ride-analytics.md) for calculation,
provenance, leases, profile aggregation, personal records, failure recovery,
and backfill design.

## Profile Stats and analytics management

The existing ride-history hierarchy now places **Profile Stats** immediately
below Annual Stats. It reads the server-managed profile aggregate rather than
loading ride samples or recalculating curves in React. Lifetime weighted
averages, accomplishments, and measured-power records use compact responsive
grids; secondary totals and the full 14-duration power list expand without
horizontal overflow. Record cards use the existing ride-detail route, and all
controls remain keyboard and touch accessible.

Coverage and freshness are part of the presentation contract. Partial results
state the current-versus-stored ride count, stale values are labeled as last
calculated, and unavailable measured power is not replaced with estimated
records. Ride details may show neutral signed differences against the current
lifetime average. This Phase 3 baseline can include the displayed ride and is
explicitly labeled; stale aggregates, outdated ride analytics, and estimated
power comparisons are excluded.

The Profile Stats overflow menu starts a normal missing/outdated update or a
confirmed full recalculation. A persisted, authenticated resync operation
advances through small ride and profile batches, exposes phase/counter progress,
coalesces duplicate starts, and resumes after interruption or reload. It uses
stored normalized samples only and does not trigger Wahoo downloads. See
[`ride-analytics.md`](./ride-analytics.md) for leases, cursors, generation
guards, and retry behavior.

## Performance history

An expandable **Performance Trends** section follows Profile Stats without
changing the existing Annual Stats hierarchy. It lazily reads server-generated
monthly checkpoints and supports 3-, 6-, 12-month, and all-time ranges. Volume
metrics use bars; weighted sensor averages use lines with unavailable months
left as gaps. The chart marks the partial current month, converts units using
Rider Profile preferences, scrolls internally on narrow screens, and exposes
each month through keyboard-focusable points or bars.

Power Bests includes a discrete mean-maximal-power plot for the existing 14
durations. Its duration axis is logarithmic, missing records are omitted, and
each measured-power point links to its originating ride. There is deliberately
no interpolated continuous curve.

Ride details retain the neutral current-lifetime deltas and add a separately
labeled **previous rides** baseline when available. That baseline includes only
current analytics with activity timestamps strictly earlier than the displayed
ride; same-time, future, estimated-power, and stale-generation data do not
contribute. See [`ride-analytics.md`](./ride-analytics.md) for the monthly
checkpoint and bounded partial-month query design.

## Synchronized cursor and FIT export

Ride detail charts and the route map share one transient `RideCursor`. Charts
resolve pointer positions against the canonical sample array (with cached
timestamp/distance lookup tables), while the map spatially indexes the original
route geometry. A user interaction updates the cursor once; charts and the map
only render the resulting position, which avoids feedback loops. Older sample
sidecars remain synchronized through cumulative-distance alignment with the
retained source route; re-analysis is not required. New sidecars use their
exact recorded GPS sample for the marker when it is available.

New normalized samples retain optional timestamp, latitude, longitude, heart
rate, and temperature fields. Null or unavailable sensor fields stay absent or
null and are not invented during export.

`Export FIT` downloads the retained original bytes for imported FIT rides. For
GPX rides it uses the already-installed `@garmin/fitsdk` encoder to create a
FIT file containing file, session, lap, activity, and record messages. Values
are converted to FIT units (semicircles, meters, meters/second, feet/meters)
and optional record fields are emitted only when present. Export is entirely
local; no activity data is uploaded to a conversion service.

Known limitations: generated FIT activity names are currently not represented
by the FIT profile's standard activity messages, and rides without detailed
samples cannot generate a new FIT file. Original FIT downloads retain all
source fields exactly.

## History conventions

Calendar grouping uses local calendar dates rather than UTC date strings. Weeks start on Monday throughout aggregation, charts, and streak calculations. A successful week has at least one ride. If the current week has a ride it extends the current streak; if it does not yet, the streak is measured backward from the previous week so an unfinished week does not prematurely break it. The longest streak is the longest sequence of occupied Monday-based weeks.

## Future direction

The preserved source files for older rides can be reprocessed later to create sample sidecars without changing their summary documents. The aligned timeline and history utilities also provide a base for power-zone distribution, power-duration curves, training analysis, comparisons, and personal records.

## Wahoo ride imports

Tudo's Wahoo integration runs in the existing Next.js deployment. The OAuth
start/callback Route Handlers and `POST /api/webhooks/wahoo` are Node.js Vercel
Functions in production; Firebase remains the data and authentication layer, so
this integration does not require Firebase Cloud Functions or a second backend.

An authenticated user starts OAuth from the Rides page. Tudo requests
`user_read`, `offline_data`, and `routes_write`, exchanges the returned code on
the server, and
uses Wahoo's authenticated-user endpoint to associate the numeric Wahoo user ID
with the current Firebase UID. New `workout_summary` events then resolve that
private mapping, download cycling FIT files from Wahoo's CDN, normalize them
through the same FIT import path as manual uploads, and save them beneath the
associated Tudo user.

### Deployment configuration

Set these server environment variables in the Vercel project. Assign them to
Production and to Preview only if preview deployments need to test Wahoo, then
redeploy so the Functions receive the updated environment:

- `WAHOO_CLIENT_ID` is the Wahoo developer application's client ID.
- `WAHOO_CLIENT_SECRET` is the confidential Wahoo application secret.
- `WAHOO_WEBHOOK_TOKEN` is a random shared secret. Enter the same value in
  Wahoo's `webhook_token` setting.
- `WAHOO_REDIRECT_URI` is recommended in production and must exactly match the
  redirect registered with Wahoo:
  `https://<tudo-domain>/api/integrations/wahoo/callback`. If omitted, Tudo
  derives it from the incoming request origin, which is useful locally but can
  be ambiguous across Vercel preview domains.
- `NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET` must identify the Firebase Storage
  bucket used by the rest of the Rides module. The existing Firebase Admin
  project and credential variables must also be configured.

Deploy the checked-in Firestore rule and collection-group index once with
`firebase deploy --only firestore:rules,firestore:indexes`. This makes the
private Wahoo-user lookup available to the Vercel webhook; it does not deploy a
Firebase Function. The index configuration also prevents OAuth token fields
from receiving unnecessary automatic indexes.

Do not prefix the Wahoo variables with `NEXT_PUBLIC_`; the client secret,
webhook token, access token, and refresh token must remain server-only. After
deploying, set `webhook_enabled` in the Wahoo developer portal, set
`webhook_url` to `https://<tudo-domain>/api/webhooks/wahoo`, configure the
matching `webhook_token`, and use **Connect Wahoo** on the Rides page. Use a new
cycling activity to verify delivery. Wahoo retries non-200 responses after 30
minutes, 4 hours, 24 hours, and 72 hours, and may send duplicate events. See the
[Wahoo Cloud API reference](https://cloud-api.wahooligan.com/#webhooks).

`WAHOO_USER_ID` and `WAHOO_TUDO_UID` are no longer required for a newly
authorized account. The receiver still accepts that pair as a legacy fallback
so an existing manually configured deployment can migrate without an import
interruption.

### Import and security behavior

OAuth uses a short-lived HttpOnly, SameSite state cookie bound to the initiating
Firebase user. The Wahoo user ID and OAuth tokens are stored at
`users/{uid}/privateIntegrations/wahoo`; Firestore client rules explicitly deny
all reads and writes to this path. Only Firebase Admin in the Vercel Functions
can access it. The Rides page derives only a boolean connection status on the
server; OAuth credentials are never passed to a client component. Tudo refreshes
an expired access token only immediately before a Wahoo API request and stores
the rotated access and refresh tokens server-side.

The webhook rejects an unconfigured receiver, invalid shared token, non-cycling
activity, oversized request or FIT file, and download URLs outside
`https://cdn.wahooligan.com`. Events for Wahoo users without a Tudo mapping are
acknowledged and ignored. Wahoo workout IDs produce stable `wahoo-{workoutId}`
ride IDs. Firestore's create operation provides the final duplicate guard when
concurrent webhook deliveries race.

Wahoo imports store their original FIT and optional sample sidecar below
`users/{uid}/rides/wahoo-{workoutId}/{deliveryId}/`; the summary document retains
the exact paths. The random delivery directory lets a losing concurrent import
remove only its own files. Firebase Admin performs these server-side writes;
client Firestore and Storage rules remain UID-scoped for subsequent reads and
user-initiated deletion.

Automatic import begins with webhook events received after authorization; it
does not backfill workout history. Wahoo also does not expose completed workout
data originating from third-party applications. Previously completed rides can
still be imported through Tudo's manual upload flow.

## CyberCycle import and roadmap

In a trusted Tudo admin terminal with Application Default Credentials for the
target project, set FIREBASE_PROJECT_ID to that project. Look up the rider's
Firebase Authentication UID. Run `node cybercycle.mjs pair UID`. Copy the one-time
terminal output into the rider's private ~/.cybercycle/import.key on the PC.
Avoid terminal transcripts. Pair again to rotate, or run `node cybercycle.mjs revoke UID`
to stop future imports. Keep admin credentials on the admin machine.
For local development point Auth and Firestore at the same emulators as Tudo
(FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099 and FIRESTORE_EMULATOR_HOST=127.0.0.1:8080)
and use an emulator user. Use a separate local key.

POST /api/rides/import takes one multipart file named file (.fit, up to 10 MiB
subject to hosting limits) and a Bearer UID.secret. Only this handler checks
the private SHA-256 digest under users/{uid}/privateIntegrations/cybercycle.
It grants import only. Owner and ride ID come from the verified credential
and original bytes. A retry returns the same id and path. The shared server
importer stages separate upload directories and creates one summary atomically.
Losing writers remove their own artifacts. An uncertain Firestore response may
leave unreferenced objects for later cleanup. Browser imports retain their
existing review flow and separate IDs.

### Import roadmap

Completed emulator checks covered concurrency, retry, revocation, malformed FIT
and interrupted sample storage. Hosted pairing and explicit Night City upload
passed. The rider saw the ride signed in. Readback found one matching ID, a
byte-identical original and 83 samples with matching timestamps and power.
All 83 source records omitted cadence. Missing readings stay missing.

### Recorded Night City rides

Open an existing CyberCycle ride in Rides. The owner-scoped original file
request supplies both geometry and map selection in one decode. No reimport,
migration or summary flag is required. Garmin JS decodes FILE_ID product_name
as `fileIdMesgs[0].productName` (CyberCycle), and the first SESSION as
`sport: "cycling"`, `subSport: "virtualActivity"`. Other FIT and GPX rides
use the normal Earth style. Treat these identifiers as display hints only.

Use the saved semicircles directly after conversion to degrees. GPS gaps break
the line and hide the marker for the missing chart position. A ride with no
drawable segment has no route card. The older ocean-origin experiments used an
incompatible origin. There is no reliable version flag to repair them. No
offset, street matching or inferred GPS is applied.

#### Self-hosted street map

The default map is dark. **Show original colors** switches just the raster
paint. Everything comes from Tudo, including the MapLibre worker at
`/map-worker.mjs`. Once the app, worker and route are loaded, a failed tile
leaves the track, zoom controls and chart cursor available. Loading the
original still needs the owner's signed-in connection.

The browser requests `/night-city/v1/{z}/{x}/{y}.png`. The endpoint serves
public static map imagery. Requests contain only zoom and tile indices.
Tile paths indicate a viewed area. Keep the host same-origin and avoid
third-party forwarding. No session, FIT file, record ID or sample is needed
to serve a tile. Tudo's normal owner checks still guard all ride data.

Leave `NEXT_PUBLIC_NIGHT_CITY_TILE_PATH` unset for the bundled city. Set it
to an empty string at build time for track only, or to an authorized
same-origin directory such as `/local-xyz` for an alternative Navigator
render. Rebuild after changing the setting. Existing saved rides use the new
map on next open. No Firebase writes or re-analysis are needed.

#### Coverage and provenance

The v1 snapshot uses [Night City Navigator's map export](https://nightcitynavigator.com/api/0.6/map?bbox=-0.1,-0.1,0.1,0.1)
for the Carto project extent, ±0.1° on both axes. It includes 39,790 nodes,
4,211 ways and 57 relations. Coverage reflects the community database.
Unmapped areas can be empty. No live Navigator tile requests are required.

Map data © Night City Navigator and contributors, [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/).
[Source and terms](https://nightcitynavigator.com/copyright). The linked
`public/night-city.osm.gz` supplies the OSM input with editor identity and
edit history metadata stripped. Game data © CD PROJEKT RED. This is an
unofficial fan work, neither approved nor endorsed by CD PROJEKT RED.
The owner confirmed permission for hosted Tudo. Recheck terms before other uses.

The local render uses [Navigator Carto](https://github.com/ceepu45/nightcitynavigator-carto/tree/a2981889)
with CartoCSS 1.2.0 and Mapnik 4.4.0. Project coordinates to EPSG:3857.
Use GeoJSON layers for district and subdistrict names, streets, bridges,
tunnels, street names, land cover, waterways, water polygons and buildings.
Use DejaVu Sans Book for text. This subset omits some POIs and minor symbols.
The data export is independent of the private FIT files.

#### Updating and testing the pyramid

- Render 256 px Web Mercator XYZ tiles at z11–19. The v1 render uses 8×8
  metatiles with a 96 px margin, cropped to individual indexed PNGs.
- `data/night-city/v1.bin` starts with one table per ascending zoom. At z,
  set r = ceil(2^z × 0.100001 / 360). Each table is a 2r by 2r grid with
  top-left X and Y both 2^(z−1) − r. Each row-major entry is a pair of
  little-endian uint32 values giving absolute byte offset and byte count.
  Identical PNGs share the same payload. The 114,056 slots reference
  9,172 distinct PNGs. Keep the archive server-side and include it in
  the route's file trace in next.config.ts.
- Bump the URL version with each new archive because tile URLs are immutable.
  Refresh the source download and credits together. Check
  `/night-city/v1/18/131072/131087.png` for a 256 px PNG and invalid
  coordinates for HTTP 404. Verify the ODbL link and map download.
- Open a saved ride, toggle colors, hover the line, move across Power and
  test the arrow keys. Block the tile path and reload to check the fallback.
  [Local development](local-development.md) uses separate emulator accounts.

### Display roadmap

Local Chrome checks used Tudo's own tile endpoint for both recorded rides.
The 83-record U-turn and 85-record Climb 1419 follow the bend and exit with
some approach offset. Five missing positions split the climb into six lines.
Next verify signed-in coverage across districts, deployed body-size limits and
hosted cadence readback. Route planning remains separate.
