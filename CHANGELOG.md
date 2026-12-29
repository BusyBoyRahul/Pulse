# What changed

## 1.3.5 — 2026-12-29

**Every kind of sticker**

- Telegram's animated stickers (.tgs) and Lottie files now work. They are drawn by the phone itself and play on a loop. This adds one library (Lottie, from Airbnb), which is what Android needs to draw them.
- GIFs can be stickers and keep moving. JPEG, HEIC, AVIF, BMP and APNG stickers are accepted too (APNG shows its first frame).
- You can import a single sticker file as well as a whole pack: a picture, GIF, video (WebM, MP4), .tgs or Lottie .json. "Import a pack file" opens it as a pack of one.
- ZIPs can mix any of these.

**Stickers play where you see them**

- Video and animated stickers now play in the sticker panel as well as in chats. Only the ones on screen play. There is no fixed limit on how many; if the phone itself has no more video decoders, the next one starts as soon as another stops.

- Version 1.3.5 (versionCode 9). Automated tests: 513.

## 1.3.4 — 2026-12-28

**Video stickers**

- Video stickers (WebM and MP4) now work. They stay the small video file they came as (a few KB to a few MB, where the same moving picture as WebP can be 100 MB), travel in chats like any sticker, and play on a loop, silently, while you can see them. In the sticker panel, the Sticker manager and pack covers they show their first frame, so a big pack stays light. Packs of video stickers can be imported from a ZIP like any other, and a pack that mixes pictures and videos works too.
- Telegram's animated .tgs stickers still cannot be kept; Pulse now says so.

**Sticker ZIPs that would not open**

- Android 14 refused any ZIP whose file paths start with "/" (several sticker apps make them), so Pulse said it could not open the file. Pulse only ever uses the file's own name, never its path, so it now reads these.
- ZIPs that keep files uncompressed with their sizes written after them showed up as empty, so Pulse found "no stickers". Pulse now notices this and reads the ZIP's own index instead.

- Version 1.3.4 (versionCode 8). Automated tests: 509.

## 1.3.3 — 2026-12-28

**The app no longer freezes in chats**

- Opening a chat no longer makes the app wait while its pictures load. Before, every picture was read, unlocked and passed through the app as megabytes of text, one after another, and nothing else could respond until they were done. Pictures are now kept as encrypted files and Android unlocks each one straight into a small file for the screen, so none of that text goes through the app at all. Pictures from before are moved over the first time they are opened.
- GIFs and stickers in a chat play only while you can see them, so a long chat full of GIFs no longer keeps the phone busy.
- Every photo, GIF and sticker used to be handed to the screen as a huge block of text each time it came into view. That froze a chat for up to a couple of seconds on a fast computer, and more on a phone. Pictures are now kept as small files and drawn from those, so scrolling and opening chats stay smooth. This covers chat photos, GIFs and stickers, the sticker panel, the Media and Starred screens and the full-screen photo viewer.

**Sticker packs: any size, with a cover and a name**

