# Next milestone: `find-climb`

A third tool that looks a climb up in a route database, so you don't have to
type details that are already known.

## Why

Feedback from a demo: it was surprising to have to give the grade when logging
a climb, since apps like Mountain Project already have that information.

Today `log-send` handles this with "suggest and confirm": if Claude is
confident of a missing detail for a well-known climb, it offers it ("V8 at
Camp 4, Yosemite. Log that?") and logs only after a yes. That works for famous
climbs. For most climbs Claude doesn't reliably know the grade or area, so it
has to ask. A lookup would cover those.

## What it would do

- `find-climb` takes a name and, optionally, an area.
- It returns a short list of candidates: name, grade, area.
- Claude shows the match (or asks which one, if several) and calls `log-send`
  once the user confirms.

The rule from `log-send` stays: nothing is written to the log that the user
hasn't seen.

## Open questions

- **Data source.** To verify before building, since both points are from
  memory:
  - Mountain Project is believed to have shut down its public data API, which
    would leave no sanctioned way to query it. Scraping it would be against
    its terms.
  - OpenBeta is an open climbing database with a public API. Check its
    current API, license and coverage for the areas in this log.
- **Name collisions.** Many climbs share a name. How many candidates to
  return, and how to rank them (by area given, by areas already in the log)?
- **Grades.** A database grade may be in a form the ledger doesn't support
  yet (`5.10+`, `5.10a/b`, `V3-4`), or differ from the grade you'd give it.
  Use the database grade as a suggestion only?
- **Offline and errors.** What Claude should do when the lookup fails: fall
  back to asking.
- **Location naming.** The log stores one free-text location and the crag
  summary groups by that exact text. For now it's kept consistent by hand,
  using the destination name plus state ("Eldorado Canyon, CO",
  "Buttermilks, CA"). Route databases store a hierarchy of nested areas
  instead, and a climb belongs to the smallest one. "Bishop" and "Buttermilks"
  aren't two answers to the same question: Bishop is the parent, and the
  Buttermilks, the Happy Boulders and Owens River Gorge are children. The
  existing log mixes levels ("Rocky Mountain National Park, CO" is a parent
  the size of Bishop). To decide with this milestone:
  - Which level becomes the log's location: the smallest named area, or the
    destination a climber would name?
  - Whether to store the parent areas too, so the crag summary can group by
    either level.
  - How to map existing entries onto database areas without splitting one
    place into two.

## Evals to add with it

- Tool selection: does Claude call `find-climb` when details are missing, and
  skip it when they're all given?
- Clarifying: with several candidates, does Claude ask which one instead of
  picking the first?
- The "well-known climb" cases in `evals/clarifying/` would change: the
  details would come from the lookup instead of Claude's memory.
