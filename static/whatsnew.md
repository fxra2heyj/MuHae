# 0.8.0

**Your YouTube Music playlists**
- Add songs to the playlists in your YouTube Music account, from the same "Add to playlist" menu as the playlists on this PC
- A song that is already in the playlist is not added twice
- Remove songs from your own YouTube playlists, with Undo. A song you bring back goes to the end of the playlist
- Make a new playlist on this PC or in your YouTube Music account, where it starts private
- Right-click a playlist on this PC to copy it to YouTube Music
- Needs Google sign-in. Playlists saved from other people stay read-only

**Fewer songs made with AI**
- Songs made with AI are hidden from Home, Search, radio and Autoplay, and skipped in the queue
- A song you pick yourself still plays, with a short notice, and your own playlists stay as they are
- MuHae uses YouTube's own "Made with AI" label and a community list of confirmed AI artists
- Settings > Content has a strict mode that hides more, and a choice to show everything. No list is complete, so some songs can still slip through

**Lighter on memory**
- MuHae uses 25 to 45% less memory in our tests
- The Japanese dictionary and the Spatial Audio speakers load only when they are needed
- Hidden in the tray, MuHae gives memory back while the music keeps playing
- Home, Search and playlists answer faster, because requests to YouTube Music share their connections

**Also in this update**
- The cover in the full-screen player no longer stays dim after another cover failed to load
- MuHae has a website: fxra2heyj.github.io/MuHae

**Tidier buttons above the lyrics**
- The romanization, translation and karaoke buttons sit neatly inside their bar when they are on, and their icons are centered
- While a translation loads, a ring runs around the button instead of spinning the icon
- You can see the progress ring again while karaoke is getting ready
- A thin line separates these buttons from the lyrics source and settings

**Lyrics on top of everything**
- The always-on-top mini player can show the lyrics: press the new lyrics button next to the star
- It becomes a small glass capsule that grows and shrinks with every line, word by word, with romanization, translation and backing vocals
- Point at it for previous, play, next and the way back to the player. The buttons stay under your pointer when the song or the line changes
- It keeps to the nearest edge of the screen, and the clear space around it lets clicks through to the app behind

**See-through liquid glass**
- The mini player bends what is on your screen behind it, and its text turns dark or light so it stays readable
- The picture of your screen is only used to draw the glass. It is never saved or sent
- Windows leaves the see-through mini player out of screenshots and screen sharing. Turn off "See-through mini player" in Settings to show it there
- Needs Windows 10 version 2004 or newer. Older versions show the album cover behind the glass

**More liquid glass, and less where it was in the way**
- Dialogs, page buttons and the full-screen player's buttons have the glass too, and the sliders in Settings change all of it together, with a live preview
- Menus and dropdowns are a plain see-through blur
- The transport buttons in full screen are just icons
- The karaoke button sits next to romanization and translation, above the lyrics

**Smoother and lighter**
- Lyrics no longer drop frames: a changed word made the whole app recalculate its looks
- The full-screen player and artist pages use clearly less of your PC, with the same picture

**Lighter and faster karaoke**
- The vocals are separated on your graphics card when it is fast enough (DirectX 12), and by the processor otherwise. Settings > Playback shows which one is used
- Karaoke needs far less of your PC: in our test about half a processor core on the graphics card instead of six
- Karaoke starts sooner after you press the button, also without a graphics card
- MuHae slows the AI down once it is well ahead of the song, and closes it after a minute without work
- A new karaoke microphone icon
- If you already use karaoke, a smaller engine update (about 42 MB) downloads the next time you turn it on

**Tray and closing**
- Quit closes MuHae at once. It could hang before when a page or Discord did not answer
- Clicking the tray icon reacts right away, also while a page is busy
- Closing the window to the tray is instant
- The tray menu repairs itself when its buttons stop working

**Lyrics and covers**
- Lyrics and covers load with much less processor work
- The lyrics source line at the end of the lyrics is gone. Change the source with the menu above the lyrics

**Karaoke mode**
- Press the microphone in full screen to lower the lead vocals of any song, and set how much of the voice stays with a slider
- An AI model does this on your PC. It downloads by itself the first time (95 MB), or from Settings > Playback
- The song keeps playing while the vocals are separated, then changes over without a break. The next song is prepared in advance
- Lyrics switch to the Karaoke style while it is on, and your own style comes back afterwards
- Vocals get much quieter but do not vanish completely, most of all in layered choruses

**Lyrics with style**
- Nine lyrics styles: Classic, Poster, Kinetic, Story, Handwritten, Typewriter, Karaoke, Neon and Chat. Pick one with the sliders button above the lyrics
- The color comes from the album cover
- Lyrics sit in better balance next to the cover instead of close to the right edge

**A tidier full-screen player**
- Buttons with options now open by growing into their panel, with an X to close
- Visualizer, sleep timer and equalizer are together behind one button at the bottom right
- Lyrics and queue are at the bottom left, volume is at the top
- Romanization and translation are icons
- Closing full screen is faster, takes its colors from the album cover, and the mini player gives a little when it lands

**Around the app**
- Pages use the full width of the window
- Hovering a song shows Play on its cover instead of lighting up the whole row
- Buttons no longer get a highlight box on hover
- Space always plays or pauses after you click a button with the mouse
- The queue updates right after "shuffle up next"
- MuHae is now licensed under the GNU GPLv3

**New since 0.3.0**
- Browse categories on the Search page: 27 genres and 11 moods, each with its own songs, playlists and albums
- Lyric cards: turn lyric lines into a picture you can save or copy
- Backing vocals show under their line, and missing ones are filled in from other lyrics sources
- Lyric lines that one source leaves out are filled in from the others
- Previous, play and next buttons on the Windows taskbar preview
- A popup when an update is ready, with the release notes and live download progress
- This What's new screen after every update. Open it again from Settings > About
- An installer and updater that look like MuHae, in English and Indonesian

**Player and queue**
- The always-on-top mini player has a new look with a seek bar, shuffle and repeat. It reacts at once and drags smoothly
- The queue shows only what plays next, with its total length and an Autoplay switch at the top
- Songs added by Autoplay have their own heading, and shuffling keeps your own songs ahead of them
- The queue's shuffle, save and clear buttons are smaller, and the remove button appears in place of the song length
- The side panel is just Lyrics and Queue

**Look and motion**
- Full screen opens with a bounce: the cover flies in and settles
- The window animates when you minimize, maximize and restore it
- Romanization and translation lines expand and collapse smoothly
- Switches squash a little when you flip them
- Settings are grouped into pages with aligned rows
- The tray menu is more compact, with rounder corners
- Softer shadow under the cover

**Faster and lighter**
- MuHae opens in about 2 seconds instead of 7
- The full-screen player uses less power: the blurred background is drawn once per cover, and the page behind it is not painted
- Lyrics from several sources load and merge faster
- The installer is about a third smaller: 19 MB instead of 28 MB

**Other fixes**
- The installer opens on PCs where MuHae was installed for all users, and falls back to a standard window if it cannot draw its own
- Romanization for kanji and small tsu (あって is now "atte")
- Lyrics no longer flash when you turn romanization or translation on or off
- The tray menu shows the right play state at once, and the box around it is gone
- Rows and buttons in Settings no longer move on hover
- The focus ring no longer appears when you press Tab or Shift
- Saving files such as lyric cards works in the desktop app
- Clear messages when the server has an error or its port is in use

**Note**
- MuHae is still in development. It is usable day to day, but some parts may change
