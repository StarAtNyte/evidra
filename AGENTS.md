# Repository workflow

Commit and push completed changes after `npm test` passes. Report the pushed commit.

Do not add AI attribution to commits or pull requests: no `Co-Authored-By` trailers and no
"Generated with" lines.

Keep the core small. New behavior needs a test in `tests/` that runs without an LLM (use the
`command` agent with a deterministic script, as `tests/fixtures-mutator.mjs` does).
