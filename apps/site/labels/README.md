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
- `wines.js`: the three bottles that move in 3D (`sassicaia`, `yquem`, `perignon`). Without a `picture`, `src/scripts/bottles.js`
  draws the label from the words, colours and drawing given there.

To swap one label for a producer's own after they agree: copy `own/` to a new folder, replace that wine's files, and build with
`CELLR_LABELS` set to the new folder's name.
