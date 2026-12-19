# Piano Scales

An offline-first web app that helps pianists practise scales *intelligently*, for any starting level.

There are many ways to practise a scale (different keys, hands, ranges, touch, rhythm, dynamics, speeds), and each trains a different skill. The end goal is to do all of them seamlessly, but nobody starts there. This app works out where the player is, picks what to practise next, listens to how it was played, and uses that history to choose the next exercise.

## Principles

- **Works for any level.** The minimum assumed ability is: one octave, one hand, C major. Nothing is hard-coded to a particular player's routine. The app discovers the player's level and keeps re-estimating it.
- **Scored or unmarked, nothing in between.** If the app can listen reliably (MIDI or microphone), attempts are scored and saved. If not, it still shows exercises to practise, but nothing is scored or saved. There is no manual self-rating.
- **Offline-first and on-device.** Everything, including scoring, runs on the device. No account or network needed.
- **Raw attempts are the source of truth.** Scores, abilities and schedules are derived and can be recomputed, so the algorithms can improve without losing history.

## Exercise dimensions

An exercise is a point in the space below.

### Scale

A scale is a **starting note + a scale type**. "All majors", "natural minors" and so on are *selection pools* that the player picks from, not scale types.

| Scale type | Notes |
|---|---|
| Major | |
| Natural minor | |
| Harmonic minor | Natural minor alone is a large gap for most pianists |
| Melodic minor | Ascending and descending forms differ |
| Chromatic | Every pitch |

### Other dimensions

| Dimension | Values |
|---|---|
| Octave range | 1, 2, 3, 4 |
| Direction | Ascending, descending, both |
| Articulation | Legato, staccato |
| Rhythm | Straight, swung |
| Hands | Right only, left only, together (similar motion), contrary motion |
| Dynamics | pp, p, mp, mf, f, ff, crescendo, decrescendo |
| Tempo | BPM with a stated note value, for example "crotchet = 80, playing quavers" |

### Difficulty ladders

Each dimension has an ordered ladder of difficulty. These ladders are **priors** that the player's own data then adjusts.

- Range: 1, 2, 3, 4 octaves.
- Hands: single hand, then together, then contrary. Right and left hands are tracked separately.
- Keys: ordered by number of accidentals (C, G, F, D ... F♯).
- Dynamics: mf, then p and f, then pp and ff, then crescendo and decrescendo.
- Tempo: continuous, with a minimum tempo (default crotchet = 50, adjustable).

**Floor exercise:** C major, one octave, one hand, legato, straight, mf, minimum tempo.

### Compatibility rules

All candidates are checked against rules that span every dimension. Rules live in one module so they are easy to find and test.

- **Range limit:** a piano has just over seven octaves. Contrary motion from a shared starting note uses twice the range, so four-octave contrary motion does not fit. Cap contrary motion at 3 octaves (2 on a 61-key keyboard). Keyboard size is a setting.
- **Staccato + swung:** playable but unusual. Allow it with low probability, not never.
- **Single hand:** contrary motion does not apply.
- **Tempo ceiling:** scales down with range and with harder hand configurations.

## Skill model

Skill is estimated per **component**, not per full combination. The full space is far too large for any combination to be repeated often.

- **Prediction:** `P(success) = logistic(ability − difficulty)`, summed over components (key, range, hands, articulation, rhythm, dynamics, log-tempo), in the style of Elo or a Rasch model.
- **Difficulty = prior difficulty (from the ladders) + a personal offset**, learned from attempts and regularised towards the prior. Staccato therefore gets its own difficulty and its own tempo ceiling.
- **Uncertainty** is tracked for each component and guides exploration.
- **Success** means meeting a quality bar (right notes, evenness within a threshold, tempo within tolerance), using only dimensions the listening input can measure reliably. Each result is weighted by the scorer's confidence. Results below a minimum confidence are not used at all (see [unmarked practice](#scored-and-unmarked-practice)).
- **Baseline:** the most demanding spec the player achieves about 90% of the time. It is derived, never configured. For a new user it is the floor. For an advanced player it may be two octaves hands together, or beyond.

