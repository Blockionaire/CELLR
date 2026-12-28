# Opening a bottle: the moment

The first of the app's six approved 3D moments (opening a bottle; the label wrapping round a bottle after a scan; a
bottle sliding into its spot; a wine that becomes ready glowing gold; a farewell at a wine's last bottle; "Your year in
wine"). This one plays when a bottle is marked as opened on a wine's page. The shared parts it brings are meant for the
others: a real 3D bottle with its label (`features/moments/three/bottle.ts`), a small 3D stage
(`features/moments/three/stage.ts`), wine with a level that answers the tilt of the phone (`features/moments/slosh.ts`,
`features/moments/wine-glass.tsx`) and the root layer that plays a moment over any page
(`features/moments/moment-layer.tsx`).

## What happens

1. **Saved first.** "Open it" in the open sheet sends the existing open call, exactly once, through the page's own write
   (open-sheet.tsx, open-many.ts). A failure, or an answer that was lost, stays on the sheet with its reason, as before;
   nothing plays. The moment starts only once the page has the bottles that were opened, so Undo is exactly what it was:
   the same pill with the same Undo, which waits behind the moment as it waits behind a sheet (`ui/covers.ts`) and comes
   when the moment, and the tasting sheet after it, are gone.
2. **The bottle comes forward** (0 to 0.45 s). The sheet goes down, the page fades to its canvas and the bottle rises out of the page in 3D, upright,
   in its own shape and glass (`rack3d.shapeOf`: Bordeaux, Burgundy, Champagne or Port), turning a little, with its label
   photo where the household has one and otherwise the drawn label in the wine's colour (a photo that comes while the
   bottle is there is put on then). Behind it a faint glow in the wine's own colour, which grows as the glass fills.
3. **The cork.** The person pulls the cork up with a finger. It resists: it follows the finger less and less
   (`corkTravel`), with a fine tick every step, and at the top it pops, with a firmer tap of the hand. A tap on the
   bottle does it too, and so does waiting: after 1.1 s it comes out by itself. A screw cap is not known to the app, so
   every bottle has a cork.
   - **Sparkling:** the cork flies off in an arc, turning, and foam rises over the rim of the glass that follows, with fine
     bubbles going up through the wine.
4. **The glass** (from the pop, 0.9 s). The bottle steps back and fades, and CELLR's own glass (the logo's drawing, the
   splash screen's outline and its inside) fills with wine in that wine's colour: red, white, rosé, orange, dessert,
   fortified or sparkling (`rack3d.LIQUID`). The wine's surface stays level as the phone tilts, with a little weight
   behind it: it lags, overshoots once and comes to rest (`slosh.ts`, a damped spring on the tilt the accelerometer
   reads; nothing moves when the phone is still).
5. **Into the rating** (0.35 s). When the person has not rated in the open sheet already, the full glass sinks towards
   the bottom of the screen as the tasting sheet comes up from there, with its own filling bottle (#366): one movement.
   With stars already given, the glass fades and the pill says so.

About 3 seconds from the sheet going down to the tasting sheet with a finger on the cork, under 4 when it is left
alone. **Always skippable**: "Skip" at the top, or a tap anywhere once the cork is out, ends it at once and goes on to
what comes next (the tasting sheet, when it would have come). The app going to the background ends it too, then
without the tasting sheet. A newer moment puts an older one aside.

## Opening several in a row

- One moment for one run of the sheet, however many bottles it opened ("3 bottles of …" above the bottle).
- **The short version**: within 10 minutes of the last moment, the next one is about 1.5 s. The bottle is already there,
  the cork comes out by itself after a beat, the glass fills quickly, and it goes on. Opening a bottle for a dinner and
  a second one later in the evening never becomes a wait.

## Reduce Motion, VoiceOver, no 3D

- **Reduce Motion:** a still picture, faded in and out: the full glass in the wine's colour, in the wine's light, under
  "(the wine): opened. Enjoy!". Nothing moves, nothing follows the tilt. About 1.4 s, or Skip.
- **VoiceOver:** no gesture is needed. The cork comes out by itself, and VoiceOver says what happened ("Opened: the
  wine's name. Enjoy!"). "Skip" is the first thing it reads; the bottle and the glass are hidden from it.
- **No 3D** (the graphics cannot start, or a frame fails): the same moment with the app's drawn bottle
  (`BottlePortrait`) in place of the 3D one. Never an error message: it is decoration, and the bottle is saved already.

## Cost on the phone

- 60 frames a second only while something moves; the 3D view draws through the 3D cellar's own draw loop, which stops
  when nothing moves.
- The 3D view is as large as the bottle, not the screen; the bottle is about 3,000 triangles.
- Nothing is downloaded for it: the bottle is made from the app's own shapes, the glass is the splash screen's picture.
  The label photo is the one the page already shows, fetched only when the household has one, and dropped when it is
  not there in time.
- Nothing is kept afterwards: the GL context, its textures and geometry, the label file, the tilt listener and every
  timer go when the moment ends. The tilt is the accelerometer alone (`expo-sensors`), which iOS gives without asking:
  no permission, and nothing of it leaves the phone.
- **No sound.** A sound that follows the silent switch needs an audio module the app does not have; the haptics carry
  the pop instead. Left out on purpose.

## What it does not change

The open call, its retry and its "opened already" reading, the Undo of each bottle and of the rating saved with it, the
take-out half of the sheet, and the page's Notices: all as before. The pill only waits until the moment is over.
