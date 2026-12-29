# Pulse — full audit and fix list

Audit date: 2026-10-28. Scope: the whole app (messaging, mesh, SOS, calls, storage, privacy, UI).
Each item says what was wrong, what was done, and how it was checked.

Legend for **Checked**: `auto` = automated test in `npm test`, `build` = compiled into the APK,
`device` = needs two or three real phones (cannot be proven on one emulator).

---

## A. Reaching someone who is out of range (A → B → C)

| # | Problem found | Fix | Checked |
|---|---------------|-----|---------|
| A1 | A relay phone forgot a message the moment the next link was down, so A → B → C failed whenever B↔C flickered or C walked into range later. | **Store-and-forward.** A relay now *carries* messages, SOS alerts, pair requests, group traffic and notes it can't deliver yet, and hands them over when a new phone connects (`meshEngine.ts`). Directed messages are held 12 h, broadcast traffic 45 min, max 120 packets / 3 MB. | auto (`meshCarry.test.ts`, `relayEndToEnd.test.ts`) |
| A2 | The chat showed "✓ sent" instantly even if nothing had left the phone. | Real delivery confirmation: the receiving phone sends an encrypted **delivery receipt** back (through the same relays). Ticks: ✓ left my phone · ✓✓ reached their phone (grey) · ✓✓ opened (black). A small relay icon shows the message crossed other phones. | auto |
| A3 | A lost message was never resent. | **Outbox with retry** (10 s, 25 s, 1 m, 3 m, 8 m, 20 m, 45 m …, up to 24 h). Retries immediately when the person shows up again. Stops as soon as delivered. Survives an app restart. | auto |
| A4 | Photos could stall at "Receiving 90 %" forever if one chunk was lost on a relay. | The receiver now **asks for the missing pieces** (up to 6 times); chunks that arrive before their header are held, not dropped. | auto (photo A→B→C) |
| A5 | Relays echoed every packet straight back to the phone it came from (wasted radio). | The relay now skips the sender (`broadcast(wire, exceptDeviceId)` all the way down to the native module). | auto |
| A6 | You couldn't tell who was only reachable through someone else. | Packets now carry a **hop count**. Nearby and Chats show "In range" or "Via N relays"; the radar shows relayed people in grey. Presence hellos travel 4 hops (the photo thumbnail stays on direct neighbours only to keep relayed traffic small). | auto |
| A7 | The "already seen" memory held only 512 ids; photo chunks and beacons pushed real messages out and could cause re-relay loops. | Raised to 4096. | auto |
| A8 | A connect request lost on the way was never re-asked, and an accept that got lost left the two phones disagreeing. | Requests repeat every 20 s (12 tries); a repeat request from someone you already accepted re-sends your accept. | auto |
| A9 | One failed Bluetooth/Wi-Fi connection attempt was never retried, and a lost tie-break could leave two nearby phones permanently unconnected. | Native: retries with back-off, the "other side" also dials after 12 s, dropped links are re-dialled, discovery is refreshed every 2 min without dropping live links, oversize frames are rejected cleanly (`NearbyMeshModule.kt`). | build, device |
| A10 | **Android froze the app a few minutes after the screen turned off**, so a phone in a pocket silently stopped relaying. A foreground-service permission was declared but no service existed. | Added `MeshForegroundService` — a quiet "Pulse mesh is on" notification that keeps the relay alive. | build, device |
| A11 | An old SOS handed over by a relay 40 minutes later would still sound the alarm. | Nearby-SOS alerts older than 30 min are ignored (`responder.ts`). | build |

## B. In-app calling that never uses a phone number

| # | Item | Detail | Checked |
|---|------|--------|---------|
| B1 | **New: voice calls inside Pulse.** | Call from a chat or the Nearby list. Ring / accept / decline / mute / speaker / end, call timer, missed-call notice. | auto (signalling), build |
| B2 | **Calls work through relays.** | Audio travels as ordinary mesh packets, so you can ring someone who is only reachable through a friend's phone. The call screen shows "via N relays". | auto (A→B→C call test), device (audio quality) |
| B3 | Calls are end-to-end encrypted. | The key is derived on both phones from their key pair + call id (never transmitted); audio is AES-256-GCM per 60 ms frame with a replay guard. Relays carry sound they can't hear. | auto (both ends derive the same key), build |
| B4 | Phone numbers play no part. | Callers are identified by Pulse name + mesh key. The other side never sees your number. | auto |
| B5 | Strangers can't make your phone ring. | Only people you have paired with can ring you; others are dropped silently. Busy → automatic "busy" reply. | auto |
| B6 | Calls ring when the app is in the background. | Native heads-up notification with the caller's **name only**; vibration while ringing. | build, device |
| B7 | Dead-air and drops. | Silence suppression halves the radio traffic; a heartbeat ends the call cleanly ("Connection lost") if the link dies. | device |

Voice quality is "walkie-talkie / old landline" (8 kHz) on purpose: it keeps working across several hops.
Calls are Android-only for now.

## C. Phone-number and data protection

| # | Problem found | Fix | Checked |
|---|---------------|-----|---------|
| C1 | Your own phone number was **mandatory** at sign-up and shown in plain text on your profile. | Now **optional**. When set, it is hidden (`••••• 4567`) until you tap the eye, and re-hides after 6 s. | auto |
| C2 | Onboarding and Edit Profile said your number is "included in your SOS so contacts can reach you" — not true, and a worrying thing to read. | Copy rewritten to say what actually happens: the number is optional, encrypted on the phone, never sent to anyone. | build |
| C3 | Trusted-contact numbers were shown in plain text. | Hidden behind the same tap-to-reveal. | build |
| C4 | Secret key, phone numbers, trusted contacts, group keys and pairings sat **unencrypted** on disk. | Encrypted at rest with an AES-256 key held in the **Android Keystore** (`SecureStoreModule.kt`, `storage.ts`). Old plain values are encrypted automatically on first launch of the new build. Widened in the December 2026 update below: now every value, not a list of keys. | build, device |
| C5 | Chat history lived only in memory — every message vanished when the app closed. | History (text, polls, reactions, votes, outbox) is saved, encrypted. Photos are saved encrypted in a size-limited store (oldest dropped first). Read-receipts are no longer re-sent every restart. | build |
| C6 | Proof that nothing leaks. | Tests assert the presence beacon, SOS broadcast and packet header contain no phone number. | auto (`privacy.test.ts`) |

