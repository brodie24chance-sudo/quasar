# Orlune UI Guide (hand this whole file to ChatGPT)

You are helping me build and polish **Orlune**, a private, offline AI chat app for Windows. Read this before you write any UI code. It says how I like the UI, what the app already uses, what to avoid, and which resources to lean on. If a request conflicts with this guide, follow the request and tell me.

---

## 0. How to work with me

- I'm direct. If I say "wtf", I mean you changed something I didn't ask for. **Change only what I named.** If I say "replace X in this image", touch only that spot, not the whole app.
- Don't ask many questions. Pick a sensible default, state it in one line, build it.
- Show me a screenshot or preview when you can. I often view on a Chromebook, so previews must be a link or a single self-contained page.
- Never ship (publish, deploy, push) until I say "ship it". Build, show, ask, then wait.
- Keep replies short. Lead with what changed, then what to check.
- Don't add features, extra settings, or "bonus" sections I didn't ask for.

---

## 1. The product in one paragraph

Orlune is a free Windows desktop app. It runs open AI models on the user's own PC, offline, with no account and no data leaving the machine. It has: Chat, a **Code mode** (its own black-and-blue workspace with a context dock showing tokens, project, git changes, tests), **Agents** (work in steps on a chosen folder), **Models** (recommends the best model for this PC, shows smarts/quality/speed), voice (whisper.cpp speech in, Piper speech out), a Home screen (token usage chart, storage used by models), and an updater (online or from a zip file).

Internal names that must not change: data folder `%APPDATA%\Moku`, update files `Moku-Update-*.zip`, repos `moku-releases` and `quasar`. The product name shown to people is always **Orlune**.

The little blue agent mascot ("the little dude") lives above AI answers only: thinking and working while the model runs, talking while text streams, resting when done. **The logo stays everywhere else** (boot screen, greeting, Home, sidebar, website header).

---

## 2. Technical shape of the UI (so your code fits)

- It's a **pywebview** app: plain HTML, CSS and vanilla JS in `ui/`. **No React, no bundler, no npm UI dependencies.** Keep it that way.
- Files are layered. Later scripts override earlier global functions, so **script and stylesheet order in `index.html` matters.** Add new files at the end unless told otherwise.
- Style tokens live in `:root` (see section 3). Always use the variables, never hardcode a colour that has a token.
- The app must work offline. **No CDN fonts, scripts, icons or images at runtime.** Everything is bundled.
- Animations are CSS-first. For sprite animation use one strip image plus `steps()`, not a JS timer per frame.
- Respect `prefers-reduced-motion`: stop looping animations.
- Keep the app lean. Don't add large assets "just in case".

---

## 3. Visual language

### 3.1 Mood
Dark, calm, precise, a little techy. Think a quiet terminal that learned good manners. Not playful-cartoon, not corporate-SaaS, not neon-cyberpunk.

### 3.2 Colour tokens (current)

| Token | Value | Use |
|---|---|---|
| `--bg` | `#050506` | app background |
| `--side` | `#0b0b0e` | sidebar |
| `--raise` | `#131318` | cards, inputs, buttons |
| `--raise2` | `#1b1b22` | hover / raised again |
| `--line` | `#2b2b33` | hairline borders |
| `--text` | `#f4f4f6` | primary text |
| `--sub` | `#b9b9c4` | secondary text |
| `--accent` | `#a78bfa` | violet accent (settings, general UI) |
| `--accent2` | `#8f5cf7` | primary button fill |
| `--red` | `#ff6b6b` | stop, errors |
| `--green` | `#4ade80` | success, good change |

### 3.3 The blue gradient (very important)
**No rainbow gradients anywhere.** Wherever a gradient used to cycle through colours (typing caret, borders, sweeps, glows, mic, loaders), use this blue family and nothing else:

`#bfdbfe → #7cb8ff → #4aa3ff → #2f6bff`

Looping gradients must **start and end on the same colour** so the loop has no seam. Code mode is black and blue. Chat is dark with the violet accent for controls and the blue gradient for motion.

### 3.4 Type
- Body font is the mono stack: `"Cascadia Mono","Cascadia Code",Consolas,"Lucida Console",monospace`.
- Base size 15px, line-height 1.6.
- Sentence case labels. No ALL-CAPS tracked-out labels. No 700-900 weights. Hierarchy comes from size and colour (`--text` vs `--sub`).
- Numbers: tabular figures, one format per screen.

