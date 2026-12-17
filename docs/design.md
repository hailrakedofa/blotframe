# Blotframe design brief

People submitting bug reports, moderators and support teams often need to share a screenshot without sharing a customer's identity, a private URL or a ticket code. The task should take less than a minute on an everyday laptop. The redaction must be part of the output pixels, not a movable layer over an original.

## Acceptance criteria

- Open one local HTML file offline. No installation or account. Start with an original fictional ticket rather than real user data.
- Accept still PNG, JPEG and WebP from the file picker, drop or paste. Ignore pasted text and never fetch URLs.
- Cover details with solid masks and crop without altering the original. Support precise keyboard adjustments and touch input. Retain undo history only for the current image.
- Download a newly encoded PNG with a neutral filename. Allow only essential PNG chunks. Check the downloaded representation for opacity, dimensions and exact mask coverage before offering it.
- Keep a visible human review step. A program cannot know which details the editor missed.
- Verify with an independent decoder, malformed inputs, overlapping rectangles, transparency, orientation, responsive layouts and an offline browser.