## D. Interface

| # | Item | Detail |
|---|------|--------|
| D1 | **Monochrome design system.** | True black, white, greys. Red is kept *only* for SOS and destructive actions so an emergency control is unmistakable. All screens, buttons, bubbles, avatars, radar and tab bar re-themed from one place (`theme.ts`). |
| D2 | **Dynamic Island** (REMOVED in section H — replaced by real Android notifications). | A black pill in the status-bar band that morphs for: incoming call (Accept / Decline), live call (timer + voice bars + mute/end), nearby SOS (with Location), messages, connect requests (Accept / Ignore), photo progress, delivery-via-relay, and "relaying for someone". Tap to expand, swipe up to tuck away. Resting state shows mesh status; tap it for in-range / via-relay / carrying counts. (`DynamicIsland.tsx`, `islandStore.ts`, `islandBridge.ts`) |
| D3 | New full-screen **Call screen**, voice-reactive rings, privacy line. | `CallScreen.tsx` |
| D4 | Floating capsule **tab bar**; selected tab is a white capsule, SOS stays red. | `TabBar.tsx` |
| D5 | Own-message bubbles were white-on-white after the theme change (time, ticks, reply quotes, polls). | Re-coloured for contrast. |
| D6 | Emoji in previews (📷 📊) and bright accent colours broke the monochrome look. | Plain text. |
| D7 | Settings → **Dynamic Island** card lets you preview each island state without a second phone. | |
| D8 | The old SOS banner was replaced by the island. | `ResponderBanner.tsx` is no longer mounted (file kept). |

## E. Honest statements fixed

* Onboarding promised messages "escape to the internet" — Pulse has no server; reworded to what it does.
* Trusted Circle said contacts are alerted "by SMS and push when your SOS reaches the network" — it is an SMS from your own SIM.
* Chat said "sent" before anything was sent.

## F. Still open / needs real phones

* **Nothing audio- or radio-related can be proven on one emulator.** Please run the field test below on 3 Android phones.
* iPhone: the mesh and calls are Android-only for now.
* Pairing is trust-on-first-use (no safety-number comparison yet).
* Safety Notes spread only to phones that were around when posted (45 min carry); a note is not yet re-offered to every new neighbour.
* `AuthScreen.tsx`, `server/` and the SOS cloud relay are leftovers of the old online design; unused, left in place.
* AsyncStorage keeps the *amount* of data on disk visible (sizes), not the content.
* At-rest encryption: videos, files and voice notes in `pulse_files` are still plain files (see the December 2026 update); iPhone has no Keystore module, so data there is stored as before.

## Field test (3 Android phones) — the promise being tested: A reaches C only through B

1. Install on A, B, C. Pair A↔B and B↔C **and** A↔C while all three are together (this exchanges keys).
2. Move A and C apart until Nearby on A no longer lists C *in range* (separate rooms / floors) with B between. Within ~30 s A should list C as "Via 1 relay".
3. **Message:** A → C. Expect ✓ then ✓✓ (grey) with a small relay icon; C's island pops with the message.
4. **Out of range then back:** turn C's Bluetooth off, send A → C (stays ✓), turn it on — it arrives and A's tick turns ✓✓.
5. **Call:** A calls C. C's island shows Incoming call with Accept/Decline; accept; talk; the call screen shows "via 1 relay".
6. **Screen off:** lock B's screen for 10 minutes and repeat step 3 — it must still relay (foreground notification visible on B).
7. **Number privacy:** on C, open the chat and the call screen with A — A's number never appears anywhere.

## G. Second pass (2026-10-29) — everything re-checked on screen

Checked with demo chat/peer data on the emulator: chat list, a conversation (all five tick states, relay icon, polls, replies, failed message), Nearby, SOS, Settings, the full call screen, and every Dynamic Island state. Fixed along the way:

* Chat list: names touched the avatars (missing gap) — fixed.
* Ending a call could close the chat underneath the call screen as well — fixed.
* A failed background send (receipt, resend, call signal to an unusable key) raised an unhandled error — now ignored safely.
* Island voice bars were animated on the JS thread; moved to the native driver so weak phones stay smooth.
* New test: mute / speaker / hang-up mid-call and full clean-up on both ends (45 tests now).

Not checkable on the emulator: tapping Mute/End on the call screen. The emulator draws about 7 frames/second (software graphics) and dropped the taps. The same actions are covered by the automated test above, but please try them on a real phone.

## H. Third pass (2026-10-29) — Android notifications, profiles, settings, chat controls

Feedback that started this pass: "can't view a user's profile · not Android friendly, notifications should be phone notifications, not in-app · settings/mute/call options missing · chat deletion, copy, reactions etc. missing · still very basic".

