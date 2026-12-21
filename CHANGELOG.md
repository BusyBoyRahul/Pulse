# What changed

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
- Version 1.2 (versionCode 3). 279 automated tests.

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