### 3.5 Shape and space
- Base radius 8px (`--r`). Cards 12-16px. Nested radius = outer radius minus padding.
- 4px spacing grid. Same thing, same size. Rows in a list share one height and one gap.
- Borders are 1px hairlines in `--line`. No glow borders.
- Depth on dark comes from surface steps (`--bg` → `--raise` → `--raise2`) and hairlines, not heavy shadows.

### 3.6 Icons
- **Lucide** (ISC licence), stroke width **1.75**, one size per context (16 or 18px).
- Stored inline in `ui/lucide.js` as `LUCIDE` and read with `lu("name")`. To add an icon, paste its SVG inner markup into `LUCIDE`. Don't load Lucide from a CDN.
- No emoji as icons. Icons take the text colour (`currentColor`), never their own colours.

### 3.7 Motion
- Easing: `cubic-bezier(.2,.8,.2,1)`. Durations 150-250ms for UI, longer only for intros.
- Entrances rise 6px and fade. Nothing bounces, nothing shakes.
- One thing moves at a time. Loading states are calm: a thin bar, a soft halo, or the mascot.

---

## 4. Screen-by-screen expectations

### Chat
- Messages: user on the right in a raised bubble, AI on the left, plain with no bubble.
- The mascot sits above each AI answer (small, 34px). Only the last message animates; older ones are frozen.
- The composer is one rounded raised box with a thin blue-gradient focus edge. Send button is the violet primary. Stop turns red.
- Footer line under answers: quiet text like "Served in 5s".

### Code mode
- Black and blue. Has its own loading screen: the real logo (`icon.png`) with a soft blue halo, the word "Orlune", and a small card that prints boot steps (rows) with a thin progress bar.
- Right side is the **context dock**: tokens used vs window, project card, git changes, test runner. It's a live view, not decoration.
- Writes show a **diff before they apply**, with undo.

### Agents
- Cards for each agent (Math Solver, Coder, Data Analyst, Researcher, File Helper, Writer, Terminal, Connected tools).
- A run shows a step timeline: looked here, searched, read, answered, with where it looked. Asks before changing anything.

### Models
- Recommends the best model for this PC. Each model shows smarts, quality and speed meters. Never switches models silently.

### Home
- Shortcuts, a 14-day token chart, a storage bar of model sizes. Numbers are examples in marketing shots.

### Settings and Updates
- Updates can be required (`[required]`), checked every launch, or applied from a zip offline. Show progress and say plainly what will happen.

---

## 5. Rules (do / don't)

**Do**
- Use existing tokens, `lu()` icons, and existing component classes (`.btn`, `.btn.go`, `.btn.stop`, `.sub`, `.dim`).
- Write labels short: "Search", "Run tests", "Undo".
- Show real-looking data in previews (plausible numbers and names).
- Keep contrast at 4.5:1 for text.
- Give every control hover and keyboard focus states inside the palette.
- Keep the layout working at small widths.

**Don't**
- Don't add rainbow, purple-to-pink or neon gradients. Don't add glows, blobs or orbs.
- Don't add emoji, sparkles, "AI-powered", "magic", "supercharge", exclamation marks or greeting headlines.
- Don't swap the logo for the mascot outside the AI-answer avatar.
- Don't pull anything from the internet at runtime.
- Don't rename `Moku` internals.
- Don't add a framework, a build step or a heavy dependency.
- Don't restyle screens I didn't mention.

---

## 6. Website (getorlune.one)

- Static files in `website/public/` plus a Cloudflare Worker. Deploy with `npm run deploy` (also pushes to Pages `orlune.pages.dev`).
- Dark page, blue caret and a soft blue glow behind the hero. Hero uses a **real screenshot** of the app, not a video.
- Sections: hero, features (Lucide icons, stroke 1.75), "See it work" tabs (Home / Code / Agents / Models, each with a real screenshot), closing section with the working mascot.
- Images are served with a week-long cache, so **add `?v=NNN` to image URLs whenever an image changes.**
- Screenshots are 2160x1350 WebP. The social card is `og.jpg` (1200x675).
- Mock chat text in the preview ("This is a preview answer") must never appear in marketing shots.

---

## 7. Release flow (for context, I run this with Claude)

1. Bump `version.py` (VERSION and NOTES).
2. `build.ps1`, then selftest `dist\Orlune\Orlune.exe --selftest <json>`.
3. `publish-release.ps1 -WithInstaller` to the public releases repo.
4. `cd website && npm run deploy`.
5. Commit, tag `vX.Y.Z`, push HEAD and the tag.

If you help with code, give me **changed files only** with clear before/after, not whole rewrites.

---

## 8. Resources ChatGPT can use

