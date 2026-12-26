# Changelog

Everything in this repo carries the same version and moves together — the four
workspaces, the browser extension, and the six shipped packages. They are one
app released as one thing. See **Versions** in `CLAUDE.md` for why, and for the
files `npm version` does not touch.

## 0.6.6

**A manga library you can arrange, trips that plan the journey, and blueprints that can read the screen.** Manga gets a Home of stacked shelves, a filter, shelves that fill themselves and display cases, and a chapter menu for marking one unread or deleting a wrong copy. Trips plan how to get there by car, on foot, by public transport or by air. Blueprints can take pictures of a window, read what it says and work with the words. The app no longer freezes for a few seconds every half hour, opens much faster on a phone after an update, and can be restarted from Settings. Also new: a guide for linking with a friend's server, hidden shelves kept out of what you share, and an experimental download for Linux.

- **Manga: a linked server no longer sees series on your hidden shelves**, in your Local collection or your chapter catalogue. **Series on hidden shelves**, under *My Local collection* on More → Sharing, puts them back.
- **Manga: ratings you share leave out hidden shelves**, with friends on this PC and linked servers alike. They used to be included. **Ratings from hidden shelves** puts them back: it appears under *My ratings* on More → Sharing, and on Downloads → Local collection and ratings, once you share your ratings with somebody.
- **A new install opens on setup.** It asks what you want the app for, about notifications, and whether the PC app may notice which window is in front and which games run, and notices none of that until you say. Only a friend's copy used to be asked. An install you already have is not changed.
- **The app no longer freezes for a few seconds every half hour.** With a large manga library, the check for new chapters held up everything else, up to six seconds at a time: popups, hotkeys and pages all waited.
- **A window with a very long title no longer loses what the PC reported** about what you are doing.
- **Manga: filters, and shelves that fill themselves.** The Library has a **Filter** button: chapters in total or left to read, not started or caught up, when you last read it, tags to include or leave out, status, title, upload schedule and usual upload day, when its newest chapter came out, which sources, whether its source is working, the Local collection, your rating (or having none), favorites, being on other shelves or not, and when you added it. Match all of them or any. **Save as a shelf** keeps them as a shelf that series join and leave by themselves (marked ✦), which can be hidden, notify and be asked about by other shelves like any shelf.
- **Manga has a Home**, laid out like Steam's library: your shelves stacked on one screen. It is first in the Library's row of shelves, before Everything. New chapters and Recently read are grouped by when (Today, Yesterday, This week…), with a **Continue** button on what you read last; Favorites, any of your shelves and Everything each have their own *Sort by*, with what they are sorted by on the covers. Rows scroll sideways or open as a grid, fold away, and are added, taken off and dragged into order under *Add or arrange shelves*.
- **Manga: More → Shelves**, a tab for shelves, opened by the **+** after them in the Library. Pick what kind of shelf first and the rest opens: one you fill by hand, one that fills itself, or a display case. Any shelf's filters are changed in place, with the covers they find shown as you go.
- **Manga: display cases** (marked ❖), a kind of shelf in an order of your own: choose the series and drag their covers into place. The Library and the Dashboard card show it in that order, whatever they are sorted by.
- **Manga: the Dashboard's My shelf card can show one shelf**, picked on More → Shelves under *On the Dashboard*, where that card's settings now are.
- **Manga: the Library sorts by Updates most often and Most chapters**, and any order can be reversed. *Last updated* now goes by the date your source gives, so it orders nearly every series instead of only those that had updated since you followed them.
- **The app opens much faster on a phone after an update.** Its files are now sent compressed, a quarter of the size (about 520KB in all instead of 2MB). An update renames every file, so a phone over Tailscale downloaded them all again uncompressed, which took one friend's phone about a minute and a half, freezing if a tab was changed meanwhile.
- **An app left open across an update picks up the new version when you come back to it**, instead of loading slowly or freezing on each screen until it is closed fully. Seen on Android after 0.6.5.
- **Bug reports say what was updated from.** The server now notes each version it starts as, and a bug report's diagnostics list the last few with the day each began (`Updates: 0.6.5 (Dec 4, 2026) → 0.6.6 (…)`). It starts counting from this version.
- **Manga: the Local collection's chapter list has dates.** A series read from the Local collection listed its chapters with no date. Each row now says when the chapter came out and when it was kept, short enough for a phone (`rel Nov 30 · add Dec 2 · read`), in place of where it was read and that it is in the collection, which every row there is. Chapters kept before this get their release date at the next new-chapter check.
- **Manga: a kept series follows its new source.** A series read from the Local collection went on looking for new chapters on the source it was kept from, even after it was switched to another: Ultimate Shut-in was kept from MangaFire, switched to MangaFox when MangaFire stopped answering, and listed 107 chapters while everything else said 109. The Local collection now asks the source the series is linked to; what is already kept stays as it is.
- **Manga: an every-language source lists and counts only your languages.** MangaDex (ALL) serves every translation of every chapter from one listing, so its copy of a series counted and offered them all: Eleceed read 430 chapters there, of which 103 are in English. A chapter in a language you have not chosen (the languages on the source card) is now left out of its chapter list, its count in Browse and Source management, and new-chapter checks. A chapter that does not say its language is kept.
- **Manga: no more dark bar down the right of the pages on a phone.** At the end of a chapter followed by point chapters (24.1, 24.2…), the row of buttons there ("‹ Chapters", "Finished — next chapter", "Finished — skip to 25") was wider than a phone's screen, so the whole page could be pushed sideways a little, leaving a bar on the right. Next and the skip now stack on a narrow screen, and the reader can no longer be pushed sideways by anything in it.
- **Shuffle: Play only adds to the queue while music is on.** The song playing carries on untouched and the shuffle starts when it ends; it used to restart the song where it was, which you could hear.
- **Manga: More → Sharing walks through linking with a friend's own server**, a step at a time: putting your server on Tailscale, sharing your PCs with each other in Tailscale, and which of you makes the code and which pastes it. Each linked server then shows two checks that tick by themselves, *your server can reach theirs* and *their server can reach yours*, says which side still has to share its PC when one does not, and has a switch for each thing you share. **Read their Local collection** opens it in Browse. Settings → People shows the same card, compact.
- **Manga: Browse remembers a linked server** as where to browse from, as it does a source.
- **Manga: sharing ratings with a linked server** is a switch on Downloads → Local collection and ratings too, one per linked server, the same switch as on More → Sharing. It was a greyed-out "coming".
- **A link code opened in a browser says what it is** instead of showing a sign-in screen, and that the page opening at all means Tailscale reaches their PC.
- **Blue Everything for Linux (experimental: not yet tried on a real Linux machine)**, for a Steam Frame, a Steam Deck or any x64 or arm64 Linux (`BlueEverything-Linux-<version>.tar.gz`): the agent, signed in with a code like the Windows desktop app. It notices the games you play there (anything running from a Steam library, Proton games by their own names), so reminders wait for the end of a match, and shows them as desktop notifications. `sh blue-everything.sh` fetches its own Node once (checked against nodejs.org), signs in, and `autostart on` keeps it running in game mode too. Voice, the tray icon and blueprints' key presses are Windows-only for now.
- **Trips: getting around, Google Maps' way.** Plan a journey on a trip by car, on foot, by public transport, or park and ride, leaving at or arriving by a time, and compare the ways fastest first or cheapest first: fuel from prices you set, fares where the operator publishes them, walking free. A drive shows the gas stations or chargers along it (with the longest stretch without one) and parking near the destination, unless the destination is somebody's home. Pick a way and it is drawn on the map, with an optional *Leave for …* reminder.
- **Trips: stops, a way back, and flights as a way to travel.** A journey can stop anywhere on the way, each stretch with its own ways to pick from, and times run on from one stretch to the next. Tick *Return trip* to plan the way back too. Flights are ticked beside drive, public transport and walk: a road trip shows none, and a journey that flies shows its flight between the ground on either side, timed by it and in that airport's time. No time is needed: *Any time* looks it up as leaving now. Journeys are looked up in the background, so a slow map server no longer holds the form.
- **Trips: journeys are found in seconds, not minutes.** Gas stations, chargers, parking and airport terminals now come from OpenStreetMap's own search instead of a map-data server that had slowed to half a minute a question; a journey with its way back went from four and a half minutes to under ten seconds. A journey still being looked up no longer says "No way found".
- **Trips: every trip on one map.** The Trips screen shows all of them at once, each in its own color (the dot beside its name in the list), past ones fainter; tap a line or a dot to see whose it is and open it. Adding a trip asks only for its name: its days are set on its page or come from its flights. The Trips screen has three tabs now: **Trips** (the map, adding one, the list), **Notifications** (check-in, leaving for the airport, delay alerts) and **Settings** (the flight status key and what driving costs).
- **Manga: a chapter starts below the reader's top bar** in scroll mode, so the bar (and the blurred band newer iPhones draw across the top of a Home Screen app) covers none of its first page. Scrolled down, the bar goes over the pages as before. In pages mode, a short first page (a two-page spread on a phone held upright) now comes to the middle of the screen like every other page, instead of sitting at the top.
- **Fixed: an optional date could not be emptied on an iPhone**, whose date wheel has no "none" (its Reset only goes back to the day already set). A trip's days and a flight's landing day now have a *✕ No date* (or *Same day*) button beside them.
- **Fixed: a name beside a dropdown could be squeezed to a letter a line** on a phone (a trip's places showed "N o b H i l l"). Dropdowns in a row are now as wide as their choices, and a row's main text always keeps room for a few words, everywhere in the app.
- **Trips: the map is interactive.** Tap it to pick a spot and add it as a place or start or end a journey there; switch gas stations, chargers and parking on and off; open one for what it has and add it to your places; and make the map bigger.
- **Settings → Devices offers Blue Everything Desktop or Blue Everything for Linux only where it fits**: on a Windows or Linux machine that does not already run this version (an older one is offered the update), and never on a phone, a Mac or the PC running the server. It has its own card under This device. Either downloads from your server, which fetches it from the release once and checks it first.
- **Reminders follow you between devices.** The server used to take whichever agent reported last as what you were doing, so a PC and a headset would have taken turns. It now combines them: a game on either holds reminders, a reminder shows on every device you are at, and the phone is only buzzed when none of them has you.
- **Blueprints can take, compare and show pictures of a window.** *Take a picture* keeps one under a name; *Keep the difference* gathers only what differs between two; *Do pictures differ?* goes one way or the other by how much; *Show a picture* draws one over the window with clicks going straight through, or in a box you can drag anywhere and resize, which stays on top of the game and comes back where you left it (*Show the box on my PC* puts it up so you can place it before you play); *Forget a picture* takes it away. Put together, they can keep the cards you have turned over showing in a matching game, or wait for something to change on the screen. Windows only; the pictures stay in the PC's memory and are never saved or sent.
- **Blueprints can read the text in a window, and work with lists.** *Read text* turns what a game or any window says into a list: each word, line or single letter (like the tiles on a rack), with where it is and what color it is written in. New boxes work on lists: *Make a list*, *Filter a list* (by text, color, place or size), *Sort a list*, *Get one from a list*, *List to words*, *For each in a list*, *How many in a list* and *Is it in a list?* Every list shows at the side of the Blueprints screen with what is in it. It uses Windows' own text reader, so nothing is downloaded or sent anywhere, and lists are forgotten when the app closes.
- **Blueprints can find words from letters, and write on the screen.** *Find words* lists every word some letters can make, out of a word list on your PC (a .txt, or the .json a game keeps its words in), best first by length or by anything the file says about each word, such as `{damage} / {attack_interval}`; a ? is a blank. What the file says comes along as details to filter, sort and show. *Write a picture* turns words into a picture with headings and lined-up columns, which *Show a picture* puts in a box over a game, sharp at any size. It can have a title bar, two rows of buttons and more in the corner, like a window's ✕, which *When I press a button in a box* hears without taking the game out of focus. *List to words* can write each one its own way.
- **Blueprints can say which letters to keep in a word game.** *Best letters to keep* takes the letters you have and a word list, deals thousands of hands for each way to keep some and swap the rest, and lists the ways whose best word comes out best on average, with how often that beats what you have now. How often each letter comes can be typed in (Scrabble's otherwise), and so can a game's way of evening out vowels. *Stop my other runs* ends anything else a blueprint is still doing, so only the latest press counts.
- **Read text can keep to one background color.** *What is behind it* on *Read text* reads only what is written on a color you pick, give or take a little, like the beige of letter tiles, so nothing in the scene around them is taken for writing, and a busy screen reads several times faster. Each thing read also says the color behind it, which *Filter a list* can go by.
- **Blueprints can work out how to use every letter.** *Use up the letters* takes the letters you have and a word list and says which words to spell so that none are left over, with other ways to do it, or the closest there is when nothing uses them all. *Best letters to keep* can aim for that too: which to keep so that every letter can most often be used after a swap.
- **Blueprints can tell which words go together.** *Words that go together* takes two lists and says which of one go with which of the other by what they mean, like "savory" with "soup", with how near they are and, if you like, only pairs that can both be spelled from your letters. It reads a file of word meanings on your PC: the usual text kind, or one a Unity game keeps inside its own files.
- **Blueprints know a word's first and last letter**, as `{first_letter}` and `{last_letter}`, to filter by. *Filter a list* and *Is it in a list?* can ask whether something is in capitals.
- **Blueprints are easier to read and change.** A text box no longer lists every `{word}` it can use under it: a `{ }` button beside it, or typing `{`, opens the words to pick from, found by typing, and puts one where the cursor is. Hints are two lines until the box is being typed in. A table grows to fit what is in it. A box can be folded to its head and one line saying what is in it (▾ on its head, or the right-click menu, which also folds or opens every box). And the line above the board says each kind of "When" once ("when I press a button in a box (11 of them)") instead of once per box.
- **"Part of it" is drawn, not typed.** The boxes that look at part of a window show the part in a little frame, to draw again by dragging or move by dragging it, with the four percentages in one row under it to type exactly. **Draw it on my PC** puts a dimmed sheet over the game's window to drag out the part on the real thing; a right click gives up. A game in exclusive fullscreen cannot have anything drawn over it, which is what the frame and the numbers are for. Percentages now go to a tenth.
- **Find a box, and frames.** *Find a box* above a blueprint (or Ctrl+F) finds boxes by name or by anything typed in them, and says which field and which frame each is in; Enter goes to it, and again to the next. A **frame** is a labeled box behind some boxes to group them ("quests", "full clear"): right-click boxes and *Put them in a frame*, or ▭ Frame. Drag it by its name to move it with what is in it, by its corner to resize it, press its name twice to rename it, and pick it a color. Its name stays readable when zoomed out, and Find finds it.
- **A long blueprint is not taken for a loop.** A run going through more than 50 boxes in a row with no pause was stopped as "a loop with no wait", even going straight through. The limit is now 400, as many boxes as a blueprint can hold, so only a real loop is stopped.
- **Best letters to keep is quicker**, about half the time it took, and an answer for the same letters asked again (a filter or refresh) is at once. A loop that goes round again after a Repeat or For each has finished is no longer warned about as one inside itself.
- **Words of a shape** on Find words and Best letters to keep: `?` for any one letter, `*` for any number, `[aeiou]` for one of those, with `{item_fill}` saying what went in the spaces. With a shape, Find words needs no letters. *Only words starting with* takes several, with commas.
- **The sheet for drawing part of a window said "Right click to give …"**; it has room for "give up" now.
- **Blueprints know how a word is spelled.** Any list can be sorted or filtered by its vowels, its consonants, how many of a letter it has (`{letter_e}`), the most times one letter repeats, how many letters it has twice, whether it starts and ends with the same letter, and whether it is a palindrome. A filter can ask for a word exactly (`text == banana`).
- **Look it up takes patterns.** In its table, `*` stands for any words and `#` for any number, and `$1` in the answer is what the first of them was, capitals as they were, so `use # *s: {letter_$2}` turns "USE 3 Es" into `{letter_E}`. The first line that fits is used.
- **Find words can keep only the words also in another list**, with the first list's details still on them: the swear words in a game's file, say.
- **Read text can look for several colors at once**, for tiles that come in more than one (*Or any of these*, beside the color it keeps to).
- **Find words and Best letters to keep can be told what to start with and use**: *Only words starting with* and *and with these letters in them*. *Only with all of these* keeps to words with every detail you list, like `slow`, `{range} > 4` or `kind = tower`.
- **Buttons on a picture can do more in Blueprints.** *Write a picture* has a third row of buttons, can light several at once by name, and can put a ▼ on one, and *When I press a button in a box* can listen for right clicks. Two new boxes go with them: *Put in or take out* ticks something in a list and unticks it, and *Look it up* swaps words for what a table you type says about them. *Filter a list* and *Is it in a list?* can also ask whether a text *is one of* several.
- **A sum can say what to use when something is not there**: `{splash|0}` is the splash, or 0 for a word with none. And *Find words* always says the details it sorted by, ordinary or not, and adds up a detail the file gives a word twice.
- **Fixed: a journey to the airport could silence the "Leave for the airport" reminder** before a way to get there had been found, so nothing reminded you. The flight's own reminder now stays until the journey has one.
- **Blueprints: the picture you share is readable.** A big blueprint's title and the line saying how to open it are drawn at a size you can read, the picture is larger, and a wire that loops out past the boxes is no longer cut off at the edge.
- **Blueprints: sharing warns when a box names a file or folder on this PC**, since what you share would say where it is.
- **Fixed: a long For each, or a pattern full of `*`, could freeze the whole app** until it finished. The app keeps answering now, and Stop works on it.
- **Security**: a shared blueprint picture made to unpack into something enormous is refused, and several of the app's own libraries were updated to fixed versions.
- **Restart the app from Settings → General**, at the bottom, on your phone as well as the PC. It says how long the app has been running and tells you when it is back, or that it did not restart.
- **Restart from the tray icon always restarts.** Clicked soon after opening the app from the same icon, it took the icon away and restarted nothing. If a restart or stop ever does fail, the icon now comes back after half a minute.
- **A screen newer than the app on the PC says to restart it**, instead of "no such endpoint".
- **Each chapter has its own ⋯**: mark it unread or read, delete the downloaded copy, or delete it from the Local collection. A wrong chapter you delete is not saved again from the same source, and is saved from the new one once you switch. If the source has taken it down, it leaves the list altogether, and new chapters are announced from the real newest one.
- **Endless keeps your place when the next chapter joins on.** With the page size
  on *Fixed* or *Screen*, the chapter you were finishing changed width at that
  moment and what you were reading jumped.
- **Zooming in stays where you zoomed.** In the manga reader's pages mode every touch pulled a zoomed page back to its left edge, and on any screen a drag near the left side brought the menu out.
- **The menu scrolls** when it is taller than the window, so Settings can always be reached.

## 0.6.5

**Notifications you can count and switch off, a manga reader that stays the size you set, and manga fixes.** Settings → Notifications now lists every kind of notification the app sends, how many each sent this week, and a switch for each, and the noisiest one ("more chapters elsewhere") is down to one a day. The reader can size its pages against the whole screen or a fixed number of pixels, so they stop shrinking when the window does. Library covers are sharp on the PC. Chapters a source sends shuffled are caught, with fewer false alarms and a way to stop checking a series. Also new: Source management, a blocks view for code, and the choice of whether the PC app may notice what you are doing.

- **Notifications: every kind, counted, with a switch.** Settings → Notifications → *What notifies you* lists tasks, habits, events, flight changes, the Spotify fix, new chapters, more chapters elsewhere and anything else, grouped, with how many each sent in the last seven days and a switch. A kind switched off sends nothing and clears what of it was waiting. Where a part of the app already had its own switch, this is the same switch, so the two always agree; Manga → More → Notifications shows manga's two exactly as Settings does.
- **Manga: "more chapters elsewhere" is at most one a day**, naming the series when there is one and counting them when there are more. It was up to three at a time, every half hour, and was nearly every notification sent.
- **Manga: new installs start with new chapters on for favorites only, and more chapters elsewhere off.** Installs that already chose keep their choice.
- **Manga: the reader's size can follow the screen, or a fixed size.** In the reader's gear, under the size slider: **Window** (as before), **Screen** (a share of your whole monitor, so the pages stay one size however you resize the window or zoom the browser) or **Fixed** (a number of pixels). Pages never grow past what the window holds. Per device, Window by default.
- **Manga: covers on the Library are sharp.** Each tile is sent a cover made at its own size by the PC, instead of a cover up to seven times too big that the browser shrank roughly. They are smaller to send, too.
- **Manga: the More tab is in four sections**: Follow, Notifications, Reading and Sources, in place of one long page of eleven cards. It remembers the one you were on.
- **Manga: chapters sent shuffled are caught.** A source began sending some chapters with their pages in a fixed shuffled order, and one picture saying "read it on our site" in place of a chapter. The reader now says so and offers another source; the Local collection refuses to keep them and fetches them elsewhere.
- **Manga: fewer false "pages out of order" warnings**, after printed manga were flagged on a single chance match, and a **Don't check this series** button on the warning for any that remain (the gear's More has *Check it again*).
- **Manga: Source management.** A series' ⋯ → Other sources is now where you choose what to read from first, the Local collection or the site, and a series kept whole switches to the Local collection by itself. **Find sources to install** suggests extensions likely to have a series, with the reasons.
- **Manga: a kept chapter cut short can be replaced.** The reader's gear has *Cut short or broken? Replace it in the Local collection*; the PC looks for a fuller copy on your sources and linked servers and keeps the old one until it has one.
- **Manga: covers are kept on the PC**, so the Library and the Local collection open with their pictures at once, without waking anything.
- **Manga: drag with the mouse to scroll** on the Library, Browse, chapter lists and the other manga screens, as the reader already did; a press on text still selects it.
- **Manga: Downloads → Remove all read** clears every saved chapter you have finished on this device, after saying how many and how much space.
- **Manga: a chapter count still being checked is never shown as the answer.**
- **Being watched is your choice.** Setup now asks everyone whether the PC app may notice which window is in front and which games run, and Settings → Notifications → *What it notices* changes it. Off, it reads only whether you are at the PC, and keeps no window or game names.
- **Code: a blocks view.** An open `.ts`, `.tsx` or `.js` file can be shown as Scratch-style blocks, read from the code without changing a character of it.
- **Buttons that take a moment say so**, pulsing while what they started finishes.
- **Security: fastify 5.12.8**, for a medium advisory (a crash through a setting this app does not use), and vite 6.4.6.

## 0.6.4

**Linked servers, chapters on other sources, and This week on the Dashboard.** A friend who runs their own Blue Everything can now link it with yours over Tailscale, to read and copy each other's Local collection and share chapter counts and, if you choose, ratings. Manga keeps its own catalogue of which sources carry your series and how many chapters each has, checking by itself in the background and telling you when another source is ahead. The calendar's Dashboard card is now the week ahead, with Canvas assignments on it. Also new: a Feedback screen, menu folders that can start open or folded, and security fixes from GitHub's code scanning.

- **Linked servers: share manga with a friend who runs their own Blue Everything.** Settings → People → Linked servers. One of you makes a link code, the other pastes it into their own server, and the two are linked. Each of you then chooses what you share: your Local collection to read, copying from it, the chapter catalogue, and ratings (off unless you choose). A linked friend's collection shows in Manga → Browse as one more place to browse from, opens in the ordinary reader, and **Copy to my Local collection** keeps a copy on your PC that reads when theirs is off. Their chapter counts fill in yours, so neither of you asks the sites twice, and their ratings show on a series' page. It only works over Tailscale (each of you shares your machine with the other's tailnet; nothing is opened to the internet), the other server's key reaches only what servers share and never your tasks, notes, vault or settings, and either of you can unlink at any time.
- **Manga: chapters on other sources.** The app now keeps its own list of which sources carry each of your series and how many chapters each copy has, built from what Suwayomi already had and from everything it fetches anyway. It checks by itself in the background (Manga → More → *Check my library by itself*, on), and *Check now* starts it at once. It searches every installed source in your languages for every series (slowly, a few seconds between requests to each site, so the first time takes most of a day; it can be stopped and carries on later, and a site that refuses is left alone for a while rather than asked again), and sources whose whole catalogue has been read are no longer searched, only checked daily for what is new. You get a reminder when another source has more chapters than yours, and Other sources now opens instantly on the counts already known while it asks the sites.
- **Menu folders: choose how each starts, and keep things showing while folded.** Settings → General has one card, *Folders and sections in the menu*, in place of two: each folder with its screens and their sections. A folder can start open or folded each time the app opens, and anything in it can be set to *Show when folded*, so it stays under the heading either way. Folders you had left open stay starting open.
- **The Dashboard's old "Coming up" section** is off your Dashboard now that *This week* covers it; it is still offered in Settings → Dashboard.
- **This week, on the Dashboard, with Canvas on the calendar.** The calendar's Dashboard card is now the next seven days, with three looks to pick from on the card: **Week** (a column per day, a row per day on a phone), **Grid** (by the hour, with all-day events and tasks due in rows above, every name readable), and **Today** (today in full, a line for each day after). Tasks with a due date, Canvas assignments among them, now show on the calendar and the card in amber: tick one off there, or open the assignment on Canvas. Calendars → *Tasks on the calendar* chooses every task with a due date, only those from Canvas, or none. The card's ⚙ sets how many weeks Week and Grid show (1 to 4) and which day starts them: today, yesterday, Saturday, Sunday (the default) or Monday.
- **Security: fixes from GitHub's code scanning.** Notes with deliberately awkward text (thousands of unclosed `[[`, backticks or `**`) could take seconds to read, on the server as well, and now take a fraction of one. A friend's copy's name is checked wherever a path is made from it, the device hand-off code is drawn evenly, and a few spots that turn HTML into text were tightened. Paths built from a request are held inside their folder, Restart, Update and the configuration switch no longer put any path into a shell command, the vault and saved service keys can never be kept on the device or queued offline, and the League client's certificate is now checked against Riot's own authority instead of not at all.
- **Feedback**, in the menu above Settings: a bug, a feature request or anything else, sent as a GitHub issue or an email to blueeverythingapp@gmail.com. The app sends nothing itself: GitHub's new-issue page or your mail app opens with it filled in, to read over and send. A bug report can include diagnostic info (the version, the kind of device, the screen you were on and the last errors this device saw, with addresses, ids and names taken out), and **See exactly what's included** shows the very text.

## 0.6.3

**A new Calendar package, and manga fixes.** Calendar is a new package: your own events, linked Google, Outlook or Apple calendars, `.ics` imports, and a reminder before each event that waits for a good moment like any other. In manga, a chapter no longer shows the pages of the one beside it when a source posts a chapter late, and the app now notices that by itself and offers **Fetch this chapter again** when it does not; a source you switched to mid-chapter can be kept with one tap; and Browse can show only series with the tags you pick. Blueprints can be limited to a game, both for the hotkeys that start them and the keys they press.

- **Manga: a chapter no longer shows the chapter before it after a source posts one late.** Suwayomi names chapters in page addresses by their place in the list, and S-Class Hunter Heals with Monsters' chapter 59 arriving after 60 and 61 shifted that place, so 59 and 60 showed the same pages. Pages are now found by their chapter, and fetched by the chapter's place as it is now. Two chapters with the same pages are noticed by themselves, in the Local collection, the reading cache and on the device, and fetched again; the reader's gear → More has **Fetch this chapter again** for when that does not notice.
- **Manga: keep a source you switched to mid-chapter.** After reading a chapter from another source, a *Reading from … · keep it?* button sits under the reader's top bar. It opens a small "Is this correct?" card that leaves the pages in view, so you can scroll and check them first: **Confirm source** follows the series there from now on, **Check a different source** lists the other copies of the chapter, and **Go back** returns to the source you follow.
- **Manga: test series, on the PC that runs the app only.** Manga → More → Test series adds Test A and Test B to your Library: made-up series on made-up sources for trying the screens. Test A always works; Test B fails the way you pick (pages that will not load, a source that does not answer, or a series taken down), so the app's own ways round a failing source lead you to Test A. Remove takes both out again.
- **Manga: Browse can show only series with tags you pick**, in Popular and Recently released. In the tag filter, tap a tag once to hide series with it (red), again to show only series with it (blue), and again to clear it. With several blue, choose all of them or any of them. Per device, like the hidden tags.
- **Blueprints: a blueprint started by a switch shows as idle while nothing can flip that switch yet**, such as a hotkey that only works in Warframe, and as disabled when nothing flips it at all. It showed as on.
- **Blueprints: "Only into" on Press keys**: whatever is in front, a game, or a game you pick. With the game not in front, the press is skipped and the blueprint carries on, so a loop started in a game no longer types into other windows when you alt-tab out.
- **Blueprints: "Only when" on the hotkey box**: anywhere, while a game is in front, or while a game you pick is in front. A press counts only with that game in front at the moment you press. A hotkey set to a game before now works this way too, where it used to count whenever the game was open.
- **Saving is safer in a OneDrive folder.** Every file the app keeps (the manga library, your reading places, trips, the calendar, blueprints, settings files) is now written the one careful way: whole or not at all, and tried again for a few seconds when OneDrive or a virus scanner is holding the file. Before, only three of about twenty places retried, so a save could fail with "EPERM" at a bad moment.
- **Housekeeping, with nothing meant to look or behave differently.** Code nothing used was removed, the checks now refuse unused code, the Connections package's server routes are split into small files by subject, and the longest screens' code is marked out in numbered parts so it is easier to find your way round.
- **Calendar**, a new package. Make and edit your own events (repeating ones too: change just one, this and later ones, or all of them), see Google, Outlook or Apple calendars beside them by pasting the calendar's private iCal link, and import `.ics` files. A reminder before each event comes through like every other reminder: it waits for a good moment and holds back during a game, until a few minutes before the event. You are asked once whether you want them (yes by default), and when to be reminded can be set for each event. "Coming up" can go on the Dashboard.

## 0.6.2

**A fix for 0.6.1.** Two things in 0.6.1 needed fixing straight away: reading in **Endless** (infinite scroll) could slow down and crash on an iPhone as the next chapter opened, and **pages mode** pulled the screen onto a page far too strongly, snapping it back and fighting the finger. Endless now lets go of pictures far from the screen and no longer reloads the screens hidden behind the reader; pages mode drops the snapping for a scroll that comes to rest on a page by itself, and nothing moves the page while your finger is on it. The rest is smaller fixes found along the way.

- **Blueprints: a Notification shows straight away, even in a game.** Its "When" choice (at the next good break, whenever it can) is gone: one set to wait was held until the game closed, which is the nudge system's way and not this box's. Notifications saved with a choice now show at once.
- **Blueprints: "When a switch turns on or off"**, a new When box. Followed by a Repeat set to go until stopped, it does something every few seconds while a switch is on, and stops the moment the switch is turned off, with nothing running while it is off. It works from the same blueprint that flips the switch.
- **Manga: reading in Endless on an iPhone should no longer crash as the next chapter opens.** Each finished chapter made every screen hidden behind the reader reload, the whole library included, at the moment the next chapter was loading. Those screens now wait until you close the reader. Pages far from the screen also let go of their pictures sooner, and the next chapter no longer draws the previous chapter's pages a second time for an instant as it opens.
- **Manga: the page you are reading stays put when something above it loads**, on an iPhone too, where a picture or a chapter changing above the screen used to throw you forwards.
- **Manga: in Endless, the chapters you have read stay above you**, so you can scroll back up through them. One far from the screen lets go of its pictures and keeps its space, and gets them back as you scroll near it. The chapter number at the top is the chapter you are in, including when you scroll back up into one. The next chapter is fetched onto your device from halfway through the one you are reading, not before. Next and Previous move between the chapters on screen: Next goes down to the next chapter, keeping the ones above, and from a chapter you scrolled back up to it goes to the one after. **Refresh** in the reader's settings (where Reset was) lets go of the chapters above, keeping your place.
- **Manga: Next in pages mode opens the next chapter on its first page**, where it could land near the end.
- **Manga: pages mode counts a chapter as read near its end**, as scroll mode does (the last couple of pages, within the last tenth), where only the very last page counted.
- **Manga: in pages mode, tapping a page in the bottom bar goes to it**, and the page count says the page in the middle of the screen, where it could be one behind.
- **Manga: a webtoon tagged "Manga" now opens as a scroll when the reader picks the mode by itself.** The "Manga" tag used to settle it as pages without looking; now the first few pages are checked and win, as they did for *Houfuku no Ansatsu Ningyou*. Series it remembered as pages are checked once more.
- **Manga: in pages mode, pages that face each other are paired correctly when a chapter starts with a scanlator's notice.** A notice or credits page a different size from the rest is shown on its own, so it no longer pushes every pair after it one page out.
- **Manga: pages mode pairs more chapters the way the book does.** A first or last image that is a page with the scanlator's notice or credits stuck onto it is split: the page is paired as a page, and the notice or credits keep a page of their own before or after, so who translated the chapter is still there. And each series learns which edge its scans keep the white margin on: press **Move along one** once on a chapter that paired wrong, and that series' other chapters pair the same way from then on.
- **Manga: pages mode no longer cuts a tall scanlator notice in half as if it had a page in it**, and tells a white margin from a picture drawn across the fold more reliably, so chapters like *MMO!* 13.1 pair the way the book does.
- **Manga: "From here" in pages mode**, for a chapter whose pairs go wrong partway through because the scan is missing a page. Open the reader's settings on the first pair that is wrong and press **From here**: that page goes on its own and the pairs after it move along by one, leaving the ones before alone. Press it again on that page to undo. This and **Shift** are now remembered for each chapter, so reopening it keeps the fix.
- **Manga: pages mode no longer leaves pages on their own in the middle of a chapter on a slow connection.** When pages arrived at different sizes (the "Automatic" picture size shrinking some of them), the shrunk ones were mistaken for a scanlator's notice.
- **Manga: finding a series on other sources looks under every name it goes by.** Other sources, "read this chapter from another source", Find sources, Switch sources and the automatic switch now also search the series' English and other names (looked up on MangaDex once a month), so a source listing it under a different name is found and treated as the same series. Other sources counts chapters only for the copies that are this series, and says which names it searched.
- **Manga: pages mode pairs a series it knows nothing about by the white fold.** Facing pages meet at their plain margins, so that is what it looks for. A picture drawn across two pages still decides first, and now also teaches the series which side it keeps white, as **Shift** does. A gradient or flat tone running to the edge of a page is no longer taken as a clue either way.
- **Manga: a page with a scanlator's banner stuck on it, just after their notice, pairs as a page**, with the banner on a page of its own (*The Duke's Chef* 28, whose pages 2 and 3 were left apart).
- **Manga: in pages mode the page no longer moves by itself while your finger is on it.** The pairing can change as the chapter's pages are measured in the background; that change now waits until the page has come to rest.
- **Manga: in pages mode, a scroll comes to rest on a page by itself.** Let go and it slides on from the speed you let go at and only slows down, with the friction turned up or down so it stops with a page in the middle of the screen: a slow scroll that would carry past stops on the page, and a short flick that would fall short still reaches the next. A flick too faint to reach the next page settles back on the one you were on. A sideways swipe turns a page. This replaces the browser's snapping, which forced the screen onto a page and was behind several of the jumps back.

## 0.6.1

- **Blueprints: a Notification says how long it stays on screen**, in seconds or minutes or until you close it, in place of "Give up after". It had always gone after 12 seconds, which is still what one saved before gets.
- **The server now listens on this PC only.** Your phone, friends and desktop clients still connect exactly as before, through Tailscale; other devices on your home network can no longer reach it directly. Docker installs still listen on every network.
- **Security: the app's data could be read and changed without signing in.** A request that spelled `/api` with an encoded letter (`/%61pi/tasks`) skipped the sign-in check while still reaching the real route, from any device on the tailnet or your home network. Fixed, with tests. An unlocked password vault was readable the same way.
- **Security: a blueprint's "Open a website" could run commands on the PC.** An address with `&` in it could carry a command, which mattered most for a blueprint shared by somebody else. Websites and games now open through Windows directly, with no command line in between.
- **Downloads are checked before they are used**: the app's own Node.js, Java and Suwayomi for manga, the voice models, and the desktop app the server hands out are each checked against a published or pinned SHA-256, and refused if they do not match.
- The app's own Node.js updates itself to 24.22.3, a security release, at the next start.
- **`npm audit` is clean again.** Three moderate advisories in `glob` and `minimatch` (under the server's static file handler, and not reachable in how the app uses it) are fixed by pinning patched versions.
- **Manga: smaller pictures, when you want them.** The PC can make pages smaller before sending them, in three places, each with *Full*, *Smaller* (about half the size of a big page, hard to tell apart) or *Smallest* (about a third, a little softer):
  - **Reading** (the gear → More → Picture size), per device, with **Auto** as the default: full size on a good connection, smaller while pages are arriving slowly, as on weak WiFi.
  - **Chapters saved on this device** (Downloads), to fit more in the space the phone gives the app.
  - **The Local collection** (its card on Downloads), to save space on the PC. That one cannot be undone for the pages it keeps, and what is kept already stays as it is.
- **Manga: Endless no longer crashes the app on an iPhone after a long run.** Pages far above or below where you are now let go of their pictures (they come back as you scroll near, without downloading again), and only the chapter you just finished stays above. If the page is reloaded anyway, it reopens the chapter you were in rather than the one before.
- **Manga: the next chapter is ready on your device before you get there.** Once the chapter you are reading has every page, the next one is downloaded too, so Next, finishing a chapter and *Endless* open it without waiting. It follows *Fetch ahead while reading*: at 0 it is off.
- **Open screens no longer reload every 20 seconds.** While the app on the PC was running, each screen refetched everything on a timer, which made the manga chapter list ask Suwayomi again every 20 seconds while you read.
- **Manga: read by pages, not only as a strip.** The reader's gear now starts with **Scroll** or **Pages**. Pages shows a page to the screen and snaps to each as you scroll; when the screen is wide enough (a desktop window, a phone held sideways) two sit side by side, right to left as a Japanese book is read, paired the way the printed book pairs them: a wide spread alone, and pictures drawn across the gutter kept together. One page at a time is the default; *2 pages* puts two side by side and *Fit* does so when the screen has room, and if a chapter's pairs come out wrong, **Pages paired wrong? Move along one** shifts them. Each page fills nearly the whole screen, with the end of the page before and the start of the page after just showing above and below, as in the strip. Drag the page (up, or rightwards when reading right to left) or use the arrow keys to turn it; a long drag or a flick past several small pages settles on the one nearest the middle of the screen. The size slider has its own setting for Pages, separate from Scroll's width, and making pages smaller no longer turns two side by side into one.
- **The reader's settings are pictures.** Each choice in the gear is a picture with a word or two under it, chosen ones filled in, and hovering one says what it does.
- **Manga: carry on into the next chapter.** In Scroll, turn on *Endless* and reaching the end of one opens the next below it, with the one you finished counted as read and still there above.
- **Manga: the reader can pick for itself.** *Auto* goes by the series' tags first (Long Strip, Webtoon, Manhwa and Manhua open in Scroll; Manga and 4-Koma in Pages), and only without them looks at the first pages: tall strips, or cuts the picture carries straight across, open in Scroll, and black-and-white book pages in Pages. It remembers each series. Scroll stays the default, and all three are off until you turn them on.
- **Manga: notifications for only some series.** Under *Notify me when a new chapter is out* (Manga → More), choose every series you follow, or only your favourites, one or more shelves, or both. The others still get the NEW badge and the count; only the notification is skipped.
- **Setup asks whether you want notifications at all.** The last step of onboarding starts with *Yes, notify me* or *No notifications*; no turns reminders off, so nothing pops up or buzzes, and Settings → Notifications turns them back on.
- **Manga: a source that stops answering is replaced after two days.** A series' page now says when its source is failing (or has taken it down), since when, and what will happen: if it is still failing two days after it started, the series is switched to another of your sources that has it under the same title, keeping what you have read, and its page says where it came from. **Find a new source now** does it at once, and **Choose one** lets you pick. It can be switched off on More.
- **Manga: a series a site has taken down is no longer "not answering".** A 404 from the source now counts as the source having nothing for it, so those series sit under **Source has nothing for it** and stop being retried every half hour. That filter has a new **Switch sources** button, which finds each one on another of your sources under exactly the same title, checks the new source really has chapters (preferring one that reaches as far as you have read), and switches it, keeping what you have read. Tapping a cover there opens the search for another source.
- **Text to speech.** Play a sound can say words: type them (with {words} from the run if you like), pick a voice (deep, man, woman, child or robot) and a speed. It speaks on the PC with nothing downloaded. **Edit the voice** shows the words as their sounds, a block each, with the pitch line over them: drag a dot to make the voice go up or down (higher at the end of "hello" is one drag), drag a sound's edge to make it longer, and add or swap sounds from a palette of every sound, each with a word that has it. Square brackets give sounds exactly, as in `[HH AH L OW1]`.
- **Make your own sound.** In Play a sound, *Make your own sound* replaces the beep and the sweep: a graph of pitch over time where you click to add points, draw as many lines as you like (up to eight, overlapping into chords if you want), and give each line its own wave and loudness. Drag a point, drag a line to move it whole, double click to add a point, right click to remove one, and tick *Snap to notes* to land on musical notes. It is worked with tools, with icons, as in a drawing program: grab (scroll, move a line, move a point), select (Ctrl to add, Shift for everything between, Alt for one segment), box select, new line, new point and erase, plus undo and redo. Right click a line or a selection for cut, copy, paste, duplicate and delete, and the usual keys work too (Ctrl+Z, Y, X, C, V, D, A, Delete, and the arrows to nudge). The wheel scrolls along a long sound and Ctrl and the wheel zooms, with a strip of the whole sound underneath to drag; the dots are easier to grab. Beeps and sweeps you had already made are kept as one-line drawings and sound the same.
- **Bigger sounds, harmonics, and a "hello" to start from.** A sound can have 64 lines of 128 points (it was 8 of 32), each point can have its own loudness so a line can swell and fade, *Harmonics up to ×N* adds a line's harmonics in one go, and the ⋯ / right click menu has two examples of the word "hello": whistled (three formant lines) and voiced (a line per harmonic).
- **The sound editor shows the waveform again.** Its lower lane had been blank.
- **A volume on every sound.** Play a sound and a Notification's tone each have a volume slider (50% by default), and the app's own tones have one under Settings → Notifications, also 50% by default, since they were loud. Previewing a tone on an iPhone now plays at the chosen volume too.
- **Nudge me is now Notification**: the same box, but a popup of its own rather than a reminder in the nudge queue, so reminders being off or quiet hours no longer hold it back. It is silent unless you pick a sound for it.

- **Share a blueprint as a picture.** Share saves a PNG of the board, every box with what it is set to and the wires between, with the blueprint itself inside the file. Import (or dropping the picture on the list) adds it, switched off, after saying what it could do on this PC. Share ▾ offers *As a file* or *To clipboard* (the picture and a line of text carrying the blueprint), and Import ▾ *From a file* or *From clipboard* (or Ctrl+V on the list).

- **Play a sound**, a new Do box: one of the app's tones, a beep (pitch, length, shape, fade, volume), a click (tick, tap, snap, pop or wood), a sweep from one pitch to another, or a .wav or .mp3 of your own on the PC. Beeps, clicks and sweeps repeat as often as asked with a gap between, and the box can go on at once or once the sound has played, a file included. ▶ Hear it plays it on the board, exactly as the PC will.

- **Random number can give decimals.** *Gives: Decimals* picks anywhere between the two ends to the decimal places you choose (2 by default), both ends included; *Whole numbers* is as before. The ends can be decimals or below zero either way.
- **Recording mouse4 no longer goes back a page.** The let-go of the button that was recorded is swallowed too, and a back that gets through anyway is undone.

- **Mouse buttons are mouse1 to mouse5**, as games number them (left, right, middle, then the two side buttons), and Record takes any of the five, the left and right included. The old names (lbutton, xbutton1 and the rest) still read, as the new ones.

- **And exponents, and it can be highlighted.** `^` raises the cursor into a power, drawn small and up, until →. Drag across a sum, or hold Shift with the arrows, Home or End, or press Ctrl+A, to select; typing replaces it, Backspace deletes it, `/` puts it on top of a fraction, and Ctrl+C or Ctrl+X takes it as text. Typing under a fraction line no longer jumps out of it when a save comes back.
- **The Math field draws fractions, as Desmos does.** Typing `/` puts what is before the cursor on top of a line and the cursor underneath, so `a/1.5*(1+b)` typed is a over all of 1.5·(1+b); → leaves the fraction, ↑ and ↓ move between top and bottom, and Backspace goes into one. Sums written before open as the fractions they were always worked out as.

- **A Variable box can hold a percentage.** Type % after its start, 123.5%, and it goes on the wire as 1.235; delete the % and it is a number again.

- **A sum shows what it comes to, wires and all.** A Math box fed by Variable boxes says "= 66.4 right now" instead of "a, b come in when it runs", and one fed by a Random number gives the range of its answers ("= 12 to 20, one of 9"). A number field with a wire into it, such as a Wait's, says what the wire brings.

- **A Variable box names and starts a variable.** It says what goes in it, where it starts (which stays as you typed it), and what it holds now, with **Back to its start**. A Set a variable with the same name changes it, and adding to one nobody has set yet adds to its start rather than to 0. A dashed line joins the two boxes whenever their names match, and dragging from a Set box's name to a Variable box gives them the same name.

- **Repeat in milliseconds.** Its gap takes milliseconds too, to three decimal places, down to 1 ms (it was a tenth of a second at least), on time like Wait.
- **A Variable box** with no way in: what a variable holds, on a number wire, for any box that takes a number.
- **Percentages.** In a sum, `%` is a percentage as in Desmos (`50%` is 0.5, `{hp} * 10%`, `10% of {hp}`); remainder is `mod(a, b)`. Set a variable can also increase or decrease it by a percentage.

- **Waits to the millisecond.** Wait in a blueprint takes milliseconds as well as seconds and minutes, to three decimal places (0.025 seconds). And it is now on time: Windows had been rounding every short wait up to the next 15.6 ms, so "20 ms" took 31 and "5 ms" took 15. Key holds and the gaps on a key timeline were rounded the same way, and are on time too.

- **Right-click a box in a blueprint** for Duplicate, Copy, Cut, Paste and Delete (also Ctrl+D, C, X, V and Delete; Ctrl+A selects everything). Shift- or Ctrl-click adds boxes to the selection, and dragging one moves them all. Copied boxes paste into another blueprint too, with the wires between them.
- **A way out can lead to several boxes, and they all start at once**, each carrying on by itself; a failure or a stop on one ends them all. For one after another, use a Sequence.
- **Loops are warned about** above the board: wires going round with nothing waiting, a Repeat leading back into itself, a loop with no way out, a wire that never runs because the one before it loops for ever, and blueprints that set each other off.

- **Am I holding a key?** A new check in blueprints: whether a key, a combination or a mouse button is down at that moment, asked of the PC. Put it after a Wait and wire its Yes back to what came before, and a blueprint goes again for as long as you hold the button.

- **Voice hears a quiet voice.** The wake word was being cut off: the microphone's gate only let sound through once it was loud enough, by which point a soft "hey" was half over. It now hands over the half-second before as well, and sets its threshold from how quiet your room actually is. Measured on synthesised speech, a wake word said at a sixth of normal volume now wakes it every time, where before it never did, and a silent room still costs nothing.
- **"mic" is "mike".** The speech recogniser often writes "mic" as "mike", so a command like "mic back on" could never match. They count as the same word now, and so does "microphone".

- **Maths and variables in blueprints.** A **Math** box works out a sum the way Desmos reads one (`2a + b`, `sqrt(a)`, `round({score} / 3)`, `random(1, 6)`), showing the answer as you type; each letter you use becomes an input to wire a number into. **Is it true that…** checks a comparison (`{score} >= 10 and {lives} > 0`). **Set a variable** keeps a number or some words under a name (set, add, take away, multiply, divide, forget), readable anywhere as `{name}`, kept when the app restarts, and listed beside the blueprints.
- **Every number on a box can be wired.** Each number a box is filled in with (a Wait's length, a Repeat's count, how many times to tick a habit) has a blue input beside it, so a Math box or a Random number can set it. A **Wait** can also be in seconds now.
- **Colours.** Pick a colour for any box on the board (select it), and for the new popups and **Nudge me**, whose colour is the popup's title on the PC (a phone notification has none).
- **Show a popup** puts the app's own popup up on the PC straight away, in the colour you pick, without taking the keyboard from a game.
- **Ask me** shows a popup with a box to type in. It never takes the keyboard by itself: click it to type, Enter sends and gives the keyboard back to your game, Esc gives up. The answer goes on as `{answer}`, can be kept as a variable, and the blueprint goes one way when it is answered and another when it is not.

- **Blueprints say whether they can actually start.** One whose only trigger is a voice phrase shows **disabled** while voice is off; one that waits for a game, like the Warframe macros, shows **idle** until that game is open. Neither uses anything meanwhile.
- **Folders for blueprints.** **＋ Folder** on the Blueprints list makes one; drag a blueprint into it by its ⠿ grip (or pick the folder above the board), rename it with ✎, fold it away, or remove it with ✕, which keeps what was in it.
- **Random number and Counter** replace **Every so many times** in blueprints. A Counter says yes on the Xth time and starts again; X can be typed or come from a **Random number** box wired into it, which picks a new one each time round. Numbers travel on their own blue wires. Blueprints that used the old box (like the Cyte-09 reload macro) were converted automatically.
- **Adding a box is a search.** Type what you want, in your own words: "while playing" or "if playing" finds **Am I…**, "reload" finds the **Counter**, "afk" finds leaving the PC. Filter by kind, and use the arrow keys and Enter.
- **Switch between Everything and Just Manga** from Settings → Packages, either way, after three confirmations (read and tick what will happen, type the name, confirm once more). A downloaded install fetches the other version (backing your data up first); one run from the source switches the other parts off or back on. The app restarts by itself.
- **Folders in the menu you arrange yourself.** Voice, Blueprints and Code are now under **Command** (with a command-block icon), like World. In ✎ Edit screens, drag a screen by its grip into a folder or out of one, make a **New folder**, rename one by its heading, or remove one with ✕ (what was in it moves to the top). Settings → General has the same as a list.
- **Every part of the app is labeled in Task Manager**: the manga reader's Java shows as *Blue Everything Manga*, its built-in browser as *Blue Everything Manga browser*, and the code loader as *Blue Everything Loader*.
- **Blueprints**, a new screen in the menu: boxes joined by wires that make the app do things, like Unreal's blueprints. **When** something happens (a match ends, you start a game, leave or come back, a habit is ticked, a task is added or finished, a time of day, or a Run button), **check** a thing or two (what you're doing, the time, the day, whether a habit is done), and **do** something (nudge me, add a task, tick a habit, write in a note, wait). Words like `{game}` fill in from what happened. A new blueprint is off; **Test** shows the way it would go without doing anything. Nudges still wait for a good moment. Works with a finger: tap an output, then tap the box it leads to.
- **Every so often**, a new When box for blueprints: every few minutes or hours, lined up with the clock (so every 15 minutes is :00, :15, :30, :45), between two times each day, or counted from when the app starts or the blueprint is switched on, with the first run straight away if you like. Weekdays or weekends only if you want. Under the box it says whether the times line up with the hour (they do when the number divides 60) and when it runs next.
- **Blueprints can be macros.** A new When box, **I press a hotkey** (any key combination, anywhere on the PC, even mid-game), and a new Do box, **Press keys**, which presses a key or a combination into whatever window is in front, held as long as you say. A **Record** button takes the keys as you press them. Pressing the hotkey again while it is still going can stop it, start it again, start another, or do nothing. Needs the app running on the PC, since that is what hears and presses keys.
- **A Logic section** for blueprints: a **Logic gate** (AND, OR, NAND, NOR or XOR over up to eight checks, wired in by each check's new Answer diamond), a **Repeat** (every so many seconds or minutes, a number of times or until stopped, with {count} for which time it is), and a **Sequence** (up to eight outputs, run one after another). **Stop** appears above a blueprint while it is still going. There is a new example, *Press a key over and over*.
- **Fixed**: a blueprint writing lines in a note renamed the note after its first line, so the next run started a new note.
- **Blueprints say when a nudge can't show.** With reminders off (or paused, quiet hours, or Windows Do Not Disturb), **Nudge me** used to log "Nudged" while nothing ever appeared. The run log now says it won't show and why, and the board shows a banner with a button to turn reminders back on.
- **Fixed**: a "Nudge me" set to *Right now* popped up saying "(deadline passed)". It just shows now.
- **Game macros in blueprints.** A hotkey can now *watch* a key or a mouse button (side buttons, left click) while you play a particular game, and let the game have it too, including stopping when you let go. **Press keys** can play several keys on a timeline: each key a bar you drag into place for when it goes down and when it comes back up, with "only if I'm not already holding it" per key. When that skips a key, the wait after it is skipped too, so the next key comes straight away. New boxes: **Flip a switch** and **Is a switch on?** (one hotkey toggling another), and a counter for "every so many times" (since split into **Counter** and **Random number**). None of it runs or costs anything until that game is being played.
- **A blueprint's nudge shows straight away**, instead of up to 15 seconds later.
- **Fixed**: the pointer turned into a loading spinner over a popup. It's a hand now, since clicking a popup closes it or picks a choice.
- **Fixed**: dragging a box on a blueprint stopped it if it was in the middle of a Wait or a Repeat. Only changing what a box does stops it now.
- **Fixed**: `{game}` filled in the file name ("warframe") instead of the game's name ("Warframe").
- **Fixed**: sitting at the desktop with nothing open counted as busy, so "Am I free?" said no and reminders waiting for a good break kept waiting.
- **Fixed**: a long-running Repeat slowly used more memory with every go.
- **"Am I in a game" can name a game**, and **I start playing** can wait for a particular one. Pick it from the games list, or leave it on *any game*.
- **Voice understands how you say the wake word.** If it misses you saying "Jarvis" because you say it a little differently (it kept hearing "jervice"), the Voice screen's test now notices that what it heard sounded like the wake word and offers **Count "jervice" as the wake word**. Sound-alikes can also be typed under *Other ways you say it*. Measured: they wake it, and ordinary conversation still doesn't.
- **Voice commands are blueprints now.** A new When box, **I say**, holds the phrases, and the Do boxes after it do the work, so a phrase can do anything a blueprint can. Your existing commands were made into one blueprint each, switched on, and keep working the same. New Do boxes: **Open a website**, **Media control**, **Start a game**, **Play music** and **Make a new note**, and **Tick a habit** can count what you said ("two waters", "to max"). The Voice screen's Commands tab lists them, each with an **Open** button, and **New voice command** makes one. *Stop listening* and *never mind* stay part of voice, so they work with Blueprints off. A habit's editor lists the voice commands that tick it and can make one.
- **Fixed**: phrases typed into a habit's own editor were never heard (they were saved somewhere voice no longer read). They were made into blueprints too.
- **Code**, a new screen in the menu: the app's own source. It opens on a map of the app's parts, each with a sentence on what it is, then every file as folders, a search, and an editor with colours and line numbers. Any of your devices can read it; saving is only on the PC running the app, and a change is used the next time the app starts (the screen says so and offers Restart). Before saving it checks the file would still work, and it won't save over a file that changed somewhere else meanwhile. **What changed** shows your edits since the last commit, and **Put back as committed** undoes them.
- **Edit screens reaches nearly all the app's text now**, not only names and headings: grey help lines, labels, buttons, empty-list messages and the tabs, on every screen. Your own things (tasks, notes, manga titles) are never offered. **Hide** takes a line you don't need off the screen; edit mode still shows it faded, so you can click it and choose Show it again. Text inside a button opens the editor when clicked; **Press it** does what the button does, so you can still change tab while editing.
- **Edit screens.** Open the menu and press ✎ Edit screens. Outlined text can then be renamed: screen names in the menu and on Home, page titles, and the Dashboard's headings. Sections can be dragged by ⠿, or moved with ↑ ↓, or taken off with ✕: the Dashboard's sections and side panels, and the tiles on Home. What isn't on the screen is offered underneath to add back. Your wording is saved on the PC, so every device shows it and updates keep it; "Use the original" puts any of it back.
- Code tidy-up. 32 unused functions and types were removed. Four source files git had been treating as binary are plain text again, and publish-check now refuses a stray control character in any source file, not just scripts. Two npm scripts that could damage the database (`migrate`, `generate`) are gone. The vault's API check had been failing unnoticed; it now passes and runs on every release, with the trips check.
- Fixed: in Manga → History, series you read without following showed their title instead of their cover.
- Fixed: `npm run icons` wrote the browser extension's icons to an old folder, so the extension's real icons never updated.
- **Each package now carries all of its own code.** The integrations, voice and vault packages' API clients, and 326 style rules for manga, integrations, weather and voice, had lived in the core app; deleting a package left them behind. A package's styles now load with its screen, so the main stylesheet is about half the size (28KB). Nothing looks different: every screen was compared element by element.
- The largest files are split up: manga's server routes into seven files by area, Settings into one file per tab, the shared definitions by topic, and the core stylesheet into nine parts. Nothing about how they work changed.
- New guides for working on the code: `ARCHITECTURE.md` (a map of the app) and a short README in each package. The checks now run on every push, not only before a release, and `npm run checks` runs them all locally.

- **Spotify's desktop app bug.** Since its October update, Spotify's desktop app refuses songs sent to it one at a time, which the shuffle needs. While that lasts, Play sends the shuffle to the Web Player (open.spotify.com) if it's open. A card under Shuffle on the Music tab can watch Spotify's forum thread about it once a day and remind you when Spotify replies or someone reports a fix, and has a button to test the desktop app yourself. If Play finds the desktop app working again, it tells you.

- Keeping a series you've just been reading copies the chapters already in the reading cache instead of downloading them again.
- **Search on the History tab.** It also searches what you read in Manga Reader (the 1,295 series you opened there but never favourited, recovered once from the backup still on your Desktop), with how far you got and whether you follow it now. Tap one you don't follow to search your sources for it.
- Manga covers are kept by your browser for 30 days instead of one, so the phone's Library stops fetching every cover again each day.
- Sort the manga library by **Rating**: rated series first, highest first, then everything else in the order you had before. New chapters on top and Favourites on top apply only to the unrated part. Your rating now shows in the bottom-right corner of each cover.
- **Find sources** on the Library's No source yet filter: searches for each series by its title and links it only where the title is exactly the same, preferring the source you use most.
- A chapter kept on the PC that its source won't give whole is now fetched from another source, chosen by which one numbers the chapters around it the same way. When no other source has a part chapter (like 3.1), it keeps the whole chapter that part belongs to. Eleceed is now complete: two pages of 3.1 always arrived cut off on MangaFire.
- Fixed: downloading into the Local collection could stop partway when Windows briefly locked a file (OneDrive, for one).

## 0.6.0

- A manga page already being fetched is now shared with anyone else asking for it: two people opening the same chapter at once took more than twice as long, because every page went to the site twice. Friends' copies fetch through yours, so it covers them too.
- Closing the app no longer shows a popup; what it does is said where you choose it.
- Removed "Bring in a library from Manga Reader", which was a one-time import. Everything it brought in stays in your library.
- Fixed: with another Blue Everything installed in a folder whose name starts with this one's (say `Everything App` and `Everything app test user`), starting the app could skip starting its tray, and stopping it stopped the other one too.
- Two downloads on each release: **Everything**, and **Just Manga**, the reader on its own. Each updates from its own kind, so a Just Manga install never downloads the rest (`update.ps1 -Configuration everything` switches). Updates are now checked against the release's SHA256SUMS.txt before anything is changed.
- Fixed: the updater took the first release file named `Blue-Everything-*.zip`, which since the desktop app was added could have been the wrong one. The desktop and Just Manga zips are named so an older updater can't pick them.
- Dependencies brought up to date, and `npm audit` reports nothing: zod 4 (a memory-exhaustion fix), fast-uri, and a patched esbuild under drizzle-kit, plus in-range updates to React, Fastify's static files, Drizzle and tsx.
- **When you close the app** (Settings → General, and a step in onboarding on a computer): keep running in the background as a tray icon, or close everything with the window. If nothing needs the background (no reminders, voice, phone or friends' copies), it closes with the window either way. The setting lists what closing would stop.
- **Blue Everything Desktop**, a second download on each release, for a Windows PC whose Blue Everything runs somewhere else (a friend's copy on your PC, or your second PC). It adds the tray icon, popups above games, noticing when a match ends, and voice. Download it from the app (Settings → Devices → **Sign in another device** → **Download Blue Everything Desktop**) or from the release, unzip it, open `Blue Everything Desktop.cmd`, and type the address and a code from that same card, which any signed-in device can now make. The Voice screen links to it when nothing on that PC can listen.
- The pinned taskbar shortcut and the app window are now one taskbar button instead of two.
- A friend now reads "the host's PC" where you read "the PC", and "friends who share this Blue Everything" instead of "friends on this PC". "Keep every chapter on the PC" is now **Keep every chapter in the Local collection**.
- The desktop app no longer starts with Windows unless you tick that box, and says it is optional: friends need nothing running in the background to use Blue Everything.
- Friends' copies are now in the tray icon's right-click menu, with Start or Stop for each, so every server on your PC is under the one icon.
- The desktop app has its own **Create Desktop Icon.cmd**, which makes a "Blue Everything Desktop" icon in the colour and shape the person chose in their copy. It and the full app keep separate taskbar buttons and shortcuts, even on the same PC. Moving its folder after first running it no longer stops it from starting.
- Onboarding starts by asking for your name, which you can skip, and Settings → General has it after. Skipped, a friend is called the name you gave their copy, and you are "user". Friends on your PC see it beside the sources you asked for, your shared ratings and the series kept for you, and on People.
- If you picked which parts of the app to show, an update that adds a new part asks whether you want it, once. Everything and Just the manga aren't asked: Everything takes new parts in, and Just the manga stays just manga.
- Manga's Browse opens on the Local collection until you pick a source, instead of the first source in alphabetical order.
- "Kept for good" and "Local collection and ratings" moved from Manga → More to Manga → Downloads, with a **Read it in Browse** button.
- The password vault is now off for new installs and new friends' copies, since an unused password manager on a first visit was confusing. It's one switch away on Settings → Packages, and stays on wherever it was switched on by hand.
- Keeping a series on the PC saved both copies of every chapter a source lists twice (MangaFire does this for most of Eleceed), into the same folder, so the second copy wrote over the first's pages. It now keeps one copy of each chapter, the newer upload, and at the next start repairs what is already kept: the copy that's still whole stays, the other's leftover pages are deleted, and a chapter left with neither whole is downloaded again. The Archive screen's counts go down to the real number of chapters. Several series being kept now download in turn rather than one after another, so a series kept today no longer waits behind a long one.
- Rate a series 1 to 10 from its chapter list. Manga → Downloads → **Local collection and ratings** can keep every favourite, or anything rated at or above a number you pick, on the PC by itself. Sharing your ratings with friends on this PC is there too, off unless you switch it on; their ratings then show on a series' page.
- Onboarding for a new person: put the app on the Home Screen, pick what's on (**Just the manga**, Everything, or choose), then notifications and quiet hours. **Settings → General → Go through setup again** runs it again. On an iPhone the installed app opens signed out, so the install step shows a short code to type into it; the same code is how a friend adds another device to their copy.
- A friend with no PC app now gets notifications on their phone. Before, a copy with no agent never sent any.
- Manga kept on the PC ("Keep every chapter on the PC") is one store for everyone on it. Browse has a **Local collection** source listing everything kept, and the Library has a **Local collection** filter. Friends' copies read from it and can keep series too; your copy does the downloading, so each series is kept once, and only you can stop keeping one. The Archive screen says who each series was kept for.
- Restart and Stop from the tray now include friends' copies, so a restart moves them onto the new version too; your copy starts again the ones that were running.
- Friends can have their own copy of Blue Everything on your PC, managed from **Settings → People**, from the PC or your phone. Add someone and you get a sign-in link to send them: it opens their copy at its own address on your Tailscale, works once, and lasts a day. Each copy has its own tasks, habits, notes, settings and manga library, starts when yours does, and can be stopped, started or removed (removing moves their folder aside rather than deleting it). A friend's copy trusts nobody by where they are and can't run anything on your PC. It reads manga through your Suwayomi and can't install sources; it asks for one instead, which shows up on your Manage extensions.
- The overlay avatar was being saved in the wrong folder (`packages\modules\data`) since voice became a package. It's now saved with the rest of the app's data, and the old one is still found.
- The app's own Node.js updates itself to 24.22.1, a security release, at the next start. It used to keep whatever Node it first downloaded forever. An older one is replaced at a full start, while nothing is running from it.

## 0.5.9

- Restart from the tray icon could leave the app stopped: a harmless warning printed while rebuilding the app ended the restart before anything was started again. Warnings no longer stop it; only a build that actually fails does.
- Play on the Music tab wakes a Spotify that was just opened and hadn't played anything, and says so in words when Spotify takes the request and plays nothing. The Spotify desktop app for Windows (1.3.6.1921) stops when the shuffle sends it songs, so for now start it from your phone.
- A slow manga page has a **Try again now** button, and the reader's gear has **Reload**: it asks again for the pages that haven't loaded, or every page if they all have (for one that came through wrong).
- A manga page that won't come now says so: after ten seconds the gap reads "the site is slow to send it. Still trying…", where it used to show a page number for minutes. A page that times out is given up on after about a minute and a half instead of two and a half (pages a site refuses are still tried three times), and gets the "try again" button straight away.
- Where a page is slow or won't load, the reader offers **Read this chapter from another source**: it looks for the same chapter on your other sources with this series and opens the one you pick from the top. It still counts as read.
- Manga extensions can be installed, removed and updated from the phone, not only the PC. Flagging one for the PC is gone; anything already flagged is still listed at the top.
- Manage extensions has an **Update** button on each extension with an update, and **Update all** (or **Check for updates**) above the installed list. A box beside it switches the daily automatic update on or off; it stays on unless you untick it, and shows when it last ran.

## 0.5.8

- Weather and Trips are grouped under **World** in the menu. It starts folded: tap World to open it, and it remembers on each device. The screen you're on always shows. Home still has a tile for each.
- **Trips**, a new tab. A trip has flights, places on a map and a checklist, and each feeds your to-do list: a task to check in when check-in opens (24 hours before by default), a task to leave for the airport (2 hours before a domestic flight, 3 before an international one), and each checklist item on its day, like "pack the charger, the day before". Delete one of those tasks and it stays deleted. Add a flight by its number and date. With a free AeroDataBox key from RapidAPI, the times and airports are filled in, and on the day it tracks delays, gates and cancellations and tells you when they change: straight away within three hours of leaving, otherwise at a good moment. Without a key you type the two airports and times, as on the booking. The map is OpenStreetMap, places are found by name or address, and the Dashboard can show your next flight.
- The Library's sort menu has a **Favourites on top** box beside New chapters on top. With both ticked the order is: favourites with a new chapter, other series with a new chapter, favourites, then the rest. The Dashboard's manga card follows it, or has its own box when its order is pinned.
- Fixed (untested on iPhone): coming back from a manga chapter after reading for a while could leave the library blank until you scrolled. The app now hides itself behind the reader a simpler way, and nudges the page a pixel when it comes back so the phone redraws it.
- Dragging a manga chapter with the mouse now keeps sliding after you let go, like scrolling on a phone: the faster you were dragging when you let go, the further it goes, and it slows to a stop. Click again to stop it where it is (that click doesn't show or hide the controls), or use the scroll wheel. Letting go after holding still doesn't slide. It no longer catches while pages are still loading, and no longer jumps when a page above finishes loading mid-drag.
- A manga series takes its source's name when you link it to one that calls it something else, so a series found under its English name through Other sources shows that name instead of the romanised one it arrived with. Only real renames count: a different apostrophe, a year, an author in brackets or a source's own tags like "[delete]" leave the name alone, and it never switches to another script or back to a romanised name. The old name is kept, and searching the Library still finds it. Series you'd already linked were checked once: two were renamed ("The Dungeon Painter", "The Delusional Hunter in Another World").
- **Voice recognition is new.** The wake word is now heard by a keyword spotter, which doesn't mistake things that only sound a bit like it ("harvest festival", a dog called Harley) for the wake word. In testing it woke on none of 16 lines of ordinary conversation, and still woke on the wake word said normally, said fast, run straight into a command, and without the "hey". Commands are written down by a recogniser that knows all of English, so "I drank two waters" is heard as said instead of being forced onto the words in your commands. It also responds sooner: it notices the wake word while you're still talking.
- Voice uses less memory while it waits: about 50MB on top of the agent instead of about 140MB. Commands use more for a while: the first command in a sitting loads the recogniser (about a second and a half, and nothing you say meanwhile is lost), and it stays loaded until 10 minutes after the last one.
- The speech models download by themselves the first time voice is switched on (about 100MB), and the Voice screen shows the progress. The old ones are removed once the new ones are in.
- If you taught voice your voice before this update, it needs teaching again. The old voiceprint doesn't work with the new speaker model, so the Voice screen says "Needs teaching again", and it doesn't check who is speaking until you do.
- "Everything it can hear" is gone from the Voice tab. The recogniser isn't limited to a word list any more, so there was no list to show. The warnings about words the recogniser couldn't say are gone too, except one: a number written as digits in a phrase ("drink 2 water") never matches, because speech is written as words. Write "two".
- New `npm run voice-listen -w @everything/agent` drives the listener with synthesised speech. `voice-latency`, `wake-probe` and `wake-confidence` were for the old engine and are gone.
- Fixed: the voice listen shortcut with voice switched off ("Let it work while voice is off") heard you but never ran anything, and was refused outright with "Only respond to my voice" on. It now runs the command.
- Fixed: the voice toggle shortcut could turn voice off when you meant to turn it on. If voice was paused, or asleep because you'd been away, it looked off but was stored as on, so the key switched it off. It now goes by whether it's actually listening.
- Fixed: the Voice screen could show the old state for up to 20 seconds after the toggle, the listen shortcut, or coming back to the desk. It now updates within a second or so. The Enable voice switch shows off while paused (switching it on resumes), and the status says "Listening for one command" while the listen shortcut has the microphone with voice off.
- Shuffle no longer stops topping up the queue after the music has been paused for half an hour. Once nothing has played for ten minutes it checks every fifteen minutes instead, and carries on topping up when the music is back. It still ends when you play something else or press Stop, and it's still picked up after a restart however long it was paused.
- The chapter list has one button for where to start, instead of a Read and a separate Read while you wait: **Continue** where you are (or the next chapter after the furthest you finished), **Read first chapter** on a series you haven't started, and **Read while you wait** only while chapters of that series are downloading.
- Fixed: the desktop window could go white after the app was rebuilt or updated. A window still holding the old page asked for the old build's files, and the server answered with the app's page instead of "not found", so nothing could run and nothing said why. Missing files now get a "not found", the page reloads itself once when its own files fail to load, and the offline copy no longer stands in for a missing file.

## 0.5.7

- **Read while you wait**, on a series' chapter list: it saves the chapter you're on and the 3 after it to this device, opens each one once every page is saved, and keeps 3 saved ahead of you as you read. A chapter that isn't ready yet shows how far it has got, then opens by itself, so the reader never stops to load. The reader's top bar says whether the next chapter is ready.
- Downloads show their progress: a ring on each chapter while it saves, and on the Downloads tab the whole run (chapter 3 of 10, a bar across all of them, the size so far), the chapter saving now with its pages, size, speed and time left, what's waiting in order (each can be moved to the front or cancelled), what failed and why, with Retry all, and what was saved this visit. The Downloads tab shows how many chapters are left to save.
- Opening a chapter moves the next few chapters of that series to the front of the download queue, and a page the reader and a download both want is fetched once.
- On a source that lists two copies of a chapter, Next, Next 5 and All now pick the copy the list shows, so the ✓ appears on the row you'd tap.
- Wording brought up to date across the app: the reminder and habit notes now mention that a game can be allowed to interrupt; the voice test reports any command it would run, not only habits; "never mind" no longer claims to close the microphone; the popup position says spot rather than corner; how often manga is checked, the setup download size, and what reading a series you don't follow records are all stated correctly; the Music queue size mentions its cap of 100; and Browse with no sources links to Manage extensions.
- Manage extensions shows, for each installed extension, how many of your series read from it and how many chapters you've read there, sorted by that, with a **Browse** button that opens it in the Browse tab. Extensions in your languages can be scrolled through without typing, and search covers every language.
- On the phone, where installing isn't allowed, extensions can be flagged instead. Flagged ones wait at the top of Manage extensions on the PC with an Install button, and installing clears the flag.
- The Browse tab has a **Manage extensions** button beside the source picker.
- Fixed: series you'd read recently could show up under "source not answering" with "MangaUpdates answered 405". When Suwayomi wasn't running during a release check, series with no MangaUpdates entry were asked of MangaUpdates anyway, which can only fail. They're now left out of the check until the source is back, so they don't take the turns of series MangaUpdates can answer for. That happens whenever Suwayomi is off, which in on-demand mode is most of the time.
- Security: Suwayomi now listens on this PC only. It listened on every network interface with no login, so a device on the same Wi-Fi or Tailscale network could reach it on port 4567 and install extensions, which run code on the PC. The phone still reaches its web interface through the app, which checks who is asking.
- Security: Fastify updated to 5.12.5, which fixes several advisories including an authentication bypass through malformed URLs, along with two smaller fixes in packages it uses. `npm audit` now finds nothing in the packages the app runs with.
- The ☰ menu button has a background, so it no longer sits on top of whatever the page has scrolled under it.
- Once a screen's ‹ Back has scrolled out of sight, a Back appears beside the ☰: on a manga chapter list, a series' page, other sources, extensions and the offline shelf.
- A chapter list can be shown as a grid of chapter numbers: **List | Grid** above the chapters, remembered per device. Four across on a phone and as many as fit on a wider window. Each tile says the page you're on, "read", or when it came out, and ✓ when it's saved on the device.
- The chapter list of a series you follow shows its description: two lines, and **More** shows the rest along with who made it and its genres. The series page before you follow shows its description the same way.
- Manga source extensions update themselves once a day while Suwayomi is running. The card says when they were last checked and what happened.
- Switching tabs on the Connections screen moves the menu's highlight to that tab, or to Connections itself when the tab isn't listed in the menu.
- Settings → Home screen is an ordered list you can rearrange (arrows or drag), remove tiles from, and add to. Once arranged, Home shows exactly your list and nothing else; **Remove everything** starts from an empty Home so you can add just the few you want, and **Back to the defaults** undoes it. The menu's section switches have their own card.
- Manga → More → Where chapters come from has an **Update Suwayomi and extensions** button. It downloads the newest Suwayomi when there is one (into the app's folder), keeps a copy of Suwayomi's database first (the two newest copies are kept), and updates every installed extension that has an update, then says what it did. The old version's file is removed only once the new one has started.
- Suwayomi's leftover temporary files are cleared each time the app starts it: its own copy of every chapter page it served, and a cache folder per launch. Covers are kept. On this PC that was 6.5 GB.
- The reader's skip button (past point chapters like 2.1) only goes to the very next whole chapter. If the next whole chapter is further on, as in 2.1 then 8, there is no skip button; Next still goes there and asks first.
- Fixed: the server could crash whenever Suwayomi (the manga reader's helper) stopped, including when it stops by itself after 15 idle minutes, so the app could go offline while you weren't using it. Also fixed: several manga requests at once could each start their own Suwayomi.
- Browse looks the same in every tab: cover, title and how many chapters the series has. Search results are a grid of covers instead of rows of sources and buttons, and there are no Follow buttons. Tap a series to see it, read it, and follow it from its page. Counts Suwayomi already has show straight away; the rest fill in as the tiles come on screen.
- Fixed: pressing Play after a while away could make the app say it was offline while the server was fine. Play now answers as soon as the music has started and queues the rest of the songs afterwards, and waits at most 5 seconds for the playlist sync, which finishes in the background.
- A request that takes too long no longer makes the app say it's offline when the server is running. Before giving up it checks whether the server answers at all: if it does, you get "the PC is taking too long to answer", nothing is queued to send again, and nothing is marked offline.
- The last run's logs are kept as `server.prev.log` and `agent.prev.log` when the app starts, so a restart no longer wipes the record of what went wrong.
- Series on a hidden shelf stay off the Dashboard: not on the shelf card, not in "landed lately", and a new chapter of one raises no task or reminder. The chapter is still recorded, so its NEW badge still shows in the Library.
- A stray failed promise in any package is written to the server log and no longer stops the server.
- Fixed: a window left open while the app was updated or rebuilt could go blank when you opened a screen or card it hadn't loaded yet. It now reloads itself once and opens the new version.
- Browse can hide any tag, not just adult content. The filter button at the end of the tabs opens the tags: Ecchi, Mature and Adult come first and are on unless you switch them off, then any tag you add, such as BL or Romance, from quick picks, your library's own tags, or typed. BL and GL catch their other names (Boys' Love, Yaoi, Shounen Ai; Girls' Love, Yuri, Shoujo Ai). The line under the tabs says how many were hidden by each tag. Your old choice carries over.
- The filter button stays visible at the end of the tab row on a phone instead of sitting half off the edge.
- Tap "Blue Everything" in the top left ten times.

## 0.5.6

- Shuffle's settings are shared between the phone and the PC: which lists, Shuffle or Random, the gap, the recency settings and the queue size. A change on one shows on the other at once, and voice plays with them. The first device to open the card after updating keeps the choices it had.

- Fixed: pressing Play on the phone could start the music on the PC, because Spotify calls the last device used "active" even when it's paused. Play now uses the kind of device you pressed it on (phone or computer), unless music is already playing somewhere, which is never moved.

- Spotify requests stay within a budget (60 per 30 seconds) and wait rather than being refused; a refusal pauses every Spotify request for as long as Spotify asks. Liked Songs is only re-read when it has changed, the sync before Play runs at most every ten minutes, and the queue size is capped at 100.
- Spotify's setup steps follow the developer dashboard in order (Web API, redirect URI, Client ID), and the Music tab says Premium is needed before you start.

- Fixed: adding a song to Spotify's queue by hand mid-shuffle ended the shuffle. It now plays as an interlude, and the shuffle steps aside only once its own songs have left the queue.
- Fixed: a slow top-up could overlap the next check, and both added songs.

- Fixed: the first song of a new shuffle could be one already waiting in the queue, so it played twice close together.
- Fixed: two Play presses at once (a double tap, or phone and PC together) ran two shuffles into one queue. The second now waits its turn.
- Fixed: if adding songs failed partway through starting, the whole start was thrown away, leaving music playing with nothing to follow. What was queued is now kept, and the next check tops it up.

- Fixed: the song playing when you press Play counts as just heard. Spotify's recently-played list only has finished songs, so Random could deal the song still on as the second song, inside the repeat gap.

- "Keep N songs queued ahead" can't go above the number of songs in the ticked lists (a song in several counted once), and Random's repeat gap is held one below it. The typed gap is kept, so ticking more lists brings it back.

- Shuffle reads Spotify's queue. Songs a previous shuffle left waiting are taken over instead of being added again, and no song already in the queue is dealt again. That was the cause of duplicates a few places apart after pressing Play more than once.

- A running shuffle survives a restart (an update, the tray's Restart): it is saved as it changes and picked up again at start, carrying on through the songs not yet played.
- Fixed: pressing Stop during a top-up no longer lets that top-up keep adding songs.
- Fixed: in Random with a repeat gap shorter than the queue, the same song queued twice could make the queue over-fill by up to the queue size.
- Fixed: Play no longer fails when the pre-play sync does; it plays from what is stored.
- The "Shuffle is on" bar says which lists it is playing from, so the phone and PC agree on what is playing even when their Settings differ.
- The menu's Music dot and Home tile ask a small status route, and only on Spotify changes, instead of downloading every song on every change anywhere in the app.
- The menu no longer leaves a section highlighted after Back.

- A playlist ticked as ignored (Music → Playlists) is left out of Shuffle: not listed in its settings, its songs not played, and its artists not counted in Boosts.

- **One Play button, and it never cuts off the song that's on.** It lets it finish and plays the shuffle after it, in place of the rest of its album or playlist. (An "Add to queue" button did nearly the same and was removed.) The card is the button and its status; what Play does is explained inside Settings. (A setting to cut it off was tried and removed: Spotify won't let apps empty a queue, so it's all adding to one anyway.) Voice works the same way.

- Shuffle follows the music when you switch devices in Spotify (PC to phone, or back): it keeps topping up the queue on whichever device is playing, and the bar names that device.

- While shuffle is on, the Music card shows a green **Shuffle is on** bar (device, songs played and queued, updating as songs finish), with **Stop**, which also pauses the music, and **Stop adding songs**, which lets the queued songs play out. A green dot marks Music in the menu and on its Home tile.

- **Music in the menu and on Home.** Connections → Music is listed under Connections in the menu, and becomes a Home tile once Spotify is set up. Any Connections tab can be added to either.
- **Settings → General → Home screen and menu**: choose which tiles are on Home and which sections are in the menu, per device, with a reset to the defaults.
- **Setting up Spotify from the Music tab.** Until Spotify is connected and allowed to play, the Music tab is the setup: three steps and the Spotify card itself, opened. From a phone it says to finish on the PC.
- **Voice can play music**: a new "Play music" command on the Voice tab, to play shuffled, play random, or stop adding songs.

- Random can weight songs by when they last played: less likely if heard in the last X songs, more likely if not heard in the last Y. It counts the 50 songs Spotify remembers from before you pressed Play. Saved playlists are no longer listed, and a note explains how to use one.

- The Shuffle card is two buttons and a status line, with every setting folded under **Settings**, whose summary says what Play will do. Lists are chips grouped as **Yours** (Liked Songs and your playlists) with all/none, and a note that saved playlists can't be used.

- Shuffle properly keeps the Spotify queue topped up while you listen. Set how many songs stay queued ahead (default 20, no upper limit; in Random never fewer than the repeat gap). It stops when you press Stop, play something else, or nothing plays for half an hour.

- The Music tab's breakdown is by artist instead of genre, folded away by default. Spotify stopped giving out genres, so every Spotify song read "uncategorized". The same artist on Spotify and YouTube is one row, and a song saved on Spotify with its video on YouTube counts once.

- Shuffle properly counts a song once even when it's listed twice: in two playlists, or as both the single and the album version.
- **Random** order: songs can come back, but not until a number of others have played (you choose how many), and songs or artists can be boosted ×1.5 to ×10, lowered to ×0.5, ×0.25 or ×0.1, or set to never. Boosts are picked from a scrolling list of the artists (most songs first) or songs in the ticked lists, with a filter box.

- **Shuffle properly** (Connections → Music): plays your Liked Songs and playlists in an evenly shuffled order on Spotify, through its queue, without making a playlist. Spotify's own shuffle keeps returning to the same few songs and resumes its order on another device. Needs Spotify connected once more, to allow controlling playback.
- Spotify playlists synced for the first time now get their songs. They were stored with a count and no songs, and fill themselves on the next sync.

- Spotify syncs again. Its 2026 API changes turned three requests into a bare 403 "Forbidden". Playlist contents moved from `/tracks` to `/items`. The batch artist and track lookups were removed, and artists no longer carry genres, so tracks are now filed as "unknown". Followed playlists you don't own can't be read by a Development Mode app at all: they are skipped and counted instead of failing the sync.

## 0.5.5

- Next in the manga reader asks before jumping over missing chapters. A source with a hole in its numbering, or a wrongly numbered chapter, sent one reader from about chapter 9 to about 126 in one press.

- Reloading the page in the middle of a manga chapter reopens that chapter at your place, and every page is fetched again. When more than one page fails, each gap also offers "Try all N again".

- A chapter left at its end now counts as read once you move on to a later one, instead of losing the saved place that was the only record of it.

- Manga pages that fail to load are retried automatically: three tries on the PC with pauses, then one more from the reader once the chapter is in, before "tap to try again" appears. Each try waits 45s instead of 30. Most failures were MangaFire's Cloudflare challenge, which comes and goes.
- Linking friends and followed accounts ("Same person", Link, Unlink) works from the phone, and a failed link now says why.

### Fixed

- **Chapters still went missing when reading several in a row** — about one in
  three. Next decided whether you had finished from the page counter, which only
  reaches the last page once the page before it has scrolled off the *top* of
  the screen. On a phone you read the last page with the one above still showing
  and tap Next, and it counted as skipping. It now asks whether the end is on
  screen, and the arrow turns the accent colour when pressing it will mark the
  chapter read.

- **The first chapter of something you do not follow could go unrecorded.**
  Next now checks where you are when pressed, and leaving a chapter from its
  end — Back, or picking the next one from the list — counts as finishing it.
- **A series you read without following showed no progress on its own page**,
  and its button always said "Read chapter 1". It now continues where you are.
- **A saved page that would not load could never be fixed** — "tap to try
  again" asked for the same broken copy. It now fetches a fresh one and puts it
  in place of the broken one, and downloads check every page is complete before
  keeping it.

### Manga

- **The newest chapter's button says "Last chapter finished ✓"**, in green.
- **Every read is written down on the device first**, then sent to the PC — so a
  read survives a dropped connection or the app being closed mid-request. The
  last month is sent again whenever Manga opens, which puts back anything the PC
  lost; marking something unread is respected rather than undone by the re-send.
  More → Reading log shows what is waiting and downloads the log as a CSV.

## 0.5.4

Shelves, history for things you are not following, and three bugs — one of which
could quietly lose anything you did while the app was checking for new chapters.

### Fixed

- **Changes made while new chapters were being checked could be lost.** The
  half-hourly sweep held the library in memory across every request it made —
  a dozen series, seconds each — then wrote it back over the top. A chapter
  marked read, a series followed, a star, anything done in that window was
  overwritten. It merges onto a fresh copy now.
- **Chapters sometimes did not count as read when reading several in a row.**
  A chapter whose last page is shorter than the screen could never reach its
  own last page in the counter, so Next treated it as skipping rather than
  finishing however far you had scrolled. Deterministic per chapter, which is
  why it looked random.
- **"Source not answering" was three different things.** A timeout, and the
  source answering that it has nothing for that series, are not the same
  problem and do not have the same fix. They are separate now, and a failed
  check is retried within the hour instead of waiting days behind the queue.

### Manga

- **Shelves.** Group your library however you like, with a series on as many
  shelves as you want. Made on the More tab, put on from the chips under a
  series' title. A shelf can be **hidden**, which keeps what is on it out of
  Everything without unfollowing anything.
- **Reading something you do not follow is recorded.** It appears in History
  with your place kept, marked *not following*, and following it later merges
  the record rather than leaving two.
- **Drag the page to scroll**, with a mouse, and **the scrollbar is back** —
  both switchable in the reader's gear, under More.

### Dashboard

- The two column pickers sit side by side, and reorder by dragging as well as
  by the arrows — on a phone too.

## 0.5.3

The Dashboard is yours to arrange, the two background processes say what they
are, and a few things asked for while reading.

### The Dashboard

- **You choose what is on it, and in what order.** Settings → General → *On the
  Dashboard*: move habits above your tasks, drop a package's card between them,
  or take a section off entirely. The two pickers now sit side by side, because
  they configure the two columns of one screen.
- **Reorder by dragging as well as by the arrows**, on a phone too — the grip
  is a handle rather than the whole row, so the list still scrolls past it. The
  arrows stay as the keyboard's way.
- **Nothing changes until you choose something.** An empty list means the order
  the app ships with, and "Back to the default order" returns to it.

### Manga

- **A shelf on the Dashboard.** Your library drawn as it is on the Library tab —
  covers, the NEW badge, the newest chapter — showing everything or only the
  starred, in the order that tab is using, including its "New chapters on top"
  box. Or pin an order of its own, which then agrees across your devices.
- **Series can be starred**, from the ⋯ on a chapter list, with a *Favourites*
  filter on the Library tab.
- **Chapters are fetched ahead while you read**, one by default, up to three, or
  off. The next chapter opens from this PC rather than from the source. It never
  starts Suwayomi for a guess, and runs only after the chapter you are reading
  has finished downloading.
- **After a chapter with point chapters, Next has a second destination.** From
  chapter 2 the arrow still goes to 2.1; a button beside it goes to 3. Nothing
  can know whether 2 was a compilation already containing them, so both are
  offered. Finishing by the skip marks what it passed over as read.

### Running it

- **The two processes are named.** Task Manager shows *Blue Everything* and
  *Blue Everything Server* instead of two anonymous `node.exe` rows, so
  `Get-Process "Blue Everything*"` answers what the app is costing.
- **Ending the agent and reopening the app now brings it back.** It used to say
  "already running" and do nothing — because it only checked the port, and the
  app is a server *and* an agent. The server then closed itself ninety seconds
  later for the lack of one, so the restart appeared to shut the app down.
- **`Create Desktop Icon.cmd` works.** A stray byte in `create-shortcut.ps1`
  ended a line early, so it made both shortcuts and then died without
  registering the `everything:` link. Shipped broken since 0.2.1.
- **The failed-agent message names the log file again**, for the same class of
  reason — an escape sequence stored as the byte it names. `publish-check`
  refuses both now.

## 0.5.2

Everything in the two improvement notes, plus two asked for alongside them.

### Notes

- **Folders can be deleted on a phone.** Folder rows carry a ⋯ with the same
  choices right-click always gave. These rows are the only folder navigation
  there is on touch, since the tree beside them is off screen.
- **Text no longer overlaps when scrolling.** The folder tree was sticky at
  every width; stacked into one column it pinned to the top and drew its hint
  line and tag chips through the note cards — measured at 375px as a 134px
  overlap.
- **Notes opens on "Not in a folder"**, so you see the folders you made rather
  than a flat pile of everything. "All notes" is one tap above it.
- **Tags are a filter that opens when clicked**, shut by default, naming the
  chosen tag while one is active.

### Manga

- **A page that will not load says so and offers to try again**, one page at a
  time. It used to be stored exactly like a page still arriving, so a gap
  looked like a slow connection.
- **Switching a source keeps where you were.** Nothing was ever lost — the
  marker was matched on the source's own id, so a switch silently dropped it.
  It matches on chapter number now. The page within the chapter is not carried
  across, because another copy paginates differently.
- **History rows can be removed**, which is the same act as marking a chapter
  unread. A series you are partway through is the saved place instead, so that
  is cleared on its own.
- **Reading privately** (More): chapters are not marked read and your place is
  not saved on this device. What is already recorded is untouched. Saving a
  chapter for offline still writes a file, which the switch says outright.
- **Duplicate chapters collapse to one row per number** — 46 rows where a
  source listed 71. Nothing can know which entry is real and this does not
  pretend to: the rule is the one you have a place in, else the newest upload,
  else the source's own order, and ⋯ turns it off.
- **Back works after "Finished — next chapter" runs out of chapters.** Closing
  the reader that way unmounted it without consuming its history entry, so the
  next back press was swallowed.
- **The chapter number is no longer cut off once a chapter is read.** Reading
  adds four words beside it, and the number was the only part that could
  ellipsis, so it was the part that gave way.

## 0.5.1

All from a second person testing it, which is the only way most of this was
findable.

### Saving chapters

- **An "All" button** beside Next 5 and Next 10. It asks first and names the
  number, because it is the one control here that can commit a few gigabytes in
  one press. One per chapter *number*, so a source listing two editions of most
  chapters does not spend half the download on duplicates.
- **A chapter kept on the PC says so.** Reading one while a series is archived
  downloads it — onto the PC — and the row's ✓ went on saying nothing, because
  that tick has only ever meant "in this browser's storage". Reported as the
  tick being broken; it was answering a different question. Rows now read
  `· on the PC`, and the save bar counts both places separately. Merging them
  would make ✓ mean "a copy exists somewhere", which is the one thing it must
  not mean on a phone that has left the house.
- **The Downloads tab says where the files actually are** — this browser's own
  storage, and the separate copy the PC keeps, which nothing in a browser can
  clear. Asked in as many words, and the screen could not answer it.

### Where a kept series is written

- **The archive folder can be pointed anywhere** (`PUT /api/manga/archive/folder`,
  local-only, absolute paths only). An archive is the one thing here that
  reaches hundreds of gigabytes, and which disk it belongs on is a fact about
  the machine.
- Pointing it at a folder that already holds an archive **adopts** it; pointing
  it somewhere on the same drive **moves** what is there, as a rename, instant
  at any size; across drives it is **refused** with what to do instead, rather
  than starting a multi-gigabyte copy inside one HTTP request.

### Downloading into a folder of your own, on the device

- **Offered on the Downloads tab** where the browser supports it: pages are
  written as ordinary numbered images in `Series/Chapter 0001/001.jpg`, the same
  shape the PC's archive uses, so any gallery app can read them and clearing the
  browser cannot reach them.
- Per chapter rather than per library, so switching only changes where the
  *next* download goes and nothing already saved becomes unreadable.
- **Not verified end to end, and that is stated rather than implied.** On an
  Android 16 emulator the picker opens and the chosen folder is allowed, and the
  promise never settles — after which Chrome refuses every later attempt with
  `File picker already active`. Whether that is the emulator or Chrome on a real
  phone is unknown. It fails safe: with no folder granted, downloads go to the
  browser exactly as before.
- Android refuses the storage root and `Download` itself, so a subfolder has to
  be picked or created.
- Safari has never shipped the picker, so an iPhone is told that plainly instead
  of being shown a button that cannot work.

## 0.5.0

### Back and refresh behave on Android

Reported from a phone: reloading landed you on a different screen, and the back
arrow closed the app instead of going up one.

- **The screen you are on is in the URL** (`#/notes`), so a refresh keeps your
  place and back walks up through the screens you visited before leaving.
- **Back works inside Manga too** — from the reader to the chapter list, from
  the chapter list to the tab, and between the five tabs. Those are the
  package's own navigation, which the app's history had never heard of.
- Back with the menu open closes the menu and goes back one screen. The version
  that closed only the menu had to push a history entry back during `popstate`,
  and Chrome's installed-app host does not count that as somewhere it can go
  back to: the next press shut the whole app.

### Keep a series for good

- **Manga → chapter list → ⋯ → Keep every chapter on the PC.** The whole series
  is saved to this machine's disk, and every new chapter as it is released. It
  is still there when the site is not, and it reads with Suwayomi stopped.
- **It is readable without this app**, which is the point of a backup: ordinary
  folders of zero-padded, correctly-named images, with a `series.json` beside
  them saying what they are.
- Not a cache and not the Downloads tab. Nothing evicts it. **Manga → More →
  Kept for good** shows what is saved, what it occupies, what is downloading,
  and — separately — any chapter that could not be fetched.
- Stopping keeps the files. Deleting them is a separate button that asks first.

### Suwayomi

- **The test suite no longer kills it.** Any second server — `npm run smoke`,
  the dev server, a diagnostic — adopted the running app's Suwayomi and stopped
  it on the way out, mid-use. Ownership is written down now, and a server only
  stops the JVM it started.
- **The status cannot lie any more.** With the JVM gone it went on reporting
  `running` beside `could not reach Suwayomi`, and Start did nothing because it
  believed itself. A `running` claim is checked before it is trusted, and the
  status is read after asking rather than before.

### Setting up

- **Create a desktop icon from inside the app** (Settings → Devices), which
  reports where the shortcut went — the Desktop is not always where you think
  when OneDrive has moved it.
- `create-shortcut.ps1` carried a stray carriage return inside a comment, which
  PowerShell reads as the end of the line: the rest of the sentence was run as a
  command. It made the shortcuts, then died before registering the
  `everything:` link, so the offline screen's **Start it** button has never
  worked on any install set up that way — every release since 0.2.1.
  publish-check now refuses a script carrying one.
- **Tailscale has download links** on the add-a-device guide, and the step says
  whether it is already running on this PC.

## 0.4.2

### Nothing to install first

Found by the first person to try it on another PC: they had to install Node.js
before it would start, and then manga would not run at all.

- **Node.js is inside.** The release zip carries its own Node and every
  dependency; a git clone downloads Node into `runtime\node` on first run. The
  app never uses a Node installed on the PC. The only prerequisite is Windows
  10 or 11, 64-bit.
- **`START HERE.txt`** says what to run, what you need, and how to set manga up.
- **The desktop-icon script works.** `create-shortcut.ps1` could not be parsed
  by Windows PowerShell at all: every script here was UTF-8 without a
  byte-order mark, which Windows PowerShell reads as ANSI, and an em dash inside
  a string became a quote that ended it. All scripts carry the mark now, and
  publish-check refuses one that does not.

### Manga sets itself up

- **Set up manga** is one button. It downloads Java 21 and Suwayomi into the
  app's folder, switches it on, starts it and adds the extension list. The PC's
  own Java is never used — the failure was a PC with Java 17 installed, and
  Suwayomi needs 21.
- **Every Manga tab says so when it is not set up**, with a button that goes
  straight to the setup card, which opens itself.
- **Failures say what to do.** An old Java, an installer chosen instead of the
  jar, a port in use and running out of memory are each named with their fix;
  anything else has **See the log** on the card, and **Open in Notepad** on the
  PC. The same for the update log.
- **Suwayomi's first start no longer times out.** It downloads its own web
  interface and a 260MB component before answering; the launcher now waits for
  90 seconds of silence rather than 90 seconds in all.
- **Manage extensions opens on the full list** straight after setup, instead
  of an empty page with a Refresh button to find.
- **Only the app's own folders are searched for a Suwayomi jar.** Searching
  Downloads is what offered the `.msi` installer, which is not a jar; a path
  that is not a `.jar` is now refused with that reason.

## 0.4.1

### Releases, and updating without losing anything

- **Every version tag builds a release.** `.github/workflows/release.yml` runs
  the checks on Windows, builds the app and publishes
  `Blue-Everything-<version>.zip` with this changelog's section as its notes.
  Unzip it, install Node 24+, and double-click `Blue Everything.cmd`.
- **`Update Blue Everything.cmd`**, and **Settings → Packages → Check for
  updates → Update now**. Your database, settings, installed packages and the
  agent's token are backed up to `backups\` first and never replaced. A git
  clone pulls; an unzipped release downloads the new zip and replaces only the
  files the app ships, removing any the new version dropped.
- **The last ten chapters opened are kept on the PC**, so going back to one is
  instant and works with Suwayomi stopped.

## 0.4.0

### Manga, as a package

A new shipped package, `packages/modules/manga`: follow series, read them, and
be told when a chapter lands — at a stopping point, like every other nudge.

- **Sources through Suwayomi**, which the app can start and stop for you, only
  while you are using it, and which goes when Blue Everything does. Extensions
  install from inside the app. Suwayomi is a separate download and needs Java.
- **A reader laid out like a reading app**: pages fill the screen, controls hide
  after a few seconds and come back on a tap, a strip of page thumbnails, and a
  gear for brightness, page width and the hide timers. The arrows move between
  chapters.
- **A library of covers**, three across on a phone, with a NEW badge counting
  the chapters to catch up on. Sort by last read (new chapters on top, if you
  like), most to catch up on, last updated, title or recently added; filter by
  new chapters, a source that is not answering, no source yet, or a genre.
- **Browse** your sources: popular, recently released, and a search across all
  of them grouped by series, with adult titles hidden unless you say otherwise.
- **Compare one series across every source**, and say whether a source that
  claims to be ahead really is.
- **History and Downloads tabs.** Chapters save to the device and read offline.
- **Bring a library in from Manga Reader** (iOS) by its iMazing app backup:
  favourites, what you read and where you were, then each series looked for on
  your installed sources by its exact title.
- **The last ten chapters opened are kept on the PC**, so going back to one is
  instant and works with Suwayomi stopped.
- New-chapter notifications, and a task per chapter, are each a switch.

### The rest of the app

- **The whole app works offline.** Every screen opens with what the device last
  saw, under a banner saying so; changes queue and are sent when the PC answers.
- **The phone opens on a home screen** of every part of the app as a tile.
- **The tray icon is the app.** When it goes — stopped, crashed, killed — the
  server and Suwayomi go with it, rather than running on with nothing on screen.

## 0.3.2

### Notes, rebuilt as a linked notebook

- **`[[Wiki-links]]`, and a panel saying who links back.** A backlink is quoted
  with the line it appears in, so the list says *why* something links here rather
  than only that it does. Links are matched case- and punctuation-insensitively,
  so `[[reading LIST]]` finds "Reading list".
- **A link to a note nobody has written yet still works** — it is drawn dashed,
  and clicking it creates that note. The panel underneath lists every such link,
  which is the notebook telling you what it is missing.
- **Folders, as a tree in the sidebar**, with a whole folder renameable at once.
- **`#tags`**, counted in the sidebar and clickable to filter. Read out of the
  body rather than stored separately, so there is nothing to keep in step — and
  deliberately not read out of headings, URL fragments or code.
- **Full-text search** across every note, debounced so the list is not refetched
  per keystroke.
- **A graph view.** Hand-drawn SVG like the gauges and the weather chart, with a
  layout seeded from each note's id so the same notebook always draws the same
  shape — a graph that rearranges itself nightly is most of the point lost. A
  note nothing links to is hollow rather than a different colour, the same
  distinction the `unknown` presence dot draws.
- **Images and attachments**, dropped or pasted into a note. Fetched with the
  bearer token and wrapped in an object URL, exactly as the habit pictures are,
  because an `<img src>` under `/api/` sends no token. SVG is deliberately not
  an allowed type.
- **The editor is one box, not a split view.** The note is rendered until you
  click into it. Obsidian's two-pane view is the thing most people turn off
  first: two copies of one note competing for the width.
- **Autosave**, debounced, and flushed on the way out so closing mid-sentence
  keeps what you typed.

### Bringing notes in from somewhere else, and taking them out

- **Fourteen formats read**: Obsidian vaults, Notion, Evernote `.enex`, Google
  Keep, Roam, Logseq, Joplin `.jex`, Bear, Standard Notes, Apple Notes,
  Markdown, Word, CSV and plain text. The format is **detected from the
  contents**, not from a dropdown asking you to know what your own export is.
- **Two-phase, like the vault's password import.** The first call reports what it
  found and writes nothing, so a wrong guess costs a click rather than a thousand
  rows. Imports land in a folder you name, because a folder can be taken apart
  afterwards and a merge cannot.
- **Six formats written**: an Obsidian vault, Markdown, plain text, CSV, PDF and
  Word. The vault is a real one — unzip it into Obsidian and the `[[links]]`
  work, because they were Obsidian's syntax all along.
- **No new dependencies.** The PDF writer, the `.docx` writer and the zip
  *writer* are hand-rolled, the same call the PNG encoder, the WAV writer and the
  zip reader already made. One parser feeds the screen, the PDF and the Word
  file, so an export cannot drift from what you were looking at.
- **What each format loses is said before you pick it**, rather than discovered
  on opening the file — PDF and Word flatten links, CSV and text flatten
  formatting, and the PDF can only draw Latin alphabets.

### The Notes screen uses the window

- **The editor column was 172px wide at a 1280px window.** `.app` is capped at
  720px — a reading width chosen for a task list — and three columns were being
  folded into it, so the Markdown box came out about twenty characters across.
  The Notes screen lifts the cap, the way the Dashboard's second column already
  does.
- **No replacement cap.** A bigger fixed number is still fixed: 1700px on a
  3440px monitor leaves 1500px of nothing. The page is uncapped and the sidebar
  and list `clamp` instead, so they grow with the window and stop, and the note
  takes everything left. Measured: the editor column 172px → 505px at 1280,
  and the page fills a 2560px window edge to edge.
- **The prose is what has a measure, not the page** — paragraphs, headings,
  lists and quotes cap at 90ch, while tables, code blocks and images take the
  whole column. The box you *type* in has no cap at all, because a wrapped
  Markdown table stops looking like a table.
- **Backlinks sit beside the note when the card is wide enough**, in the space
  the prose was leaving blank, instead of underneath where a long note pushed
  them off the bottom. A container query rather than a media query: the drawer
  narrows that card without the window moving.
- **The editor header is one row** — title, folder, Edit, Delete. It was two
  rows of one field each, which put Delete against a text box and read as though
  each button acted on the field beside it.

### The menu can be put away, and you choose when it docks

- **It can be hidden at every width now.** The toggle only appeared on narrow
  screens, so on a desktop the menu was permanent furniture — 260px you could
  not reclaim while reading something that wanted it.
- **The ☰ is pinned to the top-left of the screen and never moves.** In the page
  header it travelled with the content — docked, the header starts 260px in and
  is centred in the rest, so toggling the menu slid the button up to 260px
  sideways and you had to go and find it again. It is the same place in every
  state now, which is what lets you hit it without looking.
- **"Blue Everything" sits on the button's line** in the drawer, derived from
  the button's own offset and height rather than a hand-tuned number.
- **The screen title only steps aside where the button would actually sit on
  it** — otherwise it stays lined up with the cards below it, which on a wide
  screen is what a heading needs.
- **When it docks is a setting**, and the default moved from 900px to 1200px.
  900 was the answer to "is there room for a drawer beside a task list"; a
  screen with columns of its own is squeezed well above that. Four named widths
  — *Early*, *Balanced*, *Late*, *Never* — rather than a number nobody can
  reason about, and *Never* is a real choice.
- **Whether it starts docked is a setting too.** Hiding it by hand stays
  temporary and comes back next launch: the setting says how the app opens, the
  button says what you have done since. An unrelated save can no longer snap it
  back open, which took a guard — the shell reloads settings on every change
  announced anywhere in the app.

### The folder tree folds up

- **An arrow beside every folder that has something inside it**, and only those
  — a leaf keeps the space so names stay lined up.
- Collapsing takes *every* descendant with it, not just the children.
- **It is sized to paint like a `>`**, which takes a larger font-size than the
  text beside it — a triangle carries about a quarter less ink than punctuation
  at the same em.
- **Remembered between visits**, per device, like the collapsed voice sections.

### Folders show up among the notes

- **Standing in a folder, the list leads with the folders inside it**, then the
  notes — folders first, as a file manager orders them.
- **They do not look like notes.** A note row is a padded card with a title,
  preview and date; a folder is a single short line on a lighter surface with a
  glyph, a count and a chevron. 40px against 77px.
- One level down, not every descendant — the sidebar is where the whole tree is.
- **"Not in a folder" gets them too**, because the root is a real place; *All
  notes* does not, and a search hides them.
- It matters most on a phone, where the sidebar is off-screen: these rows are
  the first folder navigation that works on touch.
- They take drops, can be dragged, and carry the same right-click menu.

### The right-click menu had no background

- **`--card` was used by nine rules and defined by none.** An undefined custom
  property makes the whole declaration invalid, so those were not the wrong
  colour — they had *no background at all*: the right-click menu, the gauge
  track, code blocks, the live thumbnail and four hover states, all with the
  page showing straight through them.
- All nine now use `--surface-raised`, which is what the name was reaching for.
- **The build refuses a `var(--x)` that nothing declares**, so the next typo in
  a property name stops the build instead of quietly removing a background.

### New asks what kind, and folders can be empty

- **New** offers *Note* or *Folder*, from a list built to grow — a template or a
  note from the clipboard is one entry rather than another button in the corner.
- **A folder can now exist with nothing in it.** It used to be nothing but a
  path prefix on notes, so "new folder" had nowhere to put the answer. Made
  folders are recorded and shown at zero; ones that appear because a note is
  filed there still need no record, and the notes always win on the count.
- **The name is typed in the tree**, indented where the folder is about to
  appear, rather than in a dialogue sitting in front of it. Enter commits,
  Escape cancels.
- **Right-clicking a folder greys nothing out.** "Delete folder" means two
  different things and only one can be undone, so a folder with something in it
  offers both: *Keep the N notes, remove the folder*, which moves them up a
  level, and *Delete folder and N notes*, which asks first.

### "Not in a folder" showed every note

- It took the same "and everything under it" rule as every other folder — and
  everything is under the root, so the condition dropped out entirely and the
  two entries in the tree rendered identical lists. The root now means notes
  filed nowhere; *All notes* remains the separate question.

### Drag notes and folders about, like a file system

- **Drag a note onto a folder** to file it, **a folder onto another** to move it
  with everything underneath, and either onto **Not in a folder** to take it back
  out. "All notes" is not a target — it is a filter, not a place.
- **Moving a folder needed no new endpoint.** A folder is a path prefix on
  notes, so moving `a/b` into `c` renames that prefix to `c/b` and every note
  under it follows in one update.
- **A folder cannot be dropped inside its own descendant**, onto itself, or
  where it already is. The first is the one that matters: it would rewrite every
  path under the folder to a prefix that is itself about to move, which does not
  error — it silently mangles the tree. Illegal targets never light up and never
  take the drop.
- **Mouse only for now.** HTML5 drag and drop does not exist on iOS, so on the
  phone a note is still moved by typing a path in its folder box, and a folder
  cannot be moved at all.

### The notes columns measure themselves, not the window

- **Whether three columns fit is now asked of the space they have**, not of the
  window. It was a viewport media query, which could not see the menu — so at a
  1250px window with the menu docked the notes screen had 990px and still drew
  three columns, and collapsing the menu handed back 260px without changing
  anything.
- Measured at one fixed 1150px window: menu docked → 851px → **one column**;
  menu collapsed → 1126px → **three columns**. No media query can tell those
  apart.
- The threshold moved from 1100px of window to **900px of content**, because the
  old number had the menu's width baked into it.

### On a phone, a note is its own screen

- **Opening a note used to scroll you to the bottom of the page**, below the
  sidebar and the whole list, because one column meant everything stacked.
- Below the breakpoint the list and sidebar now step aside and the note takes
  the screen, with a **Back** button. Nothing is unmounted, so going back is
  instant and the list keeps its scroll position and search text.

### Two things this turned up

- **Opening a note rewrote it.** The autosave's "have I written this already"
  ref started empty, so the first debounce fired 700ms after *opening* a note and
  saved it unchanged — bumping its timestamp and shuffling it to the top of a
  list sorted by that. A notebook that rearranges itself as you read it is worse
  than one that saves late.
- **Notes is the one core screen that is now fetched rather than bundled.** It
  carries a Markdown parser, a renderer, a graph and fourteen importers' worth of
  transfer UI, and it put 8KB gzipped into the eager bundle — the same 9.5KB the
  friends panel nearly cost, arriving by a different door. It has its own chunk
  and its own Suspense boundary now, like a feature's screen: 100.4KB back down
  to 93.3KB, against 92.6KB before any of this.

### Notifications and exclusive fullscreen

- **A popup no longer knocks a game out of exclusive fullscreen.** It was never
  stealing focus — the window refuses it every way Windows offers. Exclusive
  fullscreen owns the *display*, so drawing anything above it breaks the mode and
  many games respond by minimising. The popup now appears on a monitor the game
  is not using.
- **Borderless is untouched**, because it is already composited and there is
  nothing to break. A screen you pinned deliberately still wins.

## 0.3.1

### A Games tab

- **Settings → Games**: whether to notice games at all, whether one may be
  interrupted, and the list of everything this PC has been seen running.
- **The list fills itself in.** Rows appear because the agent saw a process run
  or an app take the screen — the game list used to be a constant in the agent's
  source plus an array in a config file, and a fullscreen app was written to a
  console log and nowhere else.
- **A fullscreen app is listed but not called a game.** Films and browsers go
  fullscreen too, and guessing wrong means silently holding nudges back.
- **Per-game "interrupt me during this one"**, three-state: yes, no, or follow
  the setting above. The most restrictive running game wins — being interrupted
  mid-match is the failure this app exists to prevent.
- **The Voice screen has tabs.** *General* is what you open it for — on/off,
  whether it is hearing you, the microphone, and the wake word. *Settings* holds
  everything set once and left. *Commands* is the phrase list.
- **The wake word appears on both General and Settings**, as one component
  rendered twice rather than two copies that could drift.
- **"Listen now" can work while voice is off**, as a toggle beside the shortcut.
  It is push-to-talk: voice stays off and the wake word stays silent, and the key
  opens the microphone for one command before closing it and giving back the
  ~123MB of speech models.
- **Number-pad keys work as shortcuts** — `ctrl+alt+numpad5` and the rest. They
  follow Num Lock, and the field says so.
- **A Record button** captures the combination you press, beside the text box for
  the ones a browser never sees (`ctrl+w`, `alt+f4`, anything with the Windows
  key).
- **The syntax is written under the field**, rather than left to a placeholder.
- **Two keyboard shortcuts for voice.** One turns it on and off — the thing a
  microphone can never do for itself — and one starts listening without the wake
  word. Both system-wide, so they work from inside a game; neither set by
  default, because registering one takes that combination from every other
  program on the PC.
- **A shortcut another program already owns says so**, rather than silently doing
  nothing.
- **The away timer is on the Dashboard panel as well as the tab**, and shows for
  people linked across two services — the clock follows whichever account knew
  the status, not the one supplying the name.
- **The friends list says how long somebody has been away** — `· away 25m`,
  coarse on purpose and hidden under five minutes. Measured from when the app
  first noticed the state, so it is a lower bound rather than a claim.
- **A friend's status now goes off, while their name keeps.** Somebody was still
  shown playing a match hours after the Riot client had been shut. A state
  nothing has confirmed for three minutes decays to "cannot tell" — a hollow
  ring, sorted last, and left out of the Dashboard panel — while the row itself
  stays, so quitting a game still does not empty your friends list.
- **A local client that is open but not answering says so.** Riot's launcher runs
  while League does not, and the card read "Client running, last checked just
  now" over exactly that.
- **A stopped agent is started from the app.** The Voice screen said "Start it
  with Blue Everything.cmd"; there is a **Start it** button there now. It starts
  only the agent — the server is not restarted, because it is not the thing that
  stopped.
- **The Voice screen no longer names a .cmd file anywhere.** The stale-server
  card offers the Restart button instead of printing two file names.
- **Steam games start through Steam.** Running `Warframe.x64.exe` answers "start
  warframe from launcher" and quits; the app now records
  `steam://rungameid/230410` beside the path and uses it instead. Found
  automatically from the `appmanifest` beside the game, and pasteable by hand on
  the Games tab for anything it cannot work out.
- **Voice can start a game or an app.** A new command kind, whose target names a
  row on the Games list rather than a path — so what a mis-heard phrase can start
  is bounded by what this PC has already run on its own. A path typed as a target
  is refused outright rather than merely failing to match.
- **Borderless games are found now.** Discovery hung off Windows' *exclusive*
  fullscreen flag, which borderless never sets — so most of a library was
  invisible. It uses window geometry instead (a maximised window still does not
  count, since it stops at the work area), plus the install path.
- **A game under Steam, Epic, Riot, GOG or Xbox is switched on for you.** Filling
  the screen only gets something listed — films and browsers do that too — but an
  executable living in a game library is a game whatever shape its window is.
- **The Windows desktop is no longer listed as a game candidate.** The shell's
  desktop window covers its whole monitor by definition, and is the foreground
  window every time you alt-tab out of a game.
- **No game names ship with the app.** A row means "this ran here". The built-in
  names still exist so a game is *recognised* the first time it runs, but they
  never create a row — a list of titles you may not have installed buries the
  two you do. Migration `0043` removes any that were seeded.
- **Run and Show folder** on each row, using the path the agent read from the
  running process. The path is never taken from the caller, so this can only
  start something this machine has already started by itself.
- The agent takes its list from the server now, so unticking something takes
  effect rather than waiting for a restart. It costs no queries per poll and the
  list is fetched only when its hash moves.

## 0.3.0

Packages you can install, delete and restart into — and everything optional in
the app moved onto that footing. Weather is the first thing built *as* a package
rather than migrated into one, which is what makes it the honest test of whether
the rest was worth doing.

### Install a package the way you would a texture pack

- **`modules/` at the repo root**, one folder per package, listed under
  **Settings → Packages → Installed**. Drop a `.zip` on the page, open the
  folder in Explorer, switch one on, delete one from disk.
- **A built-in feature could never work this way.** `FeatureSpec.owns` shows one
  is up to three folders across three workspaces — the vault owns a server
  folder, a web folder and the whole extension — so there is no single directory
  to open or delete. A module is *defined* as one folder; that constraint is the
  whole feature. The screen says **Built in** and **Installed** rather than
  putting a "Remove" button against the vault that could not work.
- **The texture-pack comparison breaks in one place, and the screen says so.** A
  resource pack is data; a package here may be code, imported into the server
  process with the database and the machine. There is no sandbox. The warning is
  above the drop zone rather than in a README, and a package arrives switched
  off — running code that came from outside should be a decision.
- **A hand-rolled zip reader**, no dependency, the same call the PNG encoder and
  the WAV writer make. It reads the central directory rather than the local
  headers, which are allowed to carry zeros when the streaming bit is set.
  Refuses zip slip in both spellings, checks declared sizes before inflating so
  a decompression bomb cannot expand, verifies the CRC, and refuses ZIP64 and
  encryption by name. A wrapping folder is stripped when every entry shares one,
  since archives are made both ways.
- **A broken package is listed with its problems, never hidden.** Dropping a bad
  zip and seeing nothing happen is indistinguishable from the drag not working.
- **Installing, switching, removing and opening the folder are local-only**, and
  the gate was proved over a real socket with hand-written HTTP — `Host` is a
  forbidden header for `fetch`, which drops it silently, and the smoke suite
  disables auth entirely, so neither could test the vector that matters.
- `npm run modules-check -w @everything/server`, including a zip built by
  `Compress-Archive` — a hand-rolled parser tested only against a hand-rolled
  writer proves the two agree, which is worth much less than it looks.

### A package can draw its own screens

- **A package can add a tab and Dashboard panels**, not just endpoints. Declared
  in `module.json`, drawn by one self-contained JS file the app fetches and
  imports at runtime.
- **Fetched with the device token and imported as a blob**, because neither
  `<script src>` nor a URL import sends an Authorization header — and unlike the
  icons and the tones, a package's code is not something to put outside auth on
  a server that binds `0.0.0.0`.
- **React is handed to the package rather than imported by it**, so there is one
  copy on the page and hooks work. A package bundles nothing.
- **A broken package cannot take the app down** — which is the case that matters,
  since it would otherwise be one you could not reach the screen to uninstall.
  The failure renders as a banner naming the package and quoting the error.
- A glyph is now taken as one *grapheme*: the first version truncated 👨‍💻 to 👨.

### One timer instead of two, if you want

- **"Use this after a miss too"** under the follow-up slider. Ticking it hides
  the retry card and uses one number for both.
- A real stored flag rather than inferring it from the two numbers matching —
  two settings that happen to be equal is not the same as "keep these together".
- **The retry value is left alone while it is ticked** and resolved on read, so
  unticking gives back the number you chose. Verified: 12s, ticked, follow-up
  moved to 9, unticked, still 12s.
- Hidden rather than disabled: a disabled slider showing a number that is no
  longer in use would be the worse lie.

### See what the recogniser can actually hear

- **Voice → "Everything it can hear"** lists the whole grammar, collapsed, with a
  count — 136 words on this install.
- **Grouped by where each word came from**: the wake word, your decoys, the words
  you typed, the forms it generated for itself, and the counting words it always
  includes. The provenance is the point — "drank" being generated rather than
  typed is the sort of thing that explains a baffling transcript.
- The groups partition the grammar exactly, which `voice-check` asserts: a list
  that quietly omitted part of it would be worse than no list.
- Words the speech model cannot pronounce are marked, reusing the warning the
  wake word and phrases already had.

### Stop things that are not the wake word from waking it

- **A list of words that keep setting it off**, on the Voice tab. They go into
  the wake grammar so the recogniser has somewhere better to put that sound —
  measured with `wake-falsing`: 1/14 false wakes down to 0/14, both real wakes
  still firing. They are never matched against and can never trigger anything.
- **Confidence gating was measured and rejected.** Per-word confidence is now
  available, and in grammar mode it is 1.00 for everything — a forced match and
  a real one score identically, because inside a closed grammar the chosen path
  is the only path. `npm run wake-confidence` shows it.
- **A generic word list was measured and rejected too.** 108 common English
  words changed nothing; the competitor has to actually sound like the wake
  word. That is why this is a list you fill in, and why it is cheap.
- A decoy the model cannot pronounce gets the same dictionary warning a phrase
  does, since Vosk drops unknown words without a murmur.

### Tap the number on the Habits screen to edit it

- The value between − and + is now a button; pressing it turns it into a box.
  Correcting "nine, not two" no longer means pressing + seven times.
- A gauge takes a level and records **no entry** — pressing + is a completion,
  typing 80 is a correction, and filing one as the other would put a tick in the
  history for something you never did.
- A count moves the entries themselves, newest first, splitting one whose count
  is above one — which "I drank three waters" creates.
- Enter commits directly rather than relying on the blur it causes: an unfocused
  document dispatches no focus events at all, and phone keyboards vary. The blur
  is still a fallback and cannot double-commit.
- An emptied box does not wipe the tally, letters are filtered as you type, and
  the button and box share one width so the stepper never jumps.
- **A failed save says so.** It was swallowed, which is how "I pressed Enter and
  nothing happened" got reported: the route was new, the app had not been
  restarted, and every save 404'd in silence.
- The control moved to the top level. Defined inside the row it was a new
  component type every render, which would remount the input mid-typing.

### Weather

- **A Weather tab and a Dashboard panel**, from Open-Meteo — no account, no key,
  nothing to set up but the place you are in.
- **Two settings: "Once a day" or "Only when I ask."** The first is a staleness
  window rather than a timer: reading the weather refreshes it if it is a day
  old, so opening the tab five times costs one fetch and a PC left alone costs
  none. Manual mode never fetches on its own — `weather-check` asserts that for
  a reading never taken and one a month old.
- **The Check now button is always there**, in both modes, on the tab *and* the
  panel — having to open a settings screen to press it would make manual mode
  not worth choosing.
- **The last reading is kept and its age is always shown**, so manual mode is a
  usable screen rather than a blank one. A failed fetch is stored beside the
  reading it could not replace: you get yesterday's weather and the reason.
- Search for a town rather than typing coordinates, with the candidates listed —
  Philadelphia alone returns five, in two states.
- The first thing built *as* a package rather than migrated into one, and it
  needed no change to core.
- **An hourly temperature graph** on the Weather tab: twenty-four hours as a
  line, with night shaded, rain as bars under it, and a glyph per labelled hour.
  Hand-drawn SVG — 3.1KB gzipped, loaded only when the tab is opened.
- **It fits at every width, with no scrollbar.** The box is measured and the SVG
  drawn at exactly that width, text at a fixed size — all 24 hours always
  plotted, with fewer of them *labelled* when there is less room (12 at 1280px,
  8 at 375px). `min-width: 0` on the wrapper is what lets a flex child shrink
  below its content, which was the scrollbar.
- **Night is darker than day now**, which was backwards: the band was a neutral
  grey, and grey over a dark card is lighter than the card.
- Finding "now" in the forecast is a string match against what `Intl` says the
  time is *there*, not date arithmetic: Open-Meteo's timestamps carry no offset,
  so parsing them locally is right in Philadelphia and five hours out in London.

### Everything deletable is a package, and there is a Restart button

- **The vault, voice and integrations have moved** into `packages/modules/`
  alongside push. All four appear on the Packages tab with a Remove button, a
  size, and their own version. Deleting one takes it out of the app.
- **Shipped packages are deletable after all.** The first version refused, on the
  grounds that the folder is part of your checkout — but "the folder is gone and
  the app says not installed" has been one of this project's three documented
  levels from the start, and `features-check` already proves every one survives
  it. The row says which cost you are paying: `git checkout` brings a shipped one
  back, an installed one needs the zip again.
- **A Restart button**, in the banner that appears whenever something is added,
  removed or switched. Registered in core *before* any package loads, reads no
  database and no manifest, and answers before restarting rather than trying to
  report an outcome from a process that is being killed — because the whole point
  of it is the case where a package has broken something else.
- **A shipped package keeps its compiled UI**; only downloaded ones are loaded at
  runtime. Vite globs `packages/modules/*/web/` from outside its own root, which
  it turns out it will do, so the vault and Connections screens are bundled
  exactly as before — just from a folder you can delete.
- **`@everything/server/module-api`** grew to ten exports: the whole schema (a
  package owns no tables — migrations are a linear journal), plus the two
  opaque-slug parsers core owns and a package gives meaning to.
- `features-check` now drives packages through `modules.json` rather than
  `FEATURES`, and proves each of the four can be **deleted from disk** with the
  server still booting and the other three unaffected.

### Four things that went wrong, all worth knowing

- **`modules/` in `.gitignore` matched `packages/modules/` too.** A pattern with
  no leading slash matches at any depth, so the moment the vault, voice and
  integrations moved, git stopped seeing them. Anchored to `/modules/` now. An
  ignore rule that matches too much fails exactly like one that matches too
  little: silently, in the direction you were not looking.
- **The smoke suite deleted the vault.** It sent `DELETE /api/modules/vault`
  expecting a refusal — true while the vault was a reserved *feature* id, false
  the moment it became a package. The suite now names only ids that can never be
  real, and asserts at the end that it deleted none of the shipped packages.
- **The repo root was counted by hand a third time and got wrong a second
  time**, disabling the very Restart button that is meant to always work.
  `paths.ts` owns every path now.
- **The voice models' ignore rule named the old folder** and stopped matching
  when voice moved — the exact failure the comment above it warned about.

### Phone notifications is a package now

- **Two module roots.** `packages/modules/` ships with the app and is committed;
  `modules/` holds what you installed and stays gitignored. Moving a first-party
  feature into the ignored one would have deleted it from the public repo.
  Shipped is scanned first, so a downloaded folder cannot shadow a real one.
- **`@everything/server/module-api`** — the stable surface a server-side package
  imports instead of reaching into the server's own source with `../../`. Eight
  exports, arrived at by counting what the four removable features actually use.
- **`push` moved out of the feature manifest** into `packages/modules/push/`, and
  loads through the package loader. It shows as built-in on the Packages screen,
  switchable but not removable — deleting it would mean deleting part of your
  checkout.
- **Your switch survives the move.** A shipped package defaults on, so a
  `push: false` would otherwise have turned notifications back on for anyone who
  had silenced them. The old key is read once and carried into `modules.json`.
- `vault`, `voice` and `integrations` have **not** moved. Their browser halves
  are compiled into the PWA bundle, and a package's must be one self-contained
  file — see `CLAUDE.md` for what each would cost.

### Two Windows details, each found by hitting it

- **A byte-order mark is now stripped before every hand-edited JSON parse.**
  PowerShell's `Out-File -Encoding utf8` writes one and `JSON.parse` refuses it,
  reporting `Unexpected token '﻿'` — an invisible character. This covers
  `features.json` too, where a BOM stopped the server booting.
- **A `.js` file under `modules/` is CommonJS**, because Node resolves
  module-ness from the nearest `package.json` upward and the nearest above
  `modules/` is the repo root. A package written the obvious way died on its own
  first `export` with an error naming neither the package nor the cause.
  Installing now writes `{"type":"module"}` when a package ships no
  `package.json`, and never overwrites one that does.

## 0.2.3

Twitch and a Live tab, a side column that stacks, a presence state that stops a
friend being mistaken for available — and two vulnerabilities found by auditing
this release rather than by anything going wrong.

### Security

- **Reflected XSS on the OAuth callback, fixed.** The provider's `error` and
  `error_description` were interpolated into hand-built HTML on an
  unauthenticated route — same origin as the device bearer token in
  `localStorage`. Confirmed live before the fix: 200, `text/html`, script intact.
- **Path traversal on the habit picture, fixed.** `habit-${id}.png` put the id
  in a filename, and the `habit-` prefix is its own path segment, so `..` after
  it climbed out of `data/`. It read `data/avatar.png` and then a file outside
  `data/`. Guarded at the path helper, not the route.
- Both are covered by `smoke` now, along with an assertion that an ordinary id
  still reads its own picture.

### Twitch, and a Live tab

- **Twitch connects**, bringing two things: the channels you follow, which join
  the Following tab, and which of them is on air.
- **A Live tab** on Connections, between Friends and Following — the same shape
  of question as Friends, and news in a way Following is not. A **Who is live**
  panel for the Dashboard's side column alongside it.
- `GET /helix/streams/followed` answers the whole question in one request, which
  is what makes any of this affordable.
- **YouTube is not on that tab.** There is no endpoint for "which of my
  subscriptions are live"; the only route is `search.list` per channel at 100
  quota units against a 10,000/day default, so one sweep of 408 subscriptions
  costs 40,800 units — four times the day, for one refresh, and it would take the
  playlist and Following syncs with it. The reasoning is in `CLAUDE.md` rather
  than on the screen: a permanent block explaining a service that will never
  appear is a tax on every visit to a tab about Twitch. `integrations-check`
  asserts YouTube's absence, not a count of one — a second service that can
  genuinely answer this is a change to welcome.
- **`live` is deliberately not a flavour of `follows`.** Following is a standing
  fact about you; being live is a fact about them that is true for an evening.
  So `replaceLive` deletes and re-inserts where `replaceFriends` upserts and
  prunes — nothing points at a live row, while churning a friend's key once
  destroyed the links joining their accounts.
- **The first provider here that genuinely needs a client secret.** Twitch has
  never shipped PKCE for the authorization code flow, so `pkce: false` is a
  declaration rather than an omission and the card has a second box.
- Refreshed on read at a 30-second window rather than the friends list's 60: a
  stream that ended three minutes ago is a link to a channel that is not on.
- Twitch shipped wearing YouTube's 📺 for about ten minutes. The glyph is how a
  row is picked out of seven at a glance, so `integrations-check` now asserts
  they are all distinct.
- **The redirect URI default is per-provider now.** `OAUTH_REDIRECT_BASE` was one
  global string defaulting to the loopback IP, because Spotify and Google stopped
  accepting `http://localhost`. Twitch is the other way round — it documents
  `http://localhost:PORT` and its console refused the numeric form — so no single
  value served both. `oauth.loopbackHost` says which spelling a provider wants; a
  base set by hand is still used exactly as typed.
- The setup steps warn that "Redirect URIs must use HTTPS protocol" is *also*
  what the Twitch console says for a blank row in the redirect list. Which means
  it is unproven whether the IP literal was ever really the problem — only that
  `localhost` works and is documented.
- **`scope` is a string in RFC 6749 and an array at Twitch**, so
  `token.scope.split(' ')` threw after the token had already been issued — the
  connection failing at the last step with an error naming a string method.
  `TokenResponse.scope` is the union now and one helper normalises it; an absent
  or empty value falls back to what was asked for, since several providers omit
  it on a refresh.
- **Star a live channel**, and a control in Settings to narrow the Dashboard
  panel to starred ones. The Connections tab always lists everybody; only the
  panel filters, so the endpoint returns everything and carries the scope.
- The star is a flag on `follows`, so unfollowing takes it away and an ordinary
  sync does not. Found on real data: it needs a `follows` row to exist, and the
  live list is what people open while the followed list waits for a manual sync
  — so 21 live channels had a star that refused all of them. `syncLive` now
  syncs the followed list once when it has never synced.
- The panel subscribes to `settings` as well as `integrations`; without it,
  changing the scope left an open Dashboard on the old filter.
- Two empty states, since a narrowed panel showing nothing while four people are
  live is not a quiet evening — it says which of the two it is.
- **The side column holds several panels now**, one under the other, in an order
  you set with ↑/↓ — the same idiom the Habits screen reorders with. Backfilled
  from the single choice, and `dashboard_panel` is still written as the first
  entry so a PWA older than the column still draws something.
- Each panel gets its own Suspense boundary rather than one around the column:
  they are separate chunks and a shared boundary would hold all of them back
  until the slowest arrived.
- **A state for playing but away.** Steam and Riot both report "in a game" and
  "idle" separately, and both were collapsing them — the game was checked first
  and the availability discarded, so somebody AFK mid-match showed the same blue
  dot as somebody at the keyboard. Reported the only way it could be: a friend
  was mistaken for available. Two of four apparently-available people on the live
  list turned out to be AFK the moment it was fixed.
- Drawn as the away yellow with a ring of the in-game blue: the fill is the half
  that matters, since reading blue as "available" was the whole mistake.
- Migrations `0037`–`0039`.

## 0.2.2

Coursework arrives on its own, habits stopped being only a counter, and the
Dashboard gained a second column. Every item below was found or confirmed by
running the app rather than by reading about it — several of them are bugs the
first version of the same feature shipped with.

### Canvas

- **Coursework becomes tasks the nudge engine can hold.** Assignments, quizzes
  and graded discussions with a due date, read from `/api/v1/planner/items` —
  the same planner the Canvas dashboard draws, so it has already decided which
  courses are current, and it carries the submission state.
- **A deleted task stays deleted.** `integration_task_links` remembers that an
  item became a task even after the task is gone. Deduplicating against `tasks`
  itself — which a `(source, source_id)` unique index would give you — recreates
  something you deliberately threw away on the very next sync.
- **Afterwards only the deadline is carried across.** Extensions happen weekly
  and a stale `dueAt` makes the engine wrong; a title you renamed is yours, and
  nothing here could tell "you renamed it" from "they renamed it". Compared
  against what Canvas last said rather than the task's own date.
- Handing something in on Canvas ticks the task off. Canvas going quiet never
  reopens one you closed.
- **The only background timer in the module** — half-hourly while connected, none
  at all otherwise. A friends list is something you go and look at; a deadline's
  whole job is to reach the queue while you are thinking about something else.
- The token is the whole Canvas account and cannot be scoped, so the setup text
  and the connect form say so. `http://` hosts are refused rather than upgraded.
- Two things this turned up: the api-key connect form was Steam's alone and
  would have shown Canvas a box asking for a Steam profile, and "Services to
  leave out" listed every provider while governing only Friends and Following.

### Habits

- **Three modes, differing in one question — when does this want doing.**
  `target` is unchanged; `interval` is due again a fixed time after the last
  tick, with no target to fall behind on; `gauge` is a level that drains and is
  topped up by doing the thing.
- **The gauge stores a level and the moment it was true.** Everything between
  anchors is computed, so it costs no timer and one write per action. Deriving
  it from the last tick cannot express a gauge topped up twice in a morning, nor
  one neglected a fortnight and then filled halfway.
- Drawn as SVG clipped to the path so a triangle empties to a point, or as any
  emoji, or as **a picture of your own** uploaded per habit.
- **`met` and `wantsDoing` are two questions**, and collapsing them was the
  mistake: a gauge at 20% sat under *Finished today*, a heading claiming you
  were done with something visibly draining. A gauge is never finished; an
  interval habit is finished only if it was done *today* and is not due again.
- **A threshold, so it asks before it is empty** — reminding at empty is fine for
  a glass of water and wrong for a plant. The row carries two countdowns,
  *reminds in* and *empty in*, and shows one when they are the same instant.
- **Say "to max"** and it fills the rest of the way, which is a different number
  in every mode — for a gauge you rarely know how many top-ups reach full.
- The editor says what the numbers mean: how long a full gauge lasts in the unit
  that fits, and the rhythm the drain and fill imply — "about 5 a day to keep
  up" rather than two percentages.
- **Undo on a gauge is not gated on an entry in this period.** For a counted
  habit "nothing to undo" is true about today; for a gauge the level *is* the
  state and it was last filled yesterday. The − button worked exactly once.
- **Recording a completion is one function again.** The voice feature had its own
  copy, identical to the HTTP route until gauge mode arrived — so saying "I drank
  water" logged an entry and left the gauge where it was. The spoken reply came
  from the same place: it said "1 of 16" about something whose whole state is a
  percentage.

### The Dashboard

- **A second column**, holding one thing worth having in the corner of your eye:
  who is online, recent notes, or nothing. Features declare panels in their
  `meta.ts` and export a lazy `panel.tsx`, so core never imports the panel it
  most wants — verified by building the PWA with `features/integrations` gone.
- **Right-click a task or habit** to get to the screen that edits it, with its
  editor open. A text selection still gets the browser's own menu, so copying a
  title keeps working.
- Each person in the friends panel finds themselves in Connections; the panel
  itself links to the setting that decides what the column holds.

### Elsewhere

- **Picking a notification tone plays it.** `TONES` and the WAV encoder moved to
  `shared` so the server can render what the agent plays — byte-for-byte, checked
  across all eight audible tones, rather than a Web Audio approximation that
  could drift. 6ms from selecting to the bytes arriving.
- **A friend row that does not squash.** At 375px the chip and buttons held their
  width while the text was crushed to 32px and 13 of 40 names wrapped; now 214px
  and none. Nothing is hidden — the controls wrap underneath instead.
- **Message** on a friend row opens Discord, via `discord://-/users/<id>` — one
  link the desktop client claims here and the phone app claims there.
- Two stemmer bugs found while checking a voice phrase reached its habit at all:
  English doubles the final consonant before `-ed`/`-ing`, so "sipped" matched
  nothing against a stored "sip" and the grammar was offered "siped", a spelling
  nobody says; and a lone `-s` was stripped from words ending `-ss`, so "press"
  and "pressed" reduced differently. `jog`, `plan`, `stop`, `nap`, `log`, `trim`,
  `pass` and `floss` all failed one way or the other.

### Notes

- Migrations `0033`–`0036`: Canvas task links and `tasks.source`, the Dashboard
  panel setting, habit modes and the gauge columns, and the gauge threshold.
- `packages/extension` still carries a `manifest.json` and no `package.json`, so
  `npm version --workspaces` cannot see it and it is bumped by hand.
- Three things that only presented as "the feature does nothing": hooks written
  below `App`'s early returns took the whole app down with React error #310 on
  the pairing screen; clearing a focus request cancelled the work that request
  had started; and `requestAnimationFrame` does not fire at all when a page is
  not compositing, which broke a scroll *and* the probe measuring it.

## 0.2.1

The app integrations module, as actually used: everything below was found by
running it against a real Steam, Discord, YouTube and League account rather than
by reading documentation.

### Riot

- **The friends list never reached the database.** `localPresenceSchema` reused
  `friendSchema`, which requires a `provider` on every row, while the agent named
  it once on the envelope where it belongs. Every report carrying actual friends
  was rejected 400 and only the empty ones landed — and both paths that send an
  empty list are failure paths, so the screen showed a stale connection error
  while 164 live friends sat in the agent's log as identical zod issues.
- **Game modes are asked of the client, not guessed.** `RANKED_SOLO_5x5` and
  `CHERRY` reached the screen verbatim. A hand-written table got two of seven
  live friends wrong; `/lol-game-queues/v1/queues` calls `KIWI` *ARAM: Mayhem*
  and queue 1740 *Bravery Arena*. Fetched once per client session.
- **A launcher and a phone are not "online".** Riot's `availability` answers
  "signed in to Riot somewhere" and reports both as `chat` — the same value
  somebody in champion select gets. Six friends were on screen as online with no
  League data at all. The `lol` block is the honest signal, and they are `away`.
- **Lobbies count as in-game.** `hosting_` is a prefix, not a value: the real
  statuses name the queue, so `hosting_JADE_RANKED_SOLO_5x5` fell through to
  merely online.
- Avatars, from Community Dragon — Riot publishes an icon id and no URL.
- **An errored report no longer empties the list.** "The client is up but would
  not answer" reported `clientRunning: true` with no friends, so every Riot row
  was pruned and re-inserted with fresh ids, silently destroying five links to
  Discord accounts. Migration `0031` tidies what that left behind.

### Discord and Steam

- Discord's REST API carries no presence at all, so its friends are `unknown`
  rather than offline, labelled by the service they came from. A linked Steam
  account lends its status, and the row says where that status came from.
- The `sdk.social_layer_presence` scope is requested as *optional*: an
  unapproved application refused the whole authorization, which made Discord
  entirely unconnectable rather than partly useful.
- Steam's "busy" is a do-not-disturb and keeps its own state instead of being
  folded into away.

### Linking

- **Groups can hold more than two accounts.** The server always allowed it;
  "Link" was replaced by "Unlink" the moment two joined, so the only way to a
  third was to take the pair apart. The same-service guard now checks the whole
  merged set — deduplicated by row id, without which every legitimate third was
  refused for a service that had exactly one account.
- **Followed accounts group too**, with the main one chosen by hand. Two YouTube
  channels from one creator is the commonest case, so same-service linking is
  allowed here and no preference order could pick a main.
- One **Manage links** button per row on both tabs, opening a panel that lists
  what is joined before offering to join more.

### Filtering and finding

- A search box on Friends and Following, leading each list. Friends matches
  **every handle a person has**, not just the name on the row — a merged person
  wears their Discord name, so the Steam persona you know them by found nothing.
- Chips to show one service, and a second row to switch whole **statuses** off:
  everything but in-game, or everything except offline.
- **Services to leave out**, at the top of the Services tab, covering both lists:
  hiding Riot drops friends you know only from there, hiding YouTube drops its
  channels, hiding Spotify drops its artists. A person is dropped only when
  *every* account they have is on a hidden service.
- A presence dot per friend — blue in-game, green online, yellow away, red busy,
  grey offline, hollow for "cannot tell". Deliberately not the accent colour.

### Elsewhere

- **The app offers to start the server when it is not running.** The service
  worker keeps the shell, and a network failure used to be indistinguishable
  from a 401 — so it asked for a device token, the one thing that was not broken.
- Every credential is a text box in the app; none of them needs a file opened.
- The OAuth callback moved out of `/api/`, where `isTrustedLocal` correctly
  refuses a cross-site redirect and returned `missing bearer token`.
- The server is typechecked, which immediately found eleven real errors
  including a trimmed function that had taken `syncFollows` with it.
- Playlists are ignored individually, and ignored ones leave the Music tab's
  counts as well as its lists.

### Notes

- Migrations `0028`–`0031`. `hidden_friend_providers` was renamed to
  `hidden_providers` once it stopped being only about friends.
- `packages/extension` carries a `manifest.json` and no `package.json`, so
  `npm version --workspaces` cannot see it — it had been left at 0.1.0 while
  everything else moved to 0.2.0, and is bumped by hand here.

## 0.2.0

- The app integrations module: Spotify, YouTube, Steam, Discord and Riot, each
  declaring what it is genuinely able to do and why, rather than presenting an
  empty list. Playlists, followed accounts, music categorisation and who is
  online, with the parts that cannot work saying so on screen.