### Finding the player's level (placement)

On first use, and whenever the player taps "recalibrate", the app runs a short adaptive probe of about 10-15 attempts (5-8 minutes). Attempts are saved as normal practice.

1. **Core dimensions first** (range, hands, tempo). Start at the floor. After a success, jump up two steps. After a failure, bisect between the last pass and the first fail. Stop when the edge is one step wide.
2. **Other dimensions** (articulation, rhythm, dynamics): one probe each, relative to the core level.
3. **Keys last:** sample from few accidentals to many to see where key difficulty starts to matter.

Rules: at most two failures per dimension, and the UI explains that failing is expected ("finding your edge"). A "skip, I'll start from here" option lets players declare their own level, which the model then corrects.

Placement needs scoring. If there is no reliable listening input, placement is deferred, not faked.

Placement and training share one selection rule: pick candidates whose predicted success is nearest a **target**, and lower that target as certainty rises.

`target = 0.85 − 0.25 × (uncertainty fraction)`

At the start the target is about 0.6, the most informative zone for locating a limit. It rises to 0.85 as the model becomes confident. Every later stretch attempt keeps refining the edge, so there is no separate test mode.

## Practice selection

### Session structure

- **A session is a deck, not a series of independent random draws.** In a full session each key in the pool appears once.
- **Slots start from the player's baseline.** A few slots get **one** variation, so a bad result points to one cause. Two at a time are allowed only for dimensions already mastered.
- **Warm up first:** put one or two comfortable items before harder ones. The evidence for ordering is thin, so this is a design choice.

### Frequency without coin flips

Each option has a **target share**, and variations are dealt from a quota bag so the shares hold over a week. Staccato, for example, is frequent enough to improve but not random: it never appears ten times in a row or disappears for a month.

- Variation rate is configurable (default about 20-25% of slots).
- Illustrative shares for variation slots: tempo stretch 35%, articulation 20%, hands or range 20%, dynamics 15%, rhythm 10%.
- A variation goes to the key where it is most overdue (longest since last done, lowest predicted recall).
- Options excluded by the player's limits are frozen in the quota accounting, so no "catch-up" builds up.
- Candidate choice uses a softmax over utility, not a hard argmax, to avoid being fully predictable.

### Difficulty targets

- **Maintenance slots** (most of a session): predicted success of about 90-95%.
- **Stretch slots** (1-3 per session, adjustable by the Challenge control): about 80-85%.
- **Small steps:** about +4 BPM, or one dimension at a time.
- **Ratchet:** raise a parameter only after several clean results on different days.

### Retention and spacing

- Sparse variations are scheduled with an **FSRS-style memory model** (difficulty, stability, retrievability), used as a *weight* for "due-ness", not a rigid timetable.
- Keys are interleaved, but not heavily: some contextual interference helps long-term retention, too much hurts.

### After a failure

- Re-queue the item to return after 3-5 other items, with at most two retries per session.
- Ease **one** thing, in this order: tempo, hands, range. Build back up over following days.
- **Bad-session detection:** if three unrelated items fail in a row, suspect fatigue or a bad microphone setup. Down-weight or skip the model update, and consider ending the session.
- Weight recent attempts more, so one bad attempt moves estimates little.

## Starting a session

```
Length      (•) 10 min   ( ) 20 scales          ≈ 24 scales
Order       (•) Random   ( ) Circle of fifths   ( ) Circle of fourths
            Start at: [C ▾]   (or continue from G)
Keys        [All] [Naturals only] [Custom…]
Limits      [ ] No staccato   [ ] Legato only   [ ] Max octaves: [2 ▾]
            [ ] Hands: [Any ▾]   [ ] Tempo cap: [__]   [ ] Dynamics: [Any ▾]
Challenge   Maintain ──●─────── Stretch
Listening   [ ] Mic on     [ ] MIDI
                                              [ Start ]
```