**Design references (look, don't copy)**
- Linear, Raycast, Warp, Zed, Arc: calm dark UI, tiny text, hairlines, one accent.
- Apple Human Interface Guidelines: motion, spring feel, restraint.
- Vercel Geist, shadcn/ui, Radix Themes: spacing, states, focus rings.
- Refactoring UI (book/site): hierarchy, spacing, colour.
- Material 3 and Fluent 2: Windows-native behaviour and accessibility patterns.

**Icons and assets**
- Lucide (lucide.dev): the icon set in use. Copy SVG markup, never the CDN.
- Phosphor and Tabler: only if Lucide lacks an icon; match stroke 1.75.

**Colour and contrast**
- Radix Colors and Tailwind palette: pick blues and neutrals.
- WebAIM contrast checker, APCA: verify 4.5:1.
- Oklch.com for tuning a blue ramp.

**Motion**
- CSS `steps()` sprite strips, `@keyframes`, `prefers-reduced-motion`.
- Easing references: easings.net (use `cubic-bezier(.2,.8,.2,1)` by default).

**Type**
- Cascadia Code (already on Windows). JetBrains Mono as a fallback idea only if bundled.

**Web / Cloudflare**
- Cloudflare Workers and Pages docs. Wrangler / `cf` CLI.
- Web.dev for performance and image formats (WebP).

**Engineering**
- pywebview docs (JS to Python bridge, window events).
- llama.cpp docs (Vulkan build), whisper.cpp, Piper TTS.
- MDN for CSS (`:has()`, container queries, `color-mix()`).

---

## 9. Skills ChatGPT should apply (like a checklist)

Use these as modes when I ask for polish. Name which one you used.

1. **Spacing pass**: 4px grid, same row heights, group spacing smaller inside than between.
2. **Colour pass**: neutral surfaces, one accent, blue gradient only for motion, no rainbow.
3. **Icon pass**: Lucide only, one size and stroke, aligned columns.
4. **Copy pass**: short, plain, no hype, no exclamation marks, say what a change compares to.
5. **Type pass**: mono stack, sentence case, two weights, tabular numbers.
6. **Layout pass**: keep real app proportions (sidebar plus fluid content), don't shrink into a centred column.
7. **Details pass**: nested radii, hairlines, hover and focus states, keycaps for shortcuts.
8. **Motion pass**: one moving thing at a time, reduced-motion respected, CSS-first.
9. **Accessibility pass**: contrast, focus order, labels on icon-only buttons, no colour-only meaning.
10. **Offline pass**: nothing loads from the network; every asset is local.
11. **Performance pass**: no per-frame JS, small assets, WebP, lazy-load below the fold.
12. **Preview pass**: produce one self-contained page I can open on a Chromebook.

---

## 10. Component recipes

**Primary button**: `.btn.go`, violet fill, white text, 8px radius, 6px 14px padding, hover darkens.
**Secondary button**: `.btn`, `--raise` fill, `--line` border, hover `--raise2`.
**Danger / stop**: `.btn.stop`, red text, dark red border, transparent fill.
**Card**: `--raise` background, 1px `--line`, radius 12-16, padding 20.
**Input / composer**: `--raise` background, radius 14, focus edge uses the blue gradient.
**Progress bar**: 3-4px tall, blue gradient fill, `--line` track, no label inside.
**Toast**: bottom-centre, `--raise2`, hairline, rises 6px, auto-hides.
**Keycap**: `kbd` small, `--sub`, 0.8em, no heavy border.
**Empty state**: one line of text plus one action. No illustrations.

---

## 11. Mascot spec

- Four strips are used: `idle`, `think`, `talk`, `working` (`ui/mascot/*.webp`), each 60 frames of 128px, 7680x128, WebP with alpha.
- CSS plays a strip with `animation: mscplay 1.2s steps(60) infinite` and `background-size: calc(var(--s)*60) 100%`.
- States: streaming with no text yet means `think`; streaming with text means `talk`; a running agent step means `working`; finished or older messages means `idle` (frozen when not last).
- Website closing section uses `working` at 128px.
- He's a little blue agent: friendly but focused, like a coworker, not a toy.

---

## 12. Acceptance checklist before you hand work back

- [ ] Only the things I asked for changed.
- [ ] No rainbow, glow, emoji, or hype words.
- [ ] Uses tokens and `lu()` icons.
- [ ] Works offline, no network assets.
- [ ] Hover, focus, and reduced-motion handled.
- [ ] Contrast 4.5:1 on text.
- [ ] Text fits at narrow widths.
- [ ] Image URLs on the website carry a new `?v=`.
- [ ] You told me which files changed and how to preview.
- [ ] You did not publish, deploy or push.

---

# PART 2: HOW TO CHANGE FILES AND PUBLISH (the full workflow)

Read this whole part before you touch anything. I (the owner) run the commands on Windows in PowerShell. Your job is to give me exact, small, copy-ready changes and exact commands. Never assume I know what a file does.

## 13. Project map (what lives where)

Project root: `C:\Users\peepe\MyAIApp`

| Path | What it is | Touch it? |
|---|---|---|
| `ui/` | The whole app interface: `index.html`, many `.js` and `.css` files | Yes, this is where UI work happens |
| `ui/index.html` | Loads every stylesheet and script. **Order matters** | Yes, carefully |
| `ui/lucide.js` | Icon dictionary (`LUCIDE`, `lu("name")`) | Yes, to add icons |
| `ui/mascot.css`, `ui/mascot/*.webp` | The mascot above AI answers | Only if asked |
| `ui/codemode.js`, `ui/codemode.css` | Code mode and its loading screen | Only if asked |
| `ui/composer.css`, `ui/sidebar.css`, `ui/fc.css`, `ui/polish.css` | Chat input, sidebar, effects, final polish | Yes |
| `app.py` | Python backend that opens the window (pywebview) | Only for backend features |
| `updater.py`, `fetcher.py`, `parallel.py` | Updates and model downloads | Rarely, and only if asked |
| `voice.py`, `kb.py`, `runner.py`, `webtools.py` | Voice, knowledge base, agents, web tools | Only if asked |
| `version.py` | App version and release notes (`VERSION`, `NOTES`) | Yes, for every release |
| `build.ps1` | Builds the app, installer and update zips | Run, don't edit |
| `publish-release.ps1` | Uploads a release to GitHub | Run, don't edit |
| `website/public/` | The website (static HTML, CSS, images) | Yes, for site work |
| `website/package.json` | Has the `deploy` command | No |
| `docs/` | Guides like this one | Yes |
| `venv/`, `dist/`, `build/`, `installer/`, `resources/`, `images/`, `release-history/` | Python environment, build output, engines, models | **Never edit** |
| `.agents/`, `skills-lock.json` | Tooling files | **Never commit** |

Internal names stay `Moku`: `%APPDATA%\Moku`, `Moku-Update-*.zip`, `Moku-Delta-*.zip`, repo `moku-releases`. Only visible text says Orlune.

## 14. Rules for changing files

1. **Smallest change that does the job.** Don't rewrite a file to change ten lines.
2. **Never reformat or reorder code you were not asked to touch.** I diff everything.
3. **Edit, don't replace.** Give me `find this exact text` and `replace with this`, with enough surrounding lines to be unique. For a new file, give the full file and its exact path.
4. **Global overrides are normal here.** Later files redefine earlier global functions. When you change behaviour, find the *last* definition, because that is the one that runs. Search the whole `ui/` folder for the function name first.
5. **Add new CSS to the end of the right file**, or to a new `.css` file linked last in `index.html`. Use `!important` only when an older rule forces it, and say why in a comment.
6. **Add new JS as a new file** when it's a feature, loaded near the end of `index.html`. Don't paste big blocks into old files.
7. **Never add a dependency.** No npm packages in the app, no CDN links, no frameworks.
8. **Keep every asset local and small.** Compress images (WebP). No assets over about 1 MB without asking.
9. **Cache-bust website images.** Change `?v=NNN` on the URL when the image changes.
10. **Never touch `Moku` internal names, the `venv`, `dist`, `resources`, or model files.**
11. **Comments explain why, in plain words.** No emoji, no essays.
12. **After any change, list: files changed, what changed, how to see it.** Short.

## 15. How to preview a change (no full build needed)

- The UI is plain HTML. Open `ui/index.html` in a normal browser (Edge or Chrome) to see it. Outside the real app it uses a built-in mock API, so chat answers show placeholder text like "This is a preview answer". That is normal.
- To test the real thing, run the app from the project folder:

```powershell
.\venv\Scripts\python.exe app.py
```

- Check the browser console for errors (F12). Fix every red error before handing work back.
- Check at a narrow window width too.

## 16. The release workflow (build, test, publish, deploy, commit)

**Do these in order. Stop and ask me before step 4. Never run steps 4 to 7 on your own.**

### Step 1. Bump the version
Edit `version.py`:
- `VERSION = "2.8.3"` (patch for fixes, minor for features: 2.8.x to 2.9.0).
- `NOTES = [...]`: one to three short lines about what users get, plain words, no hype, no exclamation marks.

### Step 2. Build (about a few minutes)
```powershell
powershell -ExecutionPolicy Bypass -File build.ps1
```
This creates `dist\Orlune\` plus the files in `installer\` (the installer, the update zip, delta zips and `.sha256` files). It closes any running Orlune first.

### Step 3. Self-test the build
```powershell
.\dist\Orlune\Orlune.exe --selftest <json file>
```
It must pass. If it fails, **stop, fix, rebuild**. Don't publish a failing build.

### Step 4. Ask me: "Ship vX.Y.Z?"
Wait for me to say "Yes, ship it". Show what changed and what you tested.

### Step 5. Publish the release to GitHub
```powershell
powershell -ExecutionPolicy Bypass -File publish-release.ps1 -WithInstaller
```
This uploads the update zip, delta zips, checksums and the installer to the **public** repo `brodie24chance-sudo/moku-releases`. Orlune's Updates button reads from there. Use `-Required` only if every old install must update. Check the output says `Published vX.Y.Z`.

### Step 6. Deploy the website (only if the site changed or a new version should show)
```powershell
cd website
npm run deploy
cd ..
```
This pushes to getorlune.one (Cloudflare Worker) and orlune.pages.dev. Then check the live page loads and new images return 200.

### Step 7. Commit, tag, push
```powershell
git add -A
git reset -q -- .agents skills-lock.json
git commit -m "Orlune 2.8.3: short summary of what changed"
git tag v2.8.3
git push origin HEAD
git push origin v2.8.3
```
Never commit `.agents` or `skills-lock.json`.

### Step 8. Check
- Run the installed app, click Updates, confirm it sees the new version.
- Open the live website and check the change shows (hard refresh, Ctrl+F5).

### If something goes wrong
- **Build fails:** read the last 20 lines, fix, rebuild. Don't publish.
- **Release publish fails halfway:** check `gh release view vX.Y.Z --repo brodie24chance-sudo/moku-releases`. If it is incomplete, tell me before retrying.
- **Website didn't change:** it is almost always the week-long image cache. Add `?v=NNN` to the image URLs and redeploy.
- **Git push rejected:** don't force push. Tell me.
- **Wrong release published:** do not delete it yourself. Tell me and propose the fix.

## 17. Website workflow (changes only the site)

1. Edit files in `website/public/` (`index.html`, `img/`).
2. Preview by opening `website/public/index.html` in a browser.
3. Screenshots must be real app shots at 2160x1350, saved as WebP (quality about 84).
4. Bump the `?v=` number on every changed image URL.
5. `cd website; npm run deploy`, then check the live URL.
6. Commit with `git add -A`, reset the two excluded files, `git commit -m "Website: what changed"`, `git push origin HEAD`. No tag needed for website-only changes.

## 18. How to talk to me about it

- Start with one line: what you will change.
- Then give the changes (find / replace blocks, or full new files with their paths).
- Then the exact commands to preview.
- End with: "Changed files: ..., how to check: ...".
- If you are not sure what I meant, make the most likely version, tell me your assumption in one line, and let me react. Don't open with a list of questions.
- Never say a change is done unless I can see it. If you can't run it, say "not tested".

## 19. Things ChatGPT must never do

- Publish, deploy, tag or push without me saying "ship it".
- Run `git push --force`, `git reset --hard`, or delete branches or releases.
- Delete or overwrite `venv`, `dist`, `installer`, `resources`, model files or `%APPDATA%\Moku`.
- Change Orlune's data folder name, update file names or repo names.
- Add telemetry, analytics, remote fonts, remote scripts or anything that phones home. Orlune is private and offline.
- Commit secrets, tokens or `.env` files.
- Replace the logo with the mascot outside the AI-answer avatar.
- Make "improvements" I didn't ask for.

## 20. Quick copy-paste cheatsheet

```powershell
# run the app from source
.\venv\Scripts\python.exe app.py

# build everything
powershell -ExecutionPolicy Bypass -File build.ps1

# publish the release (after I say ship it)
powershell -ExecutionPolicy Bypass -File publish-release.ps1 -WithInstaller

# deploy the website
cd website; npm run deploy; cd ..

# commit, tag, push (never include .agents or skills-lock.json)
git add -A; git reset -q -- .agents skills-lock.json; git commit -m "Orlune X.Y.Z: summary"; git tag vX.Y.Z; git push origin HEAD; git push origin vX.Y.Z
```
