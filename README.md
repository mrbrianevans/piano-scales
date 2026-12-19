\# Piano Scales



An offline-first web app that helps pianists practise scales \*intelligently\*.



There are many ways to practise a scale (different keys, hand configurations, touch, rhythm, dynamics, speed), and each one trains a different skill. The end goal is that the player can do all of them seamlessly, but nobody starts there. This app picks what to practise next, optionally listens to how it was played, records the result, and uses that history to choose the next exercise.



\## What the app does



1\. \*\*Generates an exercise\*\*: a concrete combination of key, scale type, range, hands, articulation, rhythm, dynamics and tempo.

2\. \*\*Listens (optional)\*\*: via a MIDI keyboard or the microphone, and scores the attempt. Players can skip listening and self-rate instead.

3\. \*\*Saves the attempt\*\*: the exact options used, plus a MIDI-like record of what was played.

4\. \*\*Chooses what comes next\*\* from past performance, balancing three goals:

&#x20;  - \*\*Stretch\*\*: something slightly beyond comfortable, increasing over time.

&#x20;  - \*\*Review\*\*: older exercises stay familiar.

&#x20;  - \*\*Variety\*\*: all keys get regular coverage, not only the easy ones.

5\. \*\*Eases off after a poor attempt\*\*: repeat the exercise with one thing made easier (slower, one hand, one octave), then work back up to the full version.



\## Exercise dimensions



An exercise is a point in the space below. Skill is tracked per component (for example key × hand, octave range, articulation, tempo), not per full combination, because the full space has roughly 12,800 combinations before tempo and most would never be repeated.



\### 1. Scale



A scale is a \*\*starting note + a scale type\*\*. "All majors", "Natural majors" and similar are \*selection pools\* the player chooses from, not scale types themselves.



| Scale type | Notes |

|---|---|

| Major | |

| Natural minor | |

| Harmonic minor | Added: natural minor alone is a large gap for most pianists |

| Melodic minor | Added: ascending and descending forms differ |

| Chromatic | Every pitch |



Selection pools: all majors, all minors, a curated subset of keys, or mixed.



\### 2. Octave range



1, 2, 3 or 4 octaves (see \[compatibility rules](#compatibility-rules) for limits).



\### 3. Direction



Ascending, descending, or both. Added because it also decides where a crescendo or decrescendo peaks.



\### 4. Articulation



Staccato or legato.



\### 5. Rhythm



Straight or swung.



\### 6. Hand motion



\- Hands together (similar motion)

\- Right hand only

\- Left hand only

\- Contrary motion



\### 7. Dynamics



pp, p, mp, mf, f, ff, crescendo, decrescendo.



\### 8. Tempo



Defined precisely as a BPM range with a stated note value, for example "crotchet = 80, playing quavers".



\## Compatibility rules



The generator checks every candidate against rules across all dimensions.



\- \*\*Range limit\*\*: a piano has just over seven octaves. Contrary motion from a shared starting note uses twice the range, so four-octave contrary motion does not fit. Cap contrary motion at 3 octaves (2 on a 61-key keyboard), and make the keyboard size a setting.

\- \*\*Staccato + swung\*\*: playable, but unusual. Allow it with low probability rather than forbidding it.

\- \*\*Single-hand practice\*\*: contrary motion does not apply.

\- \*\*Tempo ceiling\*\*: the maximum tempo should scale down with octave range and with harder hand configurations.

\- Further rules are added to a single rules module so they are easy to find and test.



\## Choosing the next exercise



\- Estimate the probability of success for each candidate from the player's per-component history, and aim for a \*\*success rate of about 80-85%\*\*.

\- Mix selections roughly \*\*60% stretch / 30% review / 10% neglected keys\*\*. These weights are tunable.

\- After a poor attempt, ease \*\*one\*\* dimension at a time, in this order: tempo, then hands, then octaves. Then climb back up in reverse order.

\- Scores and skill estimates are derived data. They can always be recomputed from the raw attempts, so the algorithm can change without losing history.



\## Listening



Both input methods feed the same scoring pipeline. Because the app knows which notes are expected, scoring is mostly \*alignment\*, not open-ended transcription.

Most users will use microphone input, for an acoustic piano. MIDI is a nice to have.



\### MIDI keyboard



Gives exact notes, timing and velocity, so all dimensions can be scored reliably.



\- Supported by Chromium browsers and desktop Firefox.

\- \*\*Safari support is inconsistent\*\* across macOS, iPadOS and iPhone, and sources disagree. 

\- On iOS and iPadOS with a digital piano, MIDI may require a native wrapper.



\### Microphone



Runs fully on the device, with a polyphonic piano transcription model (for example Spotify's Basic Pitch, or an Onsets-and-Frames-style model). Scoring happens \*\*after\*\* the attempt, not live.



\- Disable the browser's auto gain control, noise suppression and echo cancellation.

\- Use a visual metronome or headphones so the click is not recorded.

\- Known weak spots: octave-doubled hands blur together, room echo hides staccato, and absolute dynamics (mp vs mf) need per-room calibration. Relative dynamics such as crescendo are more reliable.

\- Do not keep raw audio by default. Store only the transcribed notes.



\### No listening



Players can skip listening and give a quick self-rating, so the scheduler always has a signal to work with.



\## Data and storage



\*\*Primary store: IndexedDB through \[Dexie](https://dexie.org).\*\* It works offline, supports indexes, runs on the main thread and works across tabs. All access goes through a small repository interface (for example `saveAttempt()` and `getAttempts(since)`) so the engine can change later.



```ts

attempts: {

&#x20; id,            // UUID, makes later sync easy

&#x20; startedAt,

&#x20; spec,          // all options used, including tempo

&#x20; source,        // "midi" | "mic" | "self"

&#x20; notes,         // \[{ pitch, onMs, offMs, velocity }]

&#x20; scores,        // { pitch, timing, evenness, dynamics, ... }

&#x20; scorerVersion

}

skills:   { key, estimate, lastPractised }   // rebuildable cache

settings: { keyboardSize, enabledKeys, ... }

```



Raw attempts are the source of truth. Scores and skill estimates are recomputed when `scorerVersion` changes.





\## Offline and installation



\- Progressive Web App with a web manifest and a service worker that caches the app shell, the transcription model and any other assets.

\- Everything, including scoring, runs on the device. No account or network is required.

\- The app should work from plain static hosting. Avoid features that need special response headers (such as COOP/COEP).



\## Build order



1\. \*\*Installable offline app\*\*: exercise generator with compatibility rules, self-rating, history, export and import.

2\. \*\*Scheduler\*\*: per-component skill model, stretch / review / variety selection, ease-off and ramp-back.

3\. \*\*MIDI input\*\*: note capture, alignment-based scoring.

4\. \*\*Microphone input\*\*: on-device transcription, calibration and scoring.



This ordering gives a useful app early and defers the hardest part (audio) until the rest is proven.



\## Open questions for user to configure.

Sensible defaults that can be adjusted. Assume standard acoustic piano.



\- Primary instrument and device: acoustic piano (makes microphone input more important) or digital piano with a tablet or phone (makes MIDI support matter). A digital piano with an iPad may need a native wrapper for MIDI.

\- Whether the keyboard has 61, 76 or 88 keys. 

\- Calibrate dynamics for each room and microphone at session start.



\## Proposed stack



TypeScript, Bun, Dexie, Web MIDI API, Web Audio API with an on-device transcription model, and a service worker for offline use.



\## Licence



MIT.