### Order modes

- **Random** (default): shuffled order. With a short session, keys are chosen by neglect (longest since played, lowest predicted recall).
- **Circle of fifths / fourths:** fixed key order.
  - The app stores a **cursor** per mode and resumes from it, so a 6-key session today continues from key 7 tomorrow and the whole circle gets covered.
  - Minors can be played as relative minors (same key signature) or parallel minors (same tonic).
  - Adjacent keys share six of seven notes, so ordered mode is closer to blocked practice. It is an opt-in for that reason.
  - Keys are fixed by position, so the algorithm only decides which slots get variations.

### Limits

Limits are hard filters on candidate generation. The model still learns from whatever is played. If the filters leave too few valid specs, the UI warns the player.

### Time budget

The player can specify a number of scales or a time. For time, estimate each attempt:

`duration ≈ notes ÷ notes-per-second + count-in + overhead`

- **Notes:** up and down = 14 × octaves + 1 (15 for one octave, 29 for two). Ascending only = 7 × octaves + 1.
- **Notes per second:** at crotchet = 80 playing quavers, 160 ÷ 60 ≈ 2.7, so two octaves up and down takes about 11 s.
- **Count-in:** one bar of beats at the current tempo.
- **Overhead:** time between attempts (reading the prompt, feedback). Default 10-15 s; later the median gap from the player's recent *scored* sessions.
- **Retries:** multiply by roughly `1 + expected failure rate × retry allowance`.

The session adds slots until the cumulative estimate reaches the budget. The count on the start screen is a first estimate that is refined as the actual specs (and tempi) are chosen. For example, two-octave scales at crotchet = 80 take about 24 s each, so about 25 in 10 minutes.

## Scored and unmarked practice

| | Scored | Unmarked |
|---|---|---|
| When | A reliable listening input is available | No MIDI, no usable microphone, or the player turns listening off |
| Exercises shown | Chosen by the full algorithm | Chosen using the current model **read-only**, or, with no model yet, from the player's limits and the ladder priors |
| Advancing | Automatic, on playing the scale | The player taps Next, or auto-advance after the estimated duration |
| Saved | Attempt, notes, scores | **Nothing** about performance |
| Affects the model | Yes | **No** |

Details:

- Each attempt is either scored or unmarked. If the signal becomes unreliable partway through a session (low signal-to-noise, many uncertain notes), the app says "not scoring" and treats those attempts as unmarked. It does not guess a low score.
- An unmarked session leaves the skill model untouched. Practising without being scored simply doesn't count towards the schedule.
- The ordered-mode cursor is a setting, not performance data, and may still advance in unmarked sessions so the circle keeps rotating. (Open question, see below.)
- The time estimate uses the default overhead in unmarked mode, because the app cannot measure gaps between attempts without listening.

## Listening

Both input methods feed the same scoring pipeline. Because the app knows which notes are expected, scoring is mostly *alignment* against the expected sequence, not open-ended transcription.

### Microphone (main mode)

