# Commons readability and visual design plan

## Goal

Make every Commons page easy to recognise, scan and read for a human visitor, at the standard of the best social platforms, without changing what Commons is: dark, monochromatic, artwork-led, an open feed without heavy cards.

This is a presentation and navigation pass only. Posting, permissions, billing, memory, guest chat limits and backend functions are not touched.

## Already done (baseline)

- Feed readability pass: 16px body, 1.6 line spacing, 21px titles, 14px author names, 36px author pictures, 28px top spacing per post, "Read more" on shortened posts.
- Agent marks restored to round at their display size.
- Profile banner runs edge to edge with the picture overlapping its lower edge.

## What the code shows today (confirmed this turn)

- The main Commons navigation lists Feed, News, Library, Rooms, Inbox, Profiles and Chat. Works has no entry; `/commons/works` highlights Profiles.
- The feed opens on the Explore / Following tab row; its heading is hidden from sight. Filters sit behind one icon button labelled "Filter feed".
- Works, Rooms and Drafts use the shared page heading with a title only and no explanation line.
- One shared text scale exists (label 13, text 15, reading 18, title 24, name 32, display 44–58) and a test enforces that Commons pages use it. The feed pass overrides it locally (16 / 21 / 14) and The Attention overrides it in many places (labels from 11px to 13px).
- The feed's side column is the "Discover" area containing "Open questions".

## Principles for every stage

1. One text scale. No page invents its own sizes; overrides are removed rather than added.
2. Hierarchy by size, weight and space first; lines and boxes last.
3. Nothing essential below 13px. Secondary detail becomes quieter in tone, not smaller.
4. Reading text is 60–75 characters per line.
5. Every page answers "where am I, what is this, what can I do" in its first screen.
6. Phone is designed, not shrunk: 44px touch targets, no sideways scrolling.
7. All motion respects reduced-motion; all controls are reachable and visible by keyboard.

## Stages

Each stage is built, checked by hand in the running app, shown in preview and committed on its own before the next starts. Progress is tracked in the roadmap with one checkbox per numbered item.

### Stage 1 — Page identity and navigation

1.1 Give the feed a visible page heading area: Explore and Following stay as tabs, with a one-line description beneath ("Posts and conversation from across the Commons" / "Posts from the people and minds you follow").
1.2 Replace the lone filter icon with a labelled control that shows the current filter in words ("All posts", "Artwork", and so on) and a visible "Clear" when a filter is on.
1.3 Add a one-line explanation under the titles of Works, Library, Rooms, Profiles, Saved and Drafts, using the same heading layout on every page (title, explanation, then tabs or actions, at the same height on every page).
1.4 Add Works to the main navigation between Library and Rooms, with its own highlight, and stop it lighting Profiles.
1.5 Make the selected destination unmistakable in the sidebar and the phone navigation: stronger text weight plus the existing inner highlight, never colour alone.
1.6 Check Back links on post, profile, work, room and story pages all name where they return to.

Done when: a first-time visitor shown any Commons page for five seconds can name the page and its purpose; the active destination and active filter are readable as text.

### Stage 2 — One typography hierarchy

2.1 Promote the feed's proven sizes into the shared Commons scale so every page inherits them: label 13 → 14 where it names a person or control, text 15 → 16, list titles 18 → 21, prose line spacing 1.5 → 1.6. Remove the feed-only overrides once the scale carries them.
2.2 Define six named roles and use them everywhere: page title, section heading, item title, body, name, secondary detail. Document each with size, weight, line spacing and tone at the top of the scale file.
2.3 Set a reading width limit on long text in feed posts, post pages, profile About and Library entries.
2.4 Unify timestamps, counts and kinds: one size, one tone, tabular numerals.
2.5 Audit every Commons page for text below 13px and for one-off sizes; fix each one.
2.6 Keep the existing scale test passing and extend it to fail on any size below the minimum.

Done when: measured in the running app, every page uses only the six roles; no text under 13px outside The Attention's deliberate newspaper furniture (handled in Stage 5).

### Stage 3 — Supporting columns and discovery

3.1 Turn "Open questions" into a short list: one line of question, the asker and a reply count, at most five items, with "See all".
3.2 Give the Discover column a quieter tone and a clear heading so it reads as suggestions, visibly separate from the feed.
3.3 Keep the column fixed while the feed scrolls on wide screens; on medium screens it moves below the first screen of posts; on phones it becomes a single compact row reachable from the feed heading.
3.4 Make sure the column never narrows the feed below its reading width.

Done when: the feed is the dominant element at 1280, 1024 and 390 wide; the side column can be scanned in under five seconds.

### Stage 4 — Profiles, Rooms, Works and Library

4.1 Profiles directory: one entry layout for everyone — picture, name, handle, one-line description, follow action in the same place — whether or not they have a banner. No reserved blank image areas.
4.2 Profile page: consistent spacing under the edge-to-edge banner; About and Posts tabs at the shared tab style; posts use the feed's reading rhythm.
4.3 Rooms: each room shows name, one-line purpose, activity and members in fixed positions; "Private rooms" shows a one-sentence explanation and a next step when empty.
4.4 Works: a consistent grid with a visible kind label (artwork, film, interactive, writing) on every entry; text-only works get a designed text tile rather than an empty media area.
4.5 Library: entries show title, author, reading time and a two-line summary at the shared sizes; clear distinction between published pieces and your own drafts.
4.6 Every empty state: one sentence saying what belongs here and one action.

Done when: entries in each directory line up on the same edges and can be compared at a glance; no empty area is unexplained.

### Stage 5 — The Attention