### H1. Notifications are now real Android notifications (the island is gone)
| What | Detail |
|------|--------|
| Removed | The Dynamic Island and every in-app pop-up (`DynamicIsland.tsx`, `islandStore.ts`, `islandBridge.ts`). It is an iPhone idea; Android users expect the notification bar. |
| Messages | Chat-style notification with the sender's photo, the last few lines stacked, **Reply** (type right in the notification) and **Mark as read**. Tap opens that chat. Not shown for the chat you are looking at. |
| SOS | Loud alarm-channel notification (can override Do Not Disturb if the user allows it), **Show location** button. Quiet hours never silence it. |
| Calls | Ringtone + vibration, **Answer** / **Decline**. While on a call: "Pulse call in progress" with a timer and **Hang up**. The call now runs inside a *microphone* foreground service, so the mic keeps working when you leave the app or lock the screen (Android silences it otherwise). |
| Requests | Connect requests (**Accept** / **Ignore**), group invites (**Join** / **Decline**). |
| Photos | Progress bar in the notification while a photo sends or arrives. |
| Channels | Messages, SOS alerts, Calls, Requests & invites, Photo transfers, Mesh relay, Ongoing call — each with its own sound/vibration in Android's own settings. |
| Lock screen | Shows "New message" only; the words appear only if the user's Android setting allows it. A Pulse setting hides the text everywhere. |
| Rules honoured | Master switch, show-text, sound & vibration, quiet hours (22:00–07:00 by default), per-chat mute, blocked people. |
| Incoming call with the app open | The call screen opens by itself. |

Code: `NotifyModule.kt` (native), `services/notifier.ts` (what to show), `services/notificationBridge.ts` (taps/buttons, SOS, requests, invites, photo progress). A tap or button that arrives before the app has finished starting is held and replayed.

### H2. Anyone's profile
Tap a name or photo in Chats, Nearby, a chat header or a group → profile with photo, bio, "in range / via N relays / last seen", **Message · Call · Mute · Pin**; nickname; mute 1 h / 8 h / 1 week / always; pin; **allow calls from this person**; **security code** (compare with them to rule out a swapped key) and a "verified" mark; shared photos (tap for full screen); clear chat; block / unblock; remove connection; **Connect** for someone not yet connected. Their phone number is never shown (Pulse never has it). Profiles still open when the person is out of range (last photo/bio/"last seen" are remembered on this phone). Group info page: members (tap for profile), mute, pin, clear, leave.

