# Labels

What is printed on the site's bottles. Each folder is a complete set; the build takes the one named in `CELLR_LABELS`, or `own`.

| Folder       | What                                                                                                              |
| ------------ | ----------------------------------------------------------------------------------------------------------------- |
| `own/`       | CELLR's own designs, the default. They carry the names of the wines, and copy none of the producers' labels       |
| `producers/` | close copies of the producers' own labels. **Not in this public repository** (`.gitignore`): only with permission |

A set holds:

- eleven pictures of a standing bottle, transparent, 504 × 900 or the same shape larger, named as in `src/scripts/wines.js`:
  `corton`, `grange`, `lesclos`, `margaux`, `montrachet`, `perignon`, `petrus`, `romanee`, `sassicaia`, `scharzhof` and `yquem`
  (`.webp`)
- `wines.js`: the three bottles that move (`sassicaia`, `yquem`, `perignon`). Without a `picture`, `studio/bottles.js`
  draws the label from the words, colours and drawing given there.
- `film/`: the moving bottles and the rack as pictures, made by the studio (below). Never edited by hand.

## Filming

The page shows no live 3D: on a computer without a strong graphics card that froze it for seconds. `studio/` is the 3D scene;
it runs only on a developer's computer and films every position the page needs. Film again after a change to a set's
`wines.js`, to `studio/` or to the timeline in `src/scripts/tracks.js`, and commit the new `film/`:

```bash
pnpm --filter @cellr/site film                          # the set `own`, about a minute and a half
CELLR_LABELS=producers pnpm --filter @cellr/site film   # another set
```

It uses Playwright's Chromium (`pnpm --filter @cellr/site exec playwright install chromium`, or `CHROMIUM_PATH` for one that is
there already).

To swap one label for a producer's own after they agree: copy `own/` to a new folder, replace that wine's files, film it, and build with
`CELLR_LABELS` set to the new folder's name.