Runs fully on the device with a polyphonic piano transcription model (for example Spotify's Basic Pitch or an Onsets-and-Frames-style model). Scoring happens **after** the attempt.

- Disable the browser's auto gain control, noise suppression and echo cancellation.
- Use a visual metronome or headphones so the click is not recorded.
- **Calibration:** at the start, the player plays a known scale. The app measures noise level, input level and mic-to-app delay, and uses these as a per-room baseline. Loudness is only meaningful relative to this baseline.
- Show a "couldn't hear well" state when the signal is poor (move the phone closer, retry), instead of giving a wrong low score.

| What is scored | Reliability from audio | Notes |
|---|---|---|
| Right and wrong notes | High | Alignment against known notes does most of the work |
| Tempo and drift | High | Straight from onset times |
| Rhythmic evenness, swing ratio | Good | Judge the pattern over a whole scale, not single notes |
| Legato vs staccato | Moderate | Needs note offsets, the weakest transcription output. Classify roughly |
| Crescendo / decrescendo | Moderate | A trend needs only relative loudness |
| Absolute dynamics (pp to ff) | Poor | Depends on mic distance, gain and room. Score leniently or leave out of the pass/fail bar |
| Which hand played what | Not available | Only the pitches against the expected register can be checked |
| Evenness of touch, fingering | Poor | Not reliably measurable |

Known weak spots: octave-doubled hands blur together (use a lenient threshold), fast staccato in a resonant room loses offsets and may merge onsets, and cheap microphones or background noise reduce accuracy. Published accuracy figures (onset F1 above 95%) come from clean studio recordings, so real-room results will be lower.

### MIDI keyboard (exceptional mode)

Gives exact notes, timing and velocity, so every dimension can be scored reliably. Chromium browsers and desktop Firefox support Web MIDI. **Safari support is inconsistent** across macOS, iPadOS and iPhone, and sources disagree, so test on target devices. On iOS and iPadOS a digital piano may need a native wrapper.

MIDI is also useful as **ground truth**: recording MIDI and microphone audio together from a digital piano gives labelled data for testing the microphone pipeline.

## Data and storage

**Primary store: IndexedDB through [Dexie](https://dexie.org).** It works offline, supports indexes, runs on the main thread and works across tabs. All access goes through a small repository interface (for example `saveAttempt()`, `getAttempts(since)`), so the engine can change later.

```ts
sessions: {
  id,
  startedAt,
  config,        // order mode, limits, budget, challenge level
  cursorStart,   // for circle modes
  cursorEnd
}
attempts: {      // scored attempts only
  id,            // UUID, makes later sync easy
  sessionId,
  startedAt,
  spec,          // all options used, including tempo
  source,        // "midi" | "mic"
  notes,         // [{ pitch, onMs, offMs, velocityBin, confidence }]
  scores,        // { pitch, timing, evenness, dynamics, ... }
  scorerVersion
}
abilities: { component, ability, uncertainty }   // rebuildable cache
memory:    { key, variation, stability, lastPractised }   // FSRS-style state, rebuildable
settings:  { keyboardSize, circleCursors, presets, overhead, ... }
```

- Velocity is stored in coarse bins (soft, medium, loud), not 0-127, to avoid claiming precision the microphone can't give.
- **Audio retention:** optional, opt-in, or for the last N attempts only. Notes-only records can never be re-scored when a better model arrives, while short compressed recordings (about 100 KB for 30 s at a low Opus bitrate) can.
- Unmarked practice writes nothing to `attempts` or the model.

## Offline and installation

- Progressive Web App with a web manifest and a service worker that caches the app shell, the transcription model and other assets.
- Must work from plain static hosting. Avoid features that need special response headers.

## Build order

1. **Practice app with no scoring.** Exercise generator, compatibility rules, start-session screen (random and circle orders, limits, time budget), installable and offline. Unmarked practice is useful on its own, so this ships first.
2. **Scoring spike, microphone first.** Build a small labelled test set (real scales on the target piano and phone in several rooms, hand-labelled or MIDI-labelled), compare candidate transcription models and decide which dimensions can be trusted. Then add MIDI input and the scored-attempt pipeline, storage and export.
3. **Ability model and selection.** Skill model, placement, quota-based variations, difficulty targets, FSRS-style memory weight, failure handling.
4. **Polish.** Calibration UX, audio retention, presets, recalibration.

## Development

Needs [Bun](https://bun.sh).

```bash
bun install
bun run dev       # dev server with hot reload on :3000
bun run verify    # type check, format check and tests
bun run build     # production build into dist/
bun run preview   # serve dist/ as static hosting would
```

Pushing to `master` builds and deploys to GitHub Pages.

## Licence

MIT