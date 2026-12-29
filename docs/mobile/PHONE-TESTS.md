# The ten phone tests: what only a real iPhone can show

One short list per test: what to do, and what should happen. The full scripts, with their set-up and accounts, are in
`apps/mobile-expo/README.md` ("Device test"). Everything here was followed through the code first; what a test on a
computer can prove has one, and is left out here. Nothing below has been run on a phone yet.

Use a non-production environment and test accounts. Do each test once more at the largest text size (iOS Settings ›
Accessibility › Display & Text Size › Larger Text) and once with VoiceOver; once on the smallest and once on the largest
iPhone at hand.

## 1. The first proof (Phase 0)

| Do                                                                       | Should happen                                             |
| ------------------------------------------------------------------------ | --------------------------------------------------------- |
| Scan a label, choose a place under "Where does it go?", **Add 1 bottle** | "Added to your cellar." and one bottle more in the cellar |
| Close the app from the app switcher and restart the iPhone; open the app | Still signed in, the bottle is there                      |
| Leave the app open for over an hour, then pull down on Cellar            | It refreshes without asking you to sign in                |

## 2. Places

| Do                                                               | Should happen                                                    |
| ---------------------------------------------------------------- | ---------------------------------------------------------------- |
| Hold a bottle on the map, drag it, let go on a free spot         | It lifts with a tap in the hand, follows the finger, and settles |
| Scroll and swipe back with a finger that starts on a bottle      | The page scrolls or goes back; no bottle lifts                   |
| Fill a spot on the website, then tap that spot on the phone      | "That spot was just taken…", and the map shows the other bottle  |
| Delete an empty place on the website while the phone has it open | The phone says that it is gone, with a way back to the list      |

## 3. The cellar

| Do                                                                 | Should happen                                                   |
| ------------------------------------------------------------------ | --------------------------------------------------------------- |
| At the largest text: the list, the grid, a wine's page, the filter | Names go on over more lines; nothing overlaps or is cut off     |
| With VoiceOver, open a sheet on a wine's page and close it again   | The reader comes back to the page, near the button you used     |
| Open the same bottle on two phones                                 | One succeeds; the other says that it is no longer in the cellar |
| With VoiceOver, go through **History**                             | Each row reads as one item, your score included                 |

## 4. Home and onboarding

| Do                                                                  | Should happen                                            |
| ------------------------------------------------------------------- | -------------------------------------------------------- |
| At the largest text, scroll Home from top to bottom                 | Every row and card can be read in full, every button hit |
| Airplane mode on, close the app, open it                            | "You're offline", with **To the saved cellar**           |
| Go through onboarding with the keyboard open on the smallest iPhone | The button that goes on can always be reached            |

## 5. Adding a bottle

| Do                                                               | Should happen                                                                            |
| ---------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| Refuse the camera, tap **Open Settings**, allow it, come back    | It films. iOS may close the app when you change this: then open it and the scanner again |
| After a scan, under "Where does it go?", **New place**, make one | A sheet opens and closes; you are back at the same scan with the new place in the picker |
| Scan a wine that is on your wishlist, tap **See your wishlist**  | A cross at the top left (VoiceOver: "Close") brings you back to the scan                 |
| Choose a place, delete that place on the website, then add       | It says that the place is gone; you choose another one and add; the bottle is there once |
| Airplane mode on while the label is being read                   | The photo stays, with trying again and **Fill in the wine myself**                       |
| Close the app from the app switcher halfway through one scan     | The scan is gone (known; only Bulk is kept), and nothing was added                       |

## 6. Several bottles in a row

| Do                                                     | Should happen                                      |
| ------------------------------------------------------ | -------------------------------------------------- |
| Take twenty photos as fast as you can                  | No crash, none lost, read one at a time            |
| Airplane mode on after five photos, off after a minute | They wait, then are read by themselves, none twice |
| Close the app from the app switcher, open it           | It offers to continue the batch                    |

## 7. Profile and account

| Do                                                         | Should happen                                                                             |
| ---------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| **Invite someone** and **Download my data**                | iOS's share sheet opens; cancelling it changes nothing                                    |
| Set a profile photo with the camera, zoom with two fingers | It follows both fingers and shows on Profile                                              |
| Switch the language to Dutch                               | The whole app is Dutch at once, and nothing is cut off                                    |
| Delete a **test** account                                  | The sign-in screen, "Your account has been deleted"; signing in again starts from nothing |

## 8. Wishlist, ratings, taste and Insights

| Do                                                               | Should happen                                                |
| ---------------------------------------------------------------- | ------------------------------------------------------------ |
| With VoiceOver, swipe up and down on the value line in Insights  | It reads the months one by one                               |
| At the largest text: My ratings, the taste profile and its sheet | Names and answers go on over more lines                      |
| Airplane mode on, pull down on each screen                       | What was there stays, with a line that it may be out of date |

## 9. Bringing the old app's cellar over

| Do                                                 | Should happen                                                              |
| -------------------------------------------------- | -------------------------------------------------------------------------- |
| Make a back-up in the old app and find it in Files | The steps on our screen match what iOS shows; write down where they do not |
| Choose a back-up of 140 to 150 MB                  | The app stays open, the spinner turns, **Back** answers                    |
| Airplane mode right after confirming               | "We didn't hear back", and **Look in my cellar** shows what happened       |

## 10. AI consent

| Do                                                              | Should happen                                                                                |
| --------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| First scan of a new account                                     | The whole text can be read by scrolling, with **Allow** and **Not now**; nothing is read yet |
| Tap **Allow**                                                   | The same photo is read, without taking another                                               |
| Profile → **Label reading**, with VoiceOver                     | A cross at the top left, read as "Close", leads back to Profile                              |
| Withdraw with airplane mode on, close the app, open it and scan | It asks again; no photo is sent                                                              |

## Known, and not fixed here

- A place deleted by someone else while a **batch** is being added: the batch keeps sending that bottle to the place that
  is gone. The single scan and adding by hand let you choose another place.
- One scan that is not saved lives only in memory: closing the app loses it. A batch is kept.
- A link to a place that starts the app ends on Home instead of on that place. The app itself sends no such links.
