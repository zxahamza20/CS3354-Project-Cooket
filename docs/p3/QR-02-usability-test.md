# QR-02 first-time search usability test

QR-02 passes when at least 9 of 10 first-time users complete an ingredient search and see results without assistance within 60 seconds. Use this sheet to run and score one attempt per participant against the same release build. [P2 §3.2 and §6.1](../p2/CS3354_F2026_P2.pdf)

## Prepare the session

- Record the release commit, test URL, date, and the device and browser used. Verify Google sign-in and a search for chicken and rice on the release using a facilitator account. Record whether the catalog was seeded or warmed by earlier searches.
- Recruit 10 people who have never used Cooket. Tell them they are testing the app and that only anonymous task timings and observations will be recorded. Use IDs P01 through P10 and omit account details from the evidence.
- Start each session in a signed-out browser with the Cooket home page ready. Use the same starting page, ingredient pair, and instructions for all 10 attempts.

## Read this task aloud

> You have chicken and rice at home. Use Cooket to find a recipe that uses those ingredients. Let me know when you can see the results.

Start the stopwatch when the participant can interact with the landing page after hearing the prompt. Include any sign-in time. Stop when a matching recipe is visible or when 60 seconds have elapsed. If sign-in was done beforehand, record that starting condition and report the run as a search-only check.

Observe without pointing out controls, explaining how to enter ingredients, or telling the participant which search mode to choose. If they ask for help, record the question and offer help after the scored attempt.

## Score and record the attempts

Count a pass when the participant reaches at least one matching recipe in 60 seconds or less without help. Record a failure when they time out, need assistance, or reach an error or empty result without recovering within the window. Keep service and login failures in the record and describe what happened. After all 10 attempts, count the passes against the 9-of-10 threshold.

| Session details | Record |
| --- | --- |
| Release commit and URL | |
| Date and device/browser | |
| Catalog state and sign-in starting condition | |

| Participant | Elapsed seconds | Outcome | Observation |
| --- | --- | --- | --- |
| P01 | | | |
| P02 | | | |
| P03 | | | |
| P04 | | | |
| P05 | | | |
| P06 | | | |
| P07 | | | |
| P08 | | | |
| P09 | | | |
| P10 | | | |

## Local rehearsal

Chromium displayed three fixture recipes after submitting chicken and rice on build `2ca4658`. The browser started with a fixture sign-in. The rehearsal confirmed the task and the visible results endpoint. Scored first-time participant attempts remain at 0 of 10.

## Put the evidence in P3

In §4.3, use test ID `QR02-U1` and cite QR-02 and QAS-02 as the oracle. In §4.4, record the release commit, the number of attempts, the number that passed, and any recurring problems. In §5, link QR-02 to UC-01 and the usability evidence. Keep the result pending until the 10 scored attempts are recorded.
