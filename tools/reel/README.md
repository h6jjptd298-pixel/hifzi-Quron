# Daily Qur'an reel → Instagram @nyomiyo.pg

Every day at 20:00 Tashkent time (15:00 UTC) one short reel is posted.

## Steps for each run
1. Take the first item in `queue.json` whose `range` is not yet in `posted.json`.
2. Text: Arabic `text_uthmani` and Uzbek translation (Alouddin Mansur, resource 127) from
   `https://api.quran.com/api/v4/verses/by_key/S:A?fields=text_uthmani&translations=127` (send a User-Agent header).
   Convert the Cyrillic Uzbek to Latin (oʻ, gʻ with U+02BB, sh, ch, ng; drop footnote tags).
   Remove the hizb mark ۞ and waqf marks (ۚ ۖ ۗ ۛ ۘ ۙ) from the on-screen Arabic.
3. Split the passage into 2–6 phrases at natural stops (waqf marks / ayah ends). Each phrase: Arabic + matching
   Uzbek part + 1–2 mood tags from `clips.json` (storm, light, hope, sunrise, sunset, end, clouds, mercy, water, life,
   fog, unseen, nur, snow, peace, majesty, creation, fire, warning, night, signs, flowers, calm, mountains, sea, dawn, rain, sky).
   The picture must follow the meaning (e.g. hardship → storm, mercy → clouds/light, akhirah → sunset, Jahannam → fire).
4. Audio: `https://everyayah.com/data/<folder>/SSSAAA.mp3` for each ayah in the range.
   Length follows the passage (aim 15–60 s; skip a passage if it would be over 75 s).
5. Write spec.json (see the top of `make.py`) and run `python3 -I make.py spec.json OUT`.
   Check `OUT/<slug>_frames.jpg`: text readable, phrase matches picture, no people visible. Fix and rerun if needed;
   if the printed phrase boundaries look wrong, pass `times` from the printed pauses.
6. Host the mp4 temporarily: commit it to `reels/<slug>.mp4` in this repo, push, wait until
   `https://h6jjptd298-pixel.github.io/hifzi-Quron/reels/<slug>.mp4` returns 200.
7. Post with Composio Instagram (account `instagram_swam-facty` = @nyomiyo.pg, ig_user_id 27108868972144188):
   INSTAGRAM_POST_IG_USER_MEDIA (video_url, media_type REELS, share_to_feed true, caption) then
   INSTAGRAM_POST_IG_USER_MEDIA_PUBLISH (max_wait_seconds 240). Caption format: hook line, Arabic ayah(s), Uzbek
   meaning, "📖 <Sura> surasi, N-oyat", "🎙 Qori: <name>", site link h6jjptd298-pixel.github.io/hifzi-Quron, hashtags.
8. Remove `reels/<slug>.mp4`, append the post to `posted.json`, commit and push.
9. If anything fails, do not post a broken video; report what failed.
