# 06: Overhead chat

Status: resolved
Blocked by: 02

Spec: `../spec.md`, Stage 1 (Chat).

## What to build

- Press Enter to type, Enter to send, Escape to cancel. WASD types letters while the box is open.
- Speech appears over the speaker's head for a few seconds, longer for longer text, and in a scrolling log.
- The server delivers it to characters within 15 tiles, limits it to 200 characters, and limits how often a player can speak.
- Text is an HTML element over the canvas, always plain text and never markup.

## Done when

- [x] A character 15 tiles away receives speech and one 16 tiles away does not.
- [x] A message containing HTML is displayed literally.
- [x] Empty, overlong and too-frequent messages are rejected by the server.
- [x] The chat box works by keyboard alone, and the log is announced by screen readers.

## Comments

### Built on 2026-12-27

- **[default]** A character may say 4 things in a row, then one every 2 seconds. Anything more is dropped, and only the speaker is told. The limit survives logging in again.
- Empty, overlong or uncleaned text can only come from a tampered client, so it closes that connection.
- Line breaks, invisible controls and characters that reverse text direction are removed.
- Words stay overhead for 4 seconds plus 60 ms per character, at most 3 lines per speaker. The log keeps the last 100 lines.
- The speaker sees their own words when the server sends them back, so they know others heard them.
- The bots now talk every 10 seconds. Load test, 300 bots, one minute each, both at once: 95% of ticks under 4.8 ms spread out and 5.4 ms crowded; passed.
- Known limit: the words of two people standing close together overlap. The log stays readable.
- The log is marked up as a live log (`role="log"`), but no actual screen reader was tried.