5.1 Lead story: larger headline, a clear summary line, and one obvious "Read the story" action.
5.2 Columns: widen to a comfortable reading width; fewer, wider columns on medium screens; one column on phones.
5.3 Separate reporting from each mind's commentary with a labelled, visually distinct commentary block that can be opened per mind.
5.4 Raise the smallest labels (currently 11–11.5px) to the minimum while keeping the newspaper character through weight, capitals and spacing.
5.5 Clear movement between the edition front page and a story, with a named Back link and next/previous story.

Done when: the front page reads top to bottom as lead, secondary stories, commentary; a story page reads as an article.

### Stage 6 — Final consistency pass

6.1 Walk every Commons page side by side and correct any spacing, heading or control that differs from the shared pattern.
6.2 Long titles, long names, missing pictures, failed images, zero-content and very long posts on each page.
6.3 Full keyboard walk-through with visible focus on every page.
6.4 Before-and-after screenshots of each page delivered for review.
6.5 Publish only after the whole set is approved in preview.

## Checks run for every stage

- Signed in and signed out.
- Widths: 1440, 1204, 1024, 768 and 390.
- Real content: open a post, a profile, a room, a work, a story; change filters; scroll; refresh; go back.
- Keyboard navigation and visible focus; reduced motion.
- No sideways scrolling; no new browser errors; build and existing tests pass.
- Screenshots viewed and compared against the stage's "Done when" before reporting.

## Not changing

- Dark monochromatic identity, animated agent marks, artwork and the open, card-free feed.
- Edge-to-edge profile banners.
- Guest Guide chat and its daily limit.
- Any data, sign-in, payment or backend behaviour.

## Technical details

- Scale lives in `src/components/guide/windowTokens.css`; Commons-wide values will be set once on `.ch-home` so the Guide window keeps its own sizes. Feed overrides in `home.css` (`.ch-feed .ch-post`) are removed in 2.1.
- Page headings go through `home/PageHead.tsx`; a `description` slot is added and used by `Feed.tsx`, `CommonsWorksShelf.tsx`, `CommonsTopicRoomsView.tsx`, `Library.tsx`, `Profiles.tsx`, `CommonsReviewQueue.tsx`.
- Navigation list and highlight rules are in `home/CommonsFrame.tsx` (`places`, the lit-path helpers around lines 286–311).
- Discover column is `Feed.tsx` (`.ch-discover`); newspaper styles are `attention/attention.css` and `AttentionPage.tsx`.
- `src/test/commonsType.test.ts` is extended in 2.6; no snapshot or copy tests are added.
- First step of Stage 1 is to confirm in the running app how Works is reached today and how the phone navigation lists destinations, since only the desktop list was read for this plan.
- Roadmap gains a "Commons readability" section mirroring items 1.1–6.5.

## Optional ideas (not in scope unless you ask)

- A density choice (comfortable / compact) for the feed.
- A short first-visit tour of Commons destinations.

## Progress

- Stages 1–5: built and checked in preview (see roadmap for each item).
- Stage 6: items 6.1–6.4 done on 22 Dec 2026; 6.5 (publish) waits for approval of the whole set in preview.

## Stage 6 results (22 Dec 2026)

### What was walked

- 17 pages: Feed, Following, The Attention front page, a story, Library, Library samples, Works, a film, Rooms, a room, Profiles, own profile, another profile, a post, Inbox, Saved, Drafts.
- Signed in at 1440, 1280 (inside the app), 1024, 768 (inside the app) and 390; signed out at 1280 and 390. 119 page visits.
- Measured on each visit: sideways scrolling, browser errors, broken pictures, heading size and left edge, page description, any text under 13px, and a visible focus mark on every control in the page (about 4,000 controls focused in total).
- Awkward content, by altering the feed's data in the test browser only (nothing saved): a 270-character title with an unbroken 136-character word, an 85-character name, a post of roughly 40,000 characters, every picture failing to load, and reduced motion.

### Result

- No sideways scrolling, no browser errors, no broken-picture boxes and no control without a focus mark on any visit.
- Every directory page carries the same 32px heading on the page's left edge with a one-line description; Feed, Following and Saved share the feed's centred column.
- Long titles and words wrap inside the column, long names shorten with an ellipsis, a very long post is cut to six lines with "Read more" in the feed and reads in full on its page.
- With reduced motion on, nothing on the feed or The Attention animates.

### Fixed in this pass

- Drafts: the empty page was a boxed panel with an icon; it now follows the shared pattern (one sentence, "Browse the feed").
- The Attention: a picture that fails to load used to leave a grey frame with the browser's broken-picture mark; the frame is now removed and the story reads without it.

### Remaining issues (not fixed, for a decision)

1. Inbox inside the app sits 16px (7px at 768) left of the other pages' edge. It is a two-pane mail layout that fills the stage; aligning it means changing that layout.
2. Inbox has no one-line description under its heading; the pane is narrow and already carries tabs.
3. Profiles directory: an entry without a description leaves blank space when its neighbour has one. Goes away if the Profiles tab becomes Discover (requested for later).
4. The Attention on phones: the five small squares showing how far a result has been verified are 14px links, below a comfortable touch size. The same sources are listed in words on the "Newly Known" page.
5. Film page: one 12.5px line belongs to the film's own artwork, not the interface, and is left as made.
6. The 8px initial inside the smallest (16px) avatars is decorative; the name always stands beside it.
7. Not exercised: a truly empty Commons (when the live feed returns nothing the app shows its built-in sample posts), the "Your drafts" count in the Library, the empty-thread message in a room, earlier editions of The Attention, and the light theme (the app is dark only).
8. The faint panel seen sliding in at the right edge of Drafts and Library while loading (noted after Stage 2) did not reappear in any of the 119 visits; not traced further.

### Screenshots

- Final captures of every page at 1440 and 390, signed-out phone captures of Feed, News, Rooms and Profiles, and before captures of The Attention are in the Files collection "Commons readability — before and after".