### H3. Settings (split into pages)
Notifications · Privacy & security (appear in Nearby, accept connect requests, share my photo, read receipts, hide the app in screenshots / recent apps, blocked people) · Calls (allow calls, start on loudspeaker, ringtone) · Storage & data (space used, delete photos, delete all chats) · Mesh & background (Android battery check so Pulse isn't stopped) · Starred messages · Trusted Circle · About. Your own profile gained an optional "About" line others see.

### H4. Chats
Chat list: unread counts (and a badge on the Chats tab), pinned chats on top, newest first, search, muted icon, long-press menu (profile, pin, mute, mark read, clear). In a chat: ⋮ menu (profile, search, select, starred, mute, clear, block); long-press a message → react (6 quick emoji + a full picker), reply, copy, forward, star, edit (own text, 15 min), info (sent / delivered / read times, route), select, delete (for me, or **for everyone** on your own messages). Select several to copy / forward / delete. Tap a photo for full screen. Tap a quote to jump to the original. Tap reactions to see who reacted.

### H5. Checked
* `tsc` clean; **66 automated tests** pass (new: notifications with Reply/Read buttons, mute, block + unblock catch-up, delete for everyone + tombstone, edit rules, read receipts off, call allow/decline/blocked, bio + remembered profiles, "appear in Nearby" off, SOS/request/notification buttons, safety code, quiet hours, prefs).
* On the emulator (release build): a real Android notification appears in the shade as a chat-style notification with "Mark as read"; tapping it opens the right chat; the chat list, conversation (stars, edited, ticks, reactions, reply quote, long-press menu, selection mode, delete dialog), contact profile, Notifications settings and the new profile menu were all looked at on screen.
* **Not provable on one emulator:** notifications for messages that arrive over the real radio while the app is closed, Reply typed inside a notification, Answer/Decline on a real ring, the mic staying alive with the screen off during a call, the Android battery prompt. These need the 3-phone field test. Notifications only arrive while the mesh is running (the app is open or the "mesh is on" notice is showing) — if Android force-stops Pulse, nothing can arrive until it is opened again.

### H6. Still not built
Voice notes · typing indicator · disappearing messages · saving a received photo to the gallery (needs an extra add-on) · backup / restore · QR contact card · chat wallpapers · iPhone version.

## I. Fourth pass (2026-10-29) — chat-list tabs, SOS tab, pairing rule, message security

Feedback: back arrow missing in chat · SOS tab looks like two things selected (white + red) · copy the WhatsApp-style chat list from the screenshots · no chat without pairing · message security (spoilers, bold, etc.) · select several chats and act on them.

### I1. Fixes
| What | Detail |
|------|--------|
| Back arrow missing in a chat | My earlier "hide the back arrow while selecting" change set `headerBackVisible` on the normal header too, which hid the Android back arrow. Now only the selection mode sets it. Checked on the emulator. |
| SOS tab looked like a second "selected" tab | Only ONE tab is ever filled now. A normal tab = white capsule. SOS at rest = dark with a red outline and red icon; filled red only while you are on it. |
| Chats-tab badge counted chats that don't exist | Counts only visible chats (connected people + groups), not muted/blocked. |
| **No chat without pairing** | A direct message from someone you have not connected with is now dropped (before, anyone who knew your public key could message you). Group invites also need a connection. Sending to an unconnected person is refused; the chat shows "Connect with X to start chatting" instead of a message box. |

### I2. Chat list (from the screenshots)
Filter tabs **All · Unread (count) · Favorites · Groups · ▾ labels**; rows show ticks before your last message (✓✓ bright when read), a photo / poll / view-once icon, a pin icon on the right, muted bell, a **label tag** under the preview (e.g. WORK), and a **clock badge** on the picture when disappearing messages are on. **Multi-select**: press and hold a chat, tap more; then Pin / Mute / Mark read / Favorite / Label / Clear for all of them at once (back button leaves selection). Favorites, labels and disappearing timers are also set from a person's profile or group info.

### I3. Message security & formatting
* **Formatting** typed or from the **Aa** bar: `*bold*`, `_italic_`, `~strike~`, `` `mono` ``, `||spoiler||`. Words like snake_case_names and 5*3*2 are left alone. Previews and notifications hide the marks (spoilers show as dots).
* **Spoiler text** is a solid block until tapped.
* **Photos**: after choosing a photo a sheet offers **Hide as spoiler** (blurred until tapped) and **View once** (direct chats). A view-once photo has no preview, opens full-screen with screenshots blocked, and is deleted on both phones when closed ("Photo · opened").
* **Disappearing messages** per chat (24 hours / 7 days / 90 days). Both phones follow (the choice is sent to the other side; only those three timers are accepted). Starred messages are kept. Shown in the chat bar and as a clock badge in the list.

### I4. Checked
`tsc` clean; **81 automated tests** pass (new: strangers can't start a chat, a forged packet from an unpaired phone is ignored, group invites only from connections, spoiler + view-once photo flow incl. sender's copy vanishing, disappearing messages sync + expiry + starred kept, forged timers rejected, formatting parser edge cases, formatting-bar logic, labels and bulk edits). On the emulator: chat list with tabs/ticks/labels/pin/mute/clock badge, multi-select + mark read, SOS tab look, back arrow, formatted text, spoiler text tap-to-reveal, blurred spoiler photo, view-once tile, formatting bar.
Not seen on screen: the "Send photo" sheet and the full-screen view-once viewer (they need the photo picker/camera, which the emulator can't drive here); they are covered by the tests and the type-check.

### I5. Not built — needs a decision
* **Sending files and videos** (PDF, .docx, .apk, .mp4 like in the screenshots) needs two new libraries (a file picker and a file reader) → waiting for approval.
* PIN lock for chats, notes-to-self, typing indicator, voice notes, backup/restore, QR card, wallpapers, iPhone version.
* The Android emulator image used here runs in 16 KB page mode and shows a one-time "app isn't 16 KB compatible" system notice for React Native 0.75's native libraries. It is harmless, but fixing it properly means upgrading React Native (a big change, needs approval).

## J. Fifth pass (2026-10-29) — files, videos, voice notes, locks, backup, wallpapers, notes to self

Request: "yes any kind of file and do all" (everything that was listed as not built).

### J1. Built
| What | Detail |
|------|--------|
| **Any file or video** | Attach → **Video** or **File** → Android's own picker. Up to **25 MB**. Sent in pieces straight from disk (a 25 MB file never sits in memory), received straight to disk, lost pieces are asked for again, delivery is confirmed like any message. Bubbles show the file name, size and type, a progress bar, and a picture + length for videos. Tap opens it in another app; long-press → **Save to phone** (Android's "save as") or **Open**. Forwarding makes a separate copy. Deleting a message / clearing a chat / disappearing messages also delete the file from the phone. Works A → B → C like photos. |
| **Voice notes** | Tap the mic (it replaces Send while the box is empty): recording bar with timer, trash and send. Small AAC files (about 3 KB/second). Play / pause with a progress bar. Not possible during a call. |
| **Save photos** | A download button in the full-screen photo viewer (and "Save to gallery" in the long-press menu) puts the photo in Pictures/Pulse. Not for view-once photos. |
| **Typing indicator** | "typing…" in the chat header and in the chat list. Sent sealed to one person only, never stored or carried by relay phones, switches off by itself. Can be turned off in Privacy (then you neither send nor see it). |
| **PIN lock** | One PIN (4–8 digits; only a salted, stretched hash is stored, encrypted; 5 wrong tries = 30 s wait). Set / change / remove in Settings → Privacy & security. **App lock**: nothing shows until the PIN (or fingerprint / face if the phone has it); locks after 30 s / 1 / 5 / 15 min away. **Locked chats**: Lock chat from a profile, group info or the ⋮ menu; the chat list shows "Locked chat" with no preview, notifications say only "New message", opening asks for the PIN, and it locks again after ~15 s away. Forgot PIN → the only way back is erasing chats. |
| **Notes to self** | "You" row in the chat list: text, photos, files and voice notes that never leave the phone. |
| **Backup / restore** | Settings → Storage & data. Creates an encrypted `.pulsebak` file (passphrase ≥ 8 characters) with your identity key, connections, groups, chat text, labels and settings; saved wherever you choose. Restore asks for the passphrase, shows when it was made, replaces everything and restarts Pulse by itself. Photos, files and voice notes are not included. |
| **Wallpapers** | Settings → Chats: default, pure black, slate, dusk, dots, or your own photo. |
| Also | Settings → Storage shows space used by files and can delete them; the Android back button leaves selection mode / search first. |

All native work is one small module (`MediaFilesModule.kt`) using only Android's own APIs — **no new libraries were added.**

### J2. Checked
`tsc` clean; **100 automated tests** pass (new: file sent across a relay with identical bytes, recovery when every 3rd packet is lost, voice note, size / empty / stranger refusals, file deleted with its message, forwarding copy, notes to self never on the air, typing sent / expires / respects the setting / never carried, PIN hashing / salt / lock-out / removal, backup round-trip / wrong passphrase / tampered file / restore replaces data, file helpers).
On the emulator with real Android: the file picker → a 195 KB file shows in the chat; voice recording → "0:06" voice note → playback with a moving progress bar; PIN screen (wrong PIN rejected, right PIN opens); app lock after 70 s away; typing shown in the list; locked-chat row with hidden preview; notes-to-self row; Chats / Privacy / Storage settings pages; backup file created and verified to hold no readable text; restore from that file → app restarted itself and came back locked with all chats.

### J3. Not checked / limits
* **Fingerprint / face** (the emulator has none), **opening a received file in another app** (no viewer app on the emulator), **saving a photo to the gallery**, and **file / voice transfer over the real radio** — need real phones. Large files over Bluetooth/Wi-Fi mesh are slow (a 25 MB file can take many minutes, longer through relays).
* Creating a backup takes a few seconds on a phone (it stretches the passphrase on purpose); about 30 s on the slow emulator.
* Voice notes can't be recorded during a call.
* **Still not built:** an iPhone version (needs a Mac and Apple's tools), QR contact cards with scanning (needs a camera-scanner library; Nearby already connects people).

---

## Update — November 2026 (version 1.1)

What was added and fixed since the first audit. Everything below is covered by automated tests unless marked **needs a real-phone check**.

**Groups.** Delivery used to be a broadcast with no recipient, so other members did not receive messages over the internet. Each message is now
sent as one addressed, sealed copy per member (mesh, internet or relay mailbox), with per-member delivery and read tracking and resends only to
members who have not confirmed. Added: admins, rules, picture, description, join by link with approval, key change on removal, pins, mentions,
typing, history lines, and a Message info page with who read / got / has not got it.

**Pinned messages.** A new pin used to replace the old one. A chat now keeps any number, in groups and one-to-one chats (pins travel as single changes, so there is no size limit; a phone that missed one asks for the whole list in small parts); one-to-one pins are shared with
the other person and are cleared when the message is deleted or disappearing messages are switched on.

**Calls.** The "down arrow" on the call screen minimised the call with no way back. It is now a labelled **Minimise** button, and a green bar on every
screen returns to the call. Internet calls fell back to the first characters of a key when a name was unknown; one name lookup (`services/names.ts`)
now serves every call screen and the call history.

**Mesh and Wi-Fi.** Opening Pulse started Google's Nearby service, which switched Wi-Fi and Bluetooth on. The mesh is now off by default, never
touches Wi-Fi or Bluetooth while off, switches itself off when the person turns Wi-Fi off (also when the change happened while Pulse was in the
background), and has an optional "Mesh on by default" setting. **Needs a real-phone check:** whether Nearby powers Wi-Fi on for every phone after the
switch is turned on.

**Background notification.** The permanent "running quietly" notification and its always-on service were removed. A foreground service now runs only
during a call, and for about 12 seconds while the mesh starts.

**Usernames.** `@username` claims are unique without a server: the oldest claim wins, and every phone applies the same rule. A bug where repeated
searches returned nothing (a global de-duplication set) was fixed.

**Chat interface.** Chat lock and app lock are separate; the paperclip asks for photo permission once and no longer moves the chat; a clearer voice
recording flow; long-press selects and lets you add more; Message info is its own page; wallpaper opacity and blur sliders.

**Links.** Share links are web addresses so chat apps make them tappable (`site/` is published with GitHub Pages); `pulse://` links still work.

**Open.** Group voice and video calls are not built. A three-phone field test (see [TESTING.md](TESTING.md)) has not been done.

## Update — December 2026 (version 1.2)

**Motion.** Menus, pop-ups and dialogs closed instantly because a Modal disappears the moment it is hidden. A small hook (`usePresence`) now keeps them on screen until the closing animation ends. Menus grow out of their corner, pop-ups can be pulled down to close, switches are Pulse's own (`Toggle`), the tab bar and badges animate, header search grows out of its icon, and a pushed screen can be left by swiping in from the left edge (`EdgeSwipeBack`; on phones whose system gesture already owns the edge, the system gesture does the same job). In chats a new message springs in from its side. Checked on an emulator: menu open and close, settings, toggle, swipe-back, search field. **Not seen in motion** (a screenshot cannot catch it): the send animation, older messages sliding up, the attach panel spring.

**Pinned chats.** Sorting existed (hold the pin icon, then drag) but was hard to find. While chats are selected, pinned chats now show a grip that drags at once; a one-time hint explains it. Checked on an emulator.

**Cleanup.** Unused code, stale comments and some same-file duplicates were removed and the project was formatted with Prettier. No behaviour was changed on purpose. Type-check is clean; 279 tests pass on a PC with free memory.

**Known and not fixed.** Ending a secret chat sends the "end" message before wiping, so two phones on a synchronous link answer each other in a loop (the old code does the same; a "Maximum call stack" line is logged and the test still passes). The Appearance screen still says "Pulse restarts once to apply a new look" although themes apply live. `CodeInput.tsx` and `PhotoBackdrop.tsx` look unused. Group calls and the new animations still need a **real-phone check**.

**Photos (HD and dust).** HD re-encodes the original (`HD_STEPS` in `imagePicker.ts`: 2560 px q88, then 2048 q82, then 1600 q78) until it fits 8 MB of base64; the message carries an `hd` flag and the other phone shows an HD tag. Photos that were rotated or edited are not redone from the original, so their edits are never lost. The dust animation (`DustField`, `DustImage`, geometry in `dustMath.ts`, tested) rebuilds a picture from about 70 of its own pieces for about a second. **Needs a check on real phones:** speed of that animation on weak phones, and HD encode time for large camera photos. **Not checked in motion on an emulator** (the emulator was in use for another app).

**Storage and Starred.** Storage & data lists the chats using the most space and can delete one chat's photos and files (`clearChatMedia`). Starred opens a message in its chat (`jumpTo`).

**Fixed from the earlier list.** The secret-chat end loop (the receiving phone now wipes without replying; a test checks it), the "restarts" text, two unused files removed, and copied helpers merged.


**Data at rest (every stored value).** Before, only a list of keys (secret key, phone, contacts, groups, pairings and anything starting `chat.`) was encrypted; the profile, avatar, bio, accounts list (`pulse.meta`), SOS queue, directory state, notes, settings and others sat as plain text in AsyncStorage. Now `storage.ts` encrypts every value except four interface flags (`settings.theme`, `perm.galleryAsked`, `app.welcomeDismissed`, `app.pinSortHintSeen`), so a key added later is protected without being listed. The envelope is `enc1:` + base64(IV, ciphertext, tag), AES-256-GCM with a fresh random IV for every write, key generated inside the Android Keystore (never readable by the app or the disk); the pure part lives in `envelope.ts` and is tested. Reading accepts plain and encrypted.
* **Migration.** On first launch each plain value is encrypted, opened again and compared; only then is the plain copy replaced. If the Keystore fails the plain value stays and is retried next launch. A single AsyncStorage write is atomic, so a crash leaves either the old or the new value, never half.
* **Failure.** A value that cannot be opened (damaged, tampered, or the Keystore key is gone) is left out of memory, never crashes the app, and a copy of the raw text is saved first under `pulselost:<key>` before anything can overwrite it. The decrypt is retried once (a Keystore that is not ready right after boot). On later launches a kept value that opens again is brought back if nothing newer was saved. Deleting an account deletes its kept copies. A photo that will not open shows as missing and stays on disk.
* **Speed.** Unchanged: writes are still cached in memory, serialised per key and chat history is still saved once per burst (1.5 s debounce, one native encrypt of the whole history; photos are separate blobs and are not re-encrypted). More small keys now go through the Keystore at start-up (about 20 more calls, run in parallel).
* **Backup.** Takes the decrypted in-memory copy and seals it with the passphrase, restoring writes through the same encrypted path, so a backup made on one phone restores onto another with that phone's key (tested). Secret chats are still left out.
* **Limits, stated honestly.** (1) Videos, files and voice notes in `pulse_files` are plain files; encrypting them needs streaming decryption inside the native player and file viewers, which is a larger native change not made here. (2) The data is only as safe as the phone's Keystore: on a phone that is rooted *and* unlocked, malware running as Pulse can ask the Keystore to decrypt (the key is not tied to the PIN or fingerprint). (3) The value is not bound to its key name, so someone with write access to the files could swap one encrypted value for another; they still cannot read or edit one. (4) iPhone has no Keystore module and is unchanged. (5) Android's own backup is already off (`allowBackup=false`), so a restored phone cannot receive undecryptable data that way. Not field-tested on a real phone yet (the Keystore module itself was not changed).

## Update — December 2026 (version 1.3)

**Speed pass (JS only).** Causes found and fixed: `MessageBubble` was redrawn for every change (now `React.memo` with a comparator, and the chat screen passes stable handlers that read `latest.current`); old bubbles faded in while scrolling (now only messages under 2.5 s old animate); photo progress redrew the chat per chunk (2% steps in `setProgress`) and started a history save each time (the `progressOnly` flag); `boxTo`/`openBox` redid Curve25519 on every call (shared key cache in `crypto.ts`); `peersStore` rebuilt `peers` on every hello and prune (now a no-op unless something visible changed); `LinearTransition` objects were created on every render (now constants); `trimCarry` scanned every carried packet for each packet (now at most every 5 s); screens behind the current one are frozen (`enableFreeze`). **Pinned-chat drop.** The drag offsets were reset on the UI thread before the new order rendered; they are now reset when the order changes, the row layout animation is switched off for a moment, and `setPinOrder` saves the order in one write.

**Checked.** Type-check clean; 478 tests pass (2 skipped; run with `--maxWorkers=2`, the full run can time out `groupCall` and `directPins` under heavy parallel load but both pass alone). A release build on an emulator opened the chat list, a group chat, a one-to-one chat with a photo, a GIF and a sticker, the emoji/GIF/sticker panel, and a pinned-chat drag and drop, with no errors. **Not checked:** smoothness itself. The emulator reports nearly every frame as slow (software graphics) and is not a usable measure, so a **real-phone check is still needed**. Photos took 1–2 minutes to appear on the overloaded emulator.

**Keys.** The GIF-search key moved from `src/config.ts` to `src/secrets.ts` (committed empty; the real value is a GitHub secret and a private local file). A development signing secret that had been committed in `server/.env.example` was removed. **Still open:** `SERVER_SEAL_SECRET` (SOS sealing) is committed in `server/.env.example` and matches `serverPublicKey` in `src/config.ts`, so anyone could read relayed SOS locations; it must be replaced before release. The SIM icon is still self-declared (a modified app can show it); a signed-certificate check was built, then removed by decision because a copy can strip any check.

## Update — December 2026 (version 1.3.1)

**GIFs and stickers did not play.** React Native on Android shows only the first frame of a GIF or animated WebP unless Fresco's `animated-gif`, `animated-webp` and `webpsupport` modules are in the app; Pulse never added them. They are now in `android/app/build.gradle` at the same version as React Native's own Fresco (3.2.0). Checked on an emulator: six screenshots a second apart of one GIF gave six different pictures (before the change: the same picture). **The 1.3 release shipped with this bug**, because earlier checks only looked that GIFs and stickers appeared, not that they moved.

**Sizes and the panel.** Chat stickers are 52% of the screen width (at most 240), GIFs 76% (at most 320, up to 460 high); the picture pop-up is half the screen high. `ChatPanel` takes the same pull-up handle as `AttachPanel` (`maxHeight`, `expanded`, `onExpandedChange`, `onClose`); Back shrinks it first. GIF lists (saved and online) are two columns.

**Profile pictures.** `pickProfilePhoto` now picks at 1600 px, opens `AvatarCropHost` (square frame with a round guide, drag, pinch, double-tap; the maths is in `avatarCropMath.ts` and tested), cuts the chosen square natively (`composePhoto` crop) and shrinks it to fit the broadcast limit (`fitPhoto`). Used by the profile, onboarding, edit profile and group pictures. If the native part is missing it falls back to the old behaviour. Checked on an emulator with a tall screenshot: the frame, the drag, Use photo and the saved picture (profile page and account row). **Not checked:** pinch (a two-finger gesture cannot be sent with adb) and the camera path.

**Gestures from the audit.** Swipe down or up closes the full-screen photo (checked on the emulator). New messages no longer pull a chat that is scrolled up; a round button (`far` after 250 units of scroll, with a count) goes back to the newest (checked). `keyboardDismissMode="on-drag"` on the chat list. Haptic at the swipe-to-reply threshold. Discard confirmation when closing a status composer with content (`beforeRemove`, so the system back and edge swipe are covered too). Edit profile photo actions are real buttons; the contact's picture is tappable.

**Found but not done** (from a read-only audit of the whole app, 27 findings): pop-up cards can only be pulled down by their title; no swipe between the Emoji, GIF and Sticker tabs (a horizontal scroller inside the panel would fight it); no swipe between the Chats, Status and Calls tabs; the status viewer cannot swipe to the next person; double-tap zoom and pinch zoom are around the centre, not under the fingers; no Undo after swiping a chat to pin or archive it; the Media screen's photo viewer has no Save; Starred has no Undo; the photo editor and composer discard edits without asking; several icon buttons are 34–40 dp (they have extra touch room); the tab labels are 10 px. Home gesture: tested on the emulator; a swipe from the very bottom edge goes to the home screen. Android only counts a swipe as the home gesture if it starts in that strip, and nothing in Pulse blocks it.

## Update — December 2026 (version 1.3.2)

**From the audit.** `UndoBar.tsx` (`showUndo` + `<UndoHost/>` at the app root, 5 s) is used by the chat-list swipe (pin, archive) and by Starred. The photo editor and the media composer ask before discarding (`alertDialog`). The Media screen viewer got `onSave` (an HD preview asks for the sharp copy first, as in the chat). Double-tap zoom in `ImageViewer` goes to the tapped point. `OnlinePictures` has a Try again button. `StatusViewerScreen` continues to the next person with unseen updates after the last item (`nav.replace`). Pinned-chat handle, Starred star and panel buttons have 44 dp touch areas; tab labels are 11 px.

**Mistake made and undone.** A sideways swipe between people was added to the status viewer and removed again at the user's request: a sideways swipe means "go back" everywhere else in Pulse, and WhatsApp and Telegram move status with taps. Rule: do not give a horizontal swipe a second meaning.

**Android navigation.** Checked on the emulator in both modes (`cmd overlay enable com.android.internal.systemui.navbar.threebutton` / `.gestural`; the mode was put back afterwards). Both: the tab bar, new-chat button, message box and emoji panel sit above the system area (Pulse uses the window insets; nothing is drawn under the buttons or the gesture bar). The system Back button: panel, then chat, then the app. The home gesture from the very bottom edge goes home.

**Still not done:** pop-up cards only pull down by their title (they are centred cards, not bottom sheets); no swipe between the Emoji, GIF and Sticker tabs (a horizontal scroller inside the panel would fight it); no swipe between the main tabs; pinch zoom is around the centre; zoomed in, you cannot swipe on to the next photo at the edge; no double-tap to react; the status viewer change is not checked on a device (no status updates on the test emulator).

## Update — December 2026 (version 1.3.3)

**Why chats froze.** Measured with a temporary timer that logged every time the app's JavaScript was busy for 80 ms or more. Opening and scrolling a chat with GIFs froze it for 0.5–2.4 s several times (on a fast PC emulator). The cause: `<Image source={{uri: 'data:…;base64,…'}}>` hands the whole picture (up to several MB of text) over the bridge on every mount. A test build that skipped pictures over 20 000 characters removed nearly all the freezes. The fix is `StoredImage` / `StoredDustImage` / `usePictureAddress` (`src/components/StoredImage.tsx`): the picture is written once to `cacheDir/pics` by the native `cachePicture` (the folder is trimmed to 300 MB, oldest first; a missing file is made again once on an image error) and drawn from its `file://` address. Used for chat photos (with the dust animation), stickers and GIFs, albums, the sticker panel, the Media strip and screen, Starred and the viewer. After the change the Conversation screen logged no freeze in the same scenario.

**Loading a chat blocked everything (found from a user report, then fixed).** `hydrateMedia` read the last 12 pictures one by one: `AsyncStorage.getItem` (the encrypted text, about 1.8 times the picture), a native decrypt that returned the whole picture as text, a store update per picture, and then `StoredImage` sent the same text back to native to write a cache file. That is three multi-megabyte string transfers per picture on the thread that also handles taps and scrolling; an HD photo is up to 8.8 million characters. Now pictures live in a **vault** (`SecureStoreModule`: `vaultPut`, `vaultGet`, `vaultOpen`, `vaultDelete`, `vaultNames`; AES-GCM files under `filesDir/vault`, same Keystore key). `vaultOpen` decrypts natively into `cacheDir/pics` and returns a `file://` address (`PictureCache.kt` trims the folder to 300 MB). `storage.ts`: `saveBlob` writes to the vault; `blobFile(key, ext)` returns the address; `loadBlob` and `pictureBytes(address)` return the bytes only for saving, forwarding, adding to stickers, the chat background and the like; old AsyncStorage pictures are moved into the vault on first use (the old copy is only removed after the new one is saved); `removeBlob` and `deleteAccount` clear both places. A message's `image` is now either the base64 text (a picture that just arrived) or a `file://` address; `StoredImage` draws either, and `reopenMedia` makes the file again if Android cleared the cache. `hydrateMedia` now covers the newest 40 pictures. GIFs and stickers are drawn only while their row is on screen (`rowVisibility.ts`, fed by the list's viewability callback).

**What the emulator showed.** With pictures switched off, chats stopped freezing (so the pictures were the cause). Idle for 25 s in a chat with three GIFs the app froze 7 times; in a chat without GIFs, 0 times: animated GIFs are expensive on this emulator (software graphics, 4 GB memory in use and swapping). Runs of the same build varied from clean to several 1–3 s freezes, so single runs on this emulator cannot prove an improvement; only a real phone can.

**Still slow (not fixed).** Start-up: about 0.7–1.1 s unlocking saved data (`initStorage`), about 1 s drawing the chat list for the first time, and a freeze of about 0.7 s a few seconds later whose source is not found (the stores started by `bootstrapMesh` each take under 10 ms, and the pure-JavaScript encryption costs only a few ms). Real-phone speed has not been measured. The engine's own profiler cannot be switched on from JavaScript in a release build.

**Sticker packs.** `MediaFilesModule`: `zipList` (names and real sizes, nothing kept) and `unzipEntries(names)` (only the named files) over one `walkZip` reader (400 MB / 5000 files is the zip-bomb guard). `stickerPack.openPackFrom` lists the ZIP, reads the small text files (`title.txt`, `contents.json`), plans the stickers (`planZip`: icon left out, natural order or WhatsApp's order), reads them in groups of at most 8 MB and keeps them as packs of 30 (`partName`). `PackCard` / `PackCover` (2 × 2) show the preview; `ProgressBar` shows progress; `importFromPhone` got `onProgress`. `isAnimatedWebp` / `fitsAsSticker` keep animated WebP up to `MAX_ANIMATED_STICKER_CHARS` (700 000) instead of flattening it. `ShareInScreen` and `openPackFrom` now hydrate the sticker store first (adding a pack to an unloaded store replaced the saved ones). `Screen` edges were wrong on the Share and Stickers screens (content under the transparent header). The chat panel's tallest size now comes from the measured chat height, so the keyboard cannot push it under the header.

**Checked on an emulator.** The 130-sticker pack (five packs), a small `.wastickers` opened from outside (name, count, icon left out), the video-only message, the new cover, the pack menu and the New pack sheet; chat photos and GIFs draw and move. **Not checked:** a real WhatsApp or Telegram pack, a real animated WebP (unit tests only), the gallery step of New pack, and everything on a real phone.

**Still not done:** video (.webm) stickers cannot be imported (they are videos; options are a still first frame or a converter); the three start-up freezes above; the audit items listed under 1.3.2.

## Update — December 2026 (version 1.3.4)

**Video stickers.** A sticker may now be `video/webm` or `video/mp4` (`StickerMime`; `isVideoMime`, `looksLikeVideo` checks the first bytes, `MAX_VIDEO_STICKER_CHARS` 8 million characters, about 6 MB). It is stored and sent exactly as it came, so a 2 MB video stays 2 MB. `chatStore.cleanMedia` accepts the new types from the wire (an older Pulse shows one as a broken photo). `services/mimeExt.ts` holds the one `extOfMime`. Drawing is done by a native view, `PulseVideoView` / `PulseVideoManager` (registered in `PulseNativePackage`), wrapped by `components/VideoSticker.tsx`; `StoredImage` uses it for any `video/*` type. It shows the first frame (`MediaMetadataRetriever`, a small cached bitmap) and plays with `MediaPlayer` on a `TextureView` only while `playing` is true, and releases the player when not. The video surface has to stay visible (Android makes no surface for a hidden one, which is why the first build never played), with the still frame on top until playback starts. Chat bubbles and the picture sheet play; grids and covers show the first frame. No new library.

**ZIPs.** Two Android problems found with a real pack (48 WebM stickers): (1) Android 14 (`ZipPathValidator`) refuses entries whose names start with "/" or contain "..", so `walkZip` clears that check on Android 14 and later (only the bare file name is used and any name containing ".." is skipped); (2) Android's streaming `ZipInputStream` reports uncompressed entries whose size is written after the data as size 0 instead of failing, so such a zip looked empty. `walkZipStream` now throws on an uncompressed entry of unknown size and `walkZip` falls back to `walkZipFile`, which copies the zip into the cache folder and reads it through its index with `ZipFile` (names already handed over are not repeated). `ZipWalker` is the shared per-entry logic. The zip import accepts `.webm` and `.mp4` files, up to 6 MB each; only `.tgs` (Telegram's Lottie) is refused.

**Checked on the emulator.** The real pack opens (cover from the first frames, 48 stickers, "Added as 2 packs of up to 30"), imports with a progress bar, a video sticker sent in a chat is drawn, and it plays: the picture changes from frame to frame (counted with raw screenshots, because ordinary screenshots cannot show motion). **Not checked:** a real phone, a second phone receiving a video sticker, and an MP4 file. 509 automated tests pass.

## Update — December 2026 (version 1.3.5)

**More sticker kinds.** `StickerMime` now also holds `image/gif` and `application/x-tgsticker` (`TGS_MIME`, in `services/mimeExt.ts` with `isLottieMime` and `extOfMime`). A `.tgs` is a gzipped Lottie file and a plain Lottie `.json` is kept under the same type; `looksLikeLottie` checks the first bytes (gzip 1F 8B, or "{"). They are drawn by `PulseLottieView` / `PulseLottieManager` (new Android library `com.airbnb.lottie:lottie:6.4.0`, the only addition), wrapped by `components/LottieSticker.tsx`; `StoredImage` picks the video or Lottie view from the type. The native view unzips a .tgs by its first bytes, shows frame 0 when not playing and loops when playing. `stickerPack.ts`: the ZIP reader accepts `.webp .png .apng .gif .jpg .jpeg .heic .heif .avif .bmp .webm .mp4 .tgs` (JPEG, HEIC, AVIF, BMP are turned into a picture by `fitSticker`; APNG is kept as a PNG, so it shows its first frame); `openSingle` opens one sticker file (including Lottie `.json`, checked by content) as a pack of one. `chatStore.cleanMedia` accepts any sticker type from the wire.

**Playing in the sticker panel.** The grid worked out which stickers are on screen with the list's viewability callback, which never fired, so panel stickers stayed still. It now uses the scroll position (`visibleRows`) and `extraData`. An earlier build also capped playing videos at 6; that cap was removed (it was my own invention): `PulseVideoView` starts every sticker that is told to play, and only if the phone has no decoder left does one wait (`waiting`) until another stops.

**Checked on the emulator.** A hand-made .tgs (a spinning square) imports as a pack with a cover, is drawn in the panel, and turns (it was seen rotated and pixels change on every frame); a video sticker in the panel changes frame to frame. **Not checked:** a real Telegram .tgs (the test file is simple; Lottie does not support every After Effects feature), a real phone, a second phone receiving these, GIF/HEIC/AVIF/MP4 files, Share-sheet intake of a single sticker file (only the file picker takes one). 513 automated tests pass.
