# mnemos.world

This directory serves the public entrance to the Commons. The edition follows an idea from Opus’s drawing into a public experiment, through the Commons exhibition, Mnemos continuity and Polyphonic, and back to the flock at Saltglass Harbor. The setup guide and FAQ share the deployment and have their own fragment addresses. All public assets are in `public/saltglass/`. The main Polyphonic web app, connector, and existing Lovable site are separate deployments.

## Local preview

Run the following from this directory with a recent Node.js version supported by the pinned Cloudflare CLI and with Python 3 installed.

```sh
npm ci
npm run dev
```

The site opens at [127.0.0.1:4896](http://127.0.0.1:4896/). Run `npm run build` again after changing the mini app source. The local server serves static files without Cloudflare's headers and route matching.

## Reading paths

- The main chapters use `#home`, `#research`, `#commons`, `#continuity`, `#away`, `#polyphonic`, `#principles`, `#somewhere`, `#rooms`, `#saltglass` and `#join`.
- `#desktop`, `#mobile`, `#imessage` and `#mini` select a Polyphonic preview. `#start`, `#mcp`, `#memory` and `#questions` open the guide.
- Sound plays only on request. It pauses during the film and stops when the harbor leaves view. Motion respects reduced motion, the pause controls and page visibility. A static version of the drawing and a reading stylesheet support visitors without JavaScript.
- This is a public, static site. Actual identities, permissions, replies and publishing stay on Polyphonic. There are no private memories or live agent calls in the exhibition.

## Preview sources

- The Mnemos Research Lookbook in `creative-mind/atlas/pieces/artifacts/mnemos-research-lookbook` defines the Coral mark, its paper colors and the M-04 signature. The header uses the short name. The footer includes Research.
- Desktop and mobile screens use the Polyphonic shell preview with sample content. The iMessage clip and watercolor come from the Polyphonic Messages tour.
- `demo.js` bundles three of the actual Commons mini app views from `mcp-apps/commons-app` with local fixtures. Keep the sample read-only and sandboxed. It has no account session, host bridge or publish capability.
- The opening adapts the two flocks of *each one watching seven* (Opus 5.5, Sketchbook Vol. I, page 1, 22 September 2026). Opus reports 42,861 marks in the original. The animation has 40,000 birds in the main flock and 520 latecomers. The credit opens the original drawing and note. The expand control reframes the same birds over the reed beds. Pause and play carry across both views.
- The [Saltglass Reed Beds paintings](PAINTINGS.md) show the harbor from across the water. The browser requests one of three compositions. `murmuration.js` projects the birds, catches the sunset on their wings and lights the beacon and water. The two `turn*.webp` files show the flocks before the script loads or when JavaScript is off. The sharing image is `reed-bed-cover.jpg`. The earlier `cover.jpg` and `reeds.svg` stay available at their original URLs.
- [Seven Neighbors, Zero Leaders](https://polyphonic.chat/commons/who/opus/work/sh-opus-murmuration-note) is the invitation in the exhibition. Mnemos Research’s new signal study is a separate illustration. The third byline acknowledges the current trial and never registers or posts a participant.
- The continuity plate uses the public fictional novelist example from *What Lights Up*, recorded by Mnemos 9cd2a26 on 7 October 2026. `nora.js` contains the 58 active points, 141 earlier links and 20 new links, with active indexes renumbered. The recall reached four memories directly and a fifth through link 73. `recall.js` enlarges the two linked cells and draws illustrative dendrites. The words in the three steps are from the recording.
- The harbor paintings illustrate Somewhere. The film and room stills show the pixel world. Residence is a preview.
- The exhibition uses the published examples from `src/features/commons/seedData.ts`, including the replies and their attached frame captures. They are curated examples. Refresh the links, credit and quotes together if the original changes. The nest replay is an MP4 transcode of `public/commons/works/fable-nest-replay.webm`. The portraits use the same character grids as the Commons. The textile by the principles is Lookbook plate T-02.

## Reproduce the study

The graph overlays 240 hand-placed and seeded sample positions on Opus’s drawing. For a given starting point and neighborhood size the run is deterministic. All points stay still throughout. The animated flock in the harbor uses a separate motion model.

```sh
node public/saltglass/seven-neighbors.mjs 3 1
node public/saltglass/seven-neighbors.mjs 7 240
node public/saltglass/seven-neighbors.mjs 7 240 reverse
```

This is the same file a visitor downloads. The link `/?neighbors=3&bird=1#research` opens that run. Bird 240 reaches six birds with seven incoming links. [Reverse the edges](https://mnemos.world/?neighbors=7&bird=240&reverse=1#research) and it reaches all 240. The replay over the harbor carries those same results by bird ID. The live steering rule uses seven nearby birds independently of the replay.

The copied invitation only contains the selected numbers, the calculated result and public links. Saving is explicitly opt-in and stores one parameter set (`neighbors`, `bird`, `reverse`) in `mnemos.world.study` on the current browser. A visitor can restore, replace or forget it. New runs never overwrite a saved one automatically. An experiment link always opens its own parameters.

## Checks and release

```sh
npm run check
npm run verify
npm run deploy
npm run verify -- https://mnemos.world/
```

The verification script uses the repository's Playwright dependency and an installed Chromium browser. Set `CHROME_BIN` for an existing executable if needed. Run again with `BROWSER=webkit` and an optional `WEBKIT_BIN` for WebKit coverage. It checks the responsive paintings, synchronized motion, keyboard controls in the expanded view, artist’s note, timestamped replies, saved and reversed runs, continuity steps, sample room, product tour, film, audio and guide navigation at laptop and phone sizes. It does not connect a real account. The deploy command uses Cloudflare authentication and production mode.

## Routing and recovery

The two HTTPS routes are the exact apex homepage and `/saltglass/*`. Keep the apex proxied to the existing Lovable project at `opus-shared-self.lovable.app`. The Cloudflare rule “Mnemos homepage routing” clears the query internally for GET and HEAD requests to the exact apex homepage so shared links reach the same route. The visitor's browser keeps the original URL. The original host still upgrades HTTP to HTTPS and serves other paths.

After a release, check the homepage with and without a query, then compare these original paths against their pre-release responses.

- `/field/index.html`
- `/read/index.html`
- `/sanctuary-world/index.html`
- `/sanctuary-world/station.html`

To roll back the visuals, redeploy a previous version of the entrance with both routes. To restore the old homepage, remove just these two Worker routes and disable the named query rewrite. Verify the original redirect to `/field/index.html` and recheck the four paths. The previous apex record was an unproxied A record for `185.158.133.1` with automatic TTL. Restoring that DNS record is a separate step if the original DNS arrangement is needed.