- A big pack no longer says "too big". Packs are read a few stickers at a time, and one with more than 30 stickers is added as several packs ("Name 1/4", "Name 2/4" …). A 130-sticker, 15 MB pack was tested.
- Before a pack is added you see its **cover** (its first stickers together), its **name** and how many stickers it holds. This is in Stickers → Import a pack file, and when another app shares a pack to Pulse. Saved packs show the same cover in the Sticker manager. WhatsApp's `contents.json` is read too, so name and order come out right.
- A real **progress bar** shows while a pack is being opened and added ("Adding 31 of 130").
- **Animated stickers stay animated** (up to about 525 KB, WhatsApp's own limit). Only a bigger one is kept as a still picture, and the message says how many.
- **New pack** now asks for a name and then opens your gallery to choose pictures; every pack's menu has **Add pictures**.
- A pack made only of video stickers (.webm) says clearly that Pulse can only keep picture stickers.
- Fixed: opening a pack file when Pulse was not running could replace the packs you already had.

**Overlaps**

- The title on the Share to Pulse and Stickers screens no longer sits on top of the header.
- The pulled-up GIF and sticker panel no longer grows up under the chat header when the keyboard is open.

- Version 1.3.3 (versionCode 7). Automated tests: 503.

## 1.3.2 — 2026-12-24

**Easier and safer**

- **Undo.** Swiping a chat to pin or archive it, or removing a star, now shows "Chat archived · Undo" (and the like) for a few seconds, so a wrong swipe is one tap to take back.
- **Asks before throwing work away.** Closing the photo editor after editing, or the photo preview with a caption written or several pictures picked, asks "Discard?" first.
- The photo you open from a chat's **Media** screen now has a Save button.
- **Double-tap to zoom** a photo zooms in on the spot you tapped.
- The GIF and sticker search has a **Try again** button when it cannot reach the internet.
- **Status:** after the last update of one person, Status carries on with the next person who has something new (like WhatsApp), and closes when there is nobody new. Tap right for next, tap left for back and swipe down to close, as before; sideways swipes are left alone because they mean "go back" everywhere else in Pulse.
- Bigger touch areas on small buttons (the pinned-chat handle, the star in Starred, the buttons in the sticker panel) and slightly larger labels on the bottom tabs.
- Checked with both ways Android lets you navigate: with the three buttons (Back, Home, Recents) and with swipe gestures. The bottom bar, message box and emoji panel stay clear of the system area in both, and the Back button closes the panel, then the chat, then the app, in that order.

- Version 1.3.2 (versionCode 6). Automated tests: 483.

## 1.3.1 — 2026-12-24

**GIFs and stickers now play, and you can see them**

- GIFs and animated stickers were only showing their first picture. They move now.
- They are bigger in the chat (a share of the screen width, so they look right on any phone). Tapping one opens a much larger view.
- The panel under the message box has a **handle**: pull it up to see many more emoji, GIFs and stickers at once, pull it down to make it smaller or close it, or tap the handle. Back makes it smaller first. GIFs are shown two across instead of three.

**Profile and group pictures: fit them yourself**

- After you choose or take a photo, a **Fit your photo** screen opens: drag to move the photo, pinch (or double-tap) to zoom, and a circle shows how it will look. Tap **Use photo** to save it, or Cancel. Before, the photo was cut to a square for you with no say.

**Easier gestures and fewer surprises**

- Pull a full-screen photo down (or up) to close it; it fades as you pull.
- The chat no longer jumps to the bottom when a message arrives while you are reading older ones. A round button takes you back to the latest, with a count of the messages that came in.
- Scrolling the chat puts the keyboard away.
- Swipe-to-reply buzzes once when it is far enough to let go.
- Closing a status you have started writing, or picked a picture for, asks before throwing it away.
- **Change photo** and **Remove** on Edit profile are proper buttons. A contact's profile picture opens big when tapped.

- Version 1.3.1 (versionCode 5). Automated tests: 483.

## 1.3 — 2026-12-24

**HD photos, preview first**

- An HD photo now goes out as a small preview in a moment. The sharp copy stays on the sender's phone until the other person asks for it. The receiver sees **Download HD · size** on the photo (and in the full-screen view); the sharp photo then forms out of dust over the preview. Saving a preview first fetches the HD copy.
- New setting in Storage & data: **Download HD automatically** (off by default).
- Zoom in the full-screen view always uses the sharpest copy that has arrived.

**Search across all chats**

- The Chats search now finds names, message text, captions, file names, polls and links in every chat, grouped as Chats, Messages, Files and Photos, with filters (All, Chats, Messages, Files, Photos, Links, Starred, From me, From others). Tap a result to open the chat at that message. Recent searches are kept (locked on the phone). Locked chats and secret-chat messages never show up.

**Calls page**

- Search the Calls tab, filter it (All, Missed, Incoming, Outgoing, Video, Group), repeated calls with the same person are one row with a count, select and delete calls, clear all history from the menu.
- New **Call details** screen per person: message, call and video buttons, every call grouped by day with direction, length and route, total talk time, delete one or clear.

**Group info**

- Members list with online status (in range, via relays, last seen), roles, search for big groups, a menu per member (message, call, view contact; for admins make or remove admin, invite again, remove). **Admin tools** in one place; "only admins can send" and "only admins can edit" are enforced.

**Send later and edit history**

- **Hold the send button** to send later: In 1 hour, This evening, Tomorrow morning, or pick a day and time. A bar above the message box shows what is waiting; send one now, move it or delete it. Messages go out while Pulse is running; one that came due while Pulse was closed goes out when it opens.
- Edited messages keep their older versions. Open **Info** on a message to see every version with its time.

**SIM icon instead of a "verified" badge**

- A person who linked a phone number now shows a small **SIM icon** next to their name in the chat list, the chat header and their profile ("Phone number linked"). It is deliberately not a "verified" badge: it only says a number is linked, so nobody should treat it as proof that the person is trustworthy. Contacts get a yes/no only; the number itself is never sent. A changed SIM card takes the icon away. Your own number is shown with the same icon and wording ("Number linked").
- Swipe actions in the chat list (Pin, Archive) now line up with the profile pictures and the right edge.

**GIFs and stickers**

- The smiley in the message box opens a panel in the keyboard's place with three tabs, **Emoji**, **GIF** and **Stickers**, like WhatsApp and Telegram. The smiley turns into a keyboard button, and tapping the message box brings the keyboard back. Emojis are by category with recents, search by word, skin tones and a round delete button that removes a whole emoji. Tapping a sticker or GIF sends it, and the panel stays open so several can be sent.
- **Stickers** are PNG or WebP pictures kept on the phone in **packs** (30 stickers each). They show with no bubble, so their see-through parts show the wallpaper.
- **Sticker manager** (Settings → Stickers, or from the sticker tab): see every pack, **import a pack file** (a Pulse .pulsestickers file, a WhatsApp .wastickers pack, or a ZIP of stickers), **save a pack as a file**, **share a pack** through any app, rename, reorder and delete. No account is needed for any of it.
- **Stickers from WhatsApp, Telegram and other apps:** share them to Pulse from that app (one, or several at once) and choose where to keep them, or open a saved pack file with Pulse. Photos are shrunk into stickers and see-through parts are kept. Telegram does not let other apps read a whole pack without an account, so use its Share on the stickers you want; animated Telegram stickers (.tgs) cannot be moved.
- **Add from a chat:** tap a sticker, photo or GIF in a chat and choose **Add to stickers** / **Save GIF** (the pop-up or the ⋮ menu). A pack someone shares arrives as a card with **Add pack**; **Share this pack** in the sticker tab sends one.
- **Saved GIFs** are kept on the phone and play in the chat; GIFs and stickers go over Bluetooth, Wi-Fi or the internet like a photo (about 3 MB at most).
- **Online search** for GIFs and stickers (GIPHY) is built in and switches on when a free GIPHY key is put in `src/secrets.ts` (`GIF_API_KEY`, committed empty so the key is never published). Until then the Search tab is hidden. When on, the internet is only used while the search is open, and **Settings → Privacy → Search GIFs and stickers online** turns it off.
- In the chat list and notifications they show as "Sticker" and "GIF". They do not count as photos in the Media screen. They are not part of a backup (a backup holds no pictures).

**Long messages and group pictures**

- A long message (over about 500 characters or 10 lines) is shown cut short, ending in a bold **Read more** that opens the rest. Captions too. Copy and forward still use the whole text.
- In a group, the sender's picture now stays in view along their run of messages (and beside one very long message). It rests on their newest message and rides along at the bottom of the screen while the run is longer than the screen, never leaving the run. Tap it to open their profile.

**Look**

- Round buttons and tiles are flat again (no ring or 3D edge, no coloured glow), which also fixes the offset ring around profile circles, the new-chat button and the active tab.
- Spoiler photos show thick twinkling dust over the blur, also inside albums.

**Tidying**

- One shared helper for packing small packets, and one shared "Group picture" dialog. The old v1.1 release was removed. Every push and pull request is now checked automatically (types, formatting, tests).

**Your data on the phone is now locked**

- Everything Pulse saves on your phone is now scrambled with a key that is kept inside the phone's secure chip area (the Android Keystore) and never leaves it. Before, only some things were (messages, your secret key, contacts and groups). Now your profile, your photo and bio, your accounts list, the SOS queue, usernames, notes and settings are too. Someone who copies Pulse's storage, or pulls it off a rooted phone, only gets unreadable data.
- Nothing is lost when you update. Your existing data is locked automatically the first time Pulse starts, and each item is only replaced after the locked copy has been opened again and checked.
- If something ever cannot be opened (a damaged file, or the phone's key is gone), Pulse does not crash and does not throw it away. It keeps a copy aside and puts it back by itself if the key returns.
- Backups work the same as before. The backup file is sealed with your passphrase and restoring it locks everything again with this phone's key.
- Still not locked: videos, files and voice notes saved in Pulse's private folder. Photos in chats were already locked.

**Smoother and faster**

- Chats redraw far less: a message bubble is only drawn again when something it shows changes, so typing, receipts and photo progress no longer redraw every message. Older messages no longer fade in while you scroll, and long chats draw in smaller batches.
- Photo and file progress is shown in 2% steps and no longer starts a save of the whole chat history on every step.
- The chat list no longer redraws when a nearby phone only says hello again, and screens behind the one you are looking at stop updating.
- Calls, typing signals and group invites reuse their shared encryption key instead of working it out again each time.
- **Dragging a pinned chat** no longer flickers or slides twice when you drop it, and the new order is saved in one go.
- Not measured on a real phone yet: the emulator is too slow to judge smoothness.

**Keys kept out of the code**

- The online GIF search key now lives in `src/secrets.ts`, which is committed empty. The real key is a GitHub Actions secret and a private file on the builder's PC, so it is never published.
- A development signing secret that had been committed in `server/.env.example` was removed, and the matching public key in the app was replaced. The app does not use it.
- Version 1.3 (versionCode 4). Automated tests: 478.

## 1.2 — 2026-12-21

**Smoother motion**

- Menus (the three dots, the attach menu) now grow out of the corner they hang from, their items glide in one after another, and they shrink back when closed. Pop-ups and dialogs rise in and play a closing animation too, instead of vanishing.
- Pull a pop-up down by its title to close it; it follows your finger and flies away if you pull far enough.
- Swipe in from the left edge of any screen to go back. A round arrow follows your finger and fills with the accent colour when you can let go.
- New on/off switch: the knob glides with a soft spring, stretches under your finger and the track colour melts from grey to the accent.
- The tab bar icon hops when you pick it, tabs squeeze under the finger, and unread badges pop in.
- Settings groups glide in one after another when a page opens.
- Search opens by growing out of the search icon, and the icon turns into a ✕ with a small spin. Results fade and slide as the list changes.
- A message you send springs up out of the message box and older messages slide up to make room; incoming ones slide in from the left. The send and mic buttons pop in when they swap, the paperclip tilts while the attach panel is open, and the panel rises with a spring and slides away on close. Emoji reactions pop in one by one.
- Floating buttons (new chat, new call, status) pop in with their screen, unread counts pop in, filter pills fade to the accent colour, and pictures fade in once loaded.
- **Pinned chats can be sorted while selecting.** Select a chat and the time and pin icon on every pinned chat turn into a grip of six dots. Drag it straight away to put the chat where you want it. A tap on it still selects the chat. The first time, a short hint says where it is. The call banner, pinned bar, reply bar and the emoji row in a chat slide in and out instead of snapping.

**Photos**

- **HD button** in the photo preview. It re-makes each photo from the original at up to 2560 px and sharper quality (up to about 6 MB), shows its real size, and tells you it sends slower over the mesh. The receiver sees a small **HD** tag. Photos you turned or edited keep what they are.
- **Dust animation instead of a plain fade.** A photo you send or receive forms itself out of its own pieces and drifting dust. The same happens when you switch HD on. A photo that is still arriving shows twinkling dust, and a **spoiler** photo is blurred under twinkling dust that scatters when you tap it (also in albums and in the preview).

**Storage and Starred**

- Storage & data has a **By chat** list: which chats hold the most photos and files, with animated size bars. Tap a chat to delete just its photos and files; the messages stay.
- Tapping a starred message now opens the chat **at that message**, and starred photos show a small picture.

**Pinned messages**

- The list button on the pinned bar opens a **Pinned messages** screen of its own. It shows the pinned messages as chat bubbles on your wallpaper (quick even with hundreds). Tap one to go to it in the chat, or hold one to select it (Copy and Unpin). Pinned messages carry a small pin mark.
- Selecting messages fades a soft band in and out instead of snapping it on. The message you jump to from a pin gets the same soft band, fading in once and slowly away.

**Photo editor**

- **Crop shapes now hold**: pick 1:1, 4:5, 16:9 and so on, and the frame keeps that shape while you drag a corner (the chosen shape stays highlighted). Reset crop goes back to free.
- **Eraser** in Draw: rub over a line to remove it. Undo brings back whatever the eraser took.
- **Resize text**: select a piece of text and drag the round dot on its corner to make it bigger or smaller.

**Calls**

- **Group calls** (voice and video): tap the phone or video button in a group's header. The other members get a ring, anyone can join, and everybody is connected straight to everybody else, so it stays encrypted end to end. Room for 6 people on a voice call and 4 on a video call. A call that is going on shows a **Join** bar at the top of the group chat, so someone who missed the ring can still come in. Group calls need the internet and appear in the Calls tab and as a line in the group chat.

**Behind the scenes**

- The code was tidied: unused code and old comments were removed, repeated pieces were merged, and the whole project is now formatted the same way (`.prettierrc`). The app looks and works the same.
- Ending a secret chat no longer makes the two phones answer each other in a loop. The Appearance screen no longer says Pulse restarts to apply a look. Copied helpers (call timer, mute sheet, minimise button, keyboard height) now live in one place each.
- Version 1.2 (versionCode 3). Automated tests: 283.

## 1.1 — 2026-11-21

**Groups**

- Create a group in two steps (pick people, then name, picture and description). Up to 50 people.
- Admins can add and remove people and make other admins. Removing someone changes the group's key.
- Group rules: who may change the name and picture, and who may send (an "admins only" announcement group).
- Join by link: anyone with the link can ask, and an admin has to say yes.
- Messages reach every member over the mesh or the internet, and a member who was offline catches up later.
- Message info lists who **read**, who **got** it, who **has not got it yet** and who **has not joined yet**.
- `@mentions`, "is typing…" in groups, and group history lines ("Maya added Rahul").
- A strip of shared photos in the group info, and a Media screen with tabs for photos, files and links.

**Pinned messages**

- Pin as many messages as you like in a group or a one-to-one chat. A new pin never removes the older ones. The bar (like Telegram's) shows one at a time with a segmented stripe, a small picture for photos and the time; tap it to jump to that exact message, which flashes, and it moves on to the next older pin. A list button shows them all. Pinned messages carry a small pin mark.

**Calls**

- A **Minimise** button, and a green bar at the top that takes you back to the call.
- Calls show the person's name, never their ID.

**Mesh and Wi-Fi**

- The mesh is **off until you turn it on**. While it is off Pulse never touches Wi-Fi or Bluetooth, and opening the app never turns them on.
- Turning Wi-Fi off turns the mesh switch off. A new setting, **Mesh on by default**, turns the mesh on whenever Wi-Fi is on (off unless you choose it).
- The permanent "running in the background" notification is gone. A short notice shows only during a call or for a few seconds while the mesh starts.

**Links**

- Share links are now web addresses (`https://busyboyrahul.github.io/Pulse/…`), so WhatsApp and other apps make them tappable. The page opens Pulse or offers the download. Old `pulse://` links still work.

**Other**

- Chat lock and app lock are separate. Locked chats have a hidden folder.
- Unique `@usernames` with no server (the oldest claim wins).
- Wallpaper opacity and blur sliders; the photo permission is asked once.
- Long-press selects a message and lets you pick more.
- The download is now a GitHub Release instead of a file inside the repository.

## 1.0 — 2026-10-30

First public build: nearby mesh chat with relaying, SOS, calls over the mesh, notifications, profiles, files and voice notes, backup and locks.
