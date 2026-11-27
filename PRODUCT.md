# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

(Responsive web app and installable PWA used on desktop, Android and iOS browsers. Capacitor shells in `client/android` and `client/ios` wrap the deployed site; they are not a separate native design language.)

## Users

The public. Anyone can sign up with an email, choose a unique username, and add friends by username. Primary situation: people on their phones and laptops talking to a small set of close friends, often over a long evening (chatting, calling, watching something together).

## Product Purpose

A private place to hang out with friends online: 1:1 messages and photos, voice and video calls, screen sharing and synced watch parties, with presence and "what I'm doing" status. Success means friends choose it over Discord or WhatsApp for their everyday conversations because it feels both warm and trustworthy.

## Positioning

Hangout and privacy carry equal weight. Everything friends exchange (messages, photos, call setup, even which video a watch party is playing) is end-to-end encrypted with keys the server never sees, and there are view-once photos and screenshot deterrents. Privacy is real but shown quietly; the product should feel social first, not like a security tool.

## Operating Context

- Mostly phone-sized screens, often at night, often one-handed; also desktop for screen sharing and watch parties.
- Long sessions: a chat stays open beside a call or a video.
- Friends verify each other with safety numbers.

## Capabilities and Constraints

- Google sign-in only (verified email), unique usernames, friend requests by username. A secret PIN (never sent to the server) unlocks the end-to-end encryption key on new devices.
- E2EE 1:1 chat with images, view-once photos (one view, 10 seconds, watermarked), typing indicators, read receipts, message deletion.
- Profiles: avatar, banner, display name, bio, accent color, presence (Online, Idle, Do Not Disturb, Invisible), custom status with emoji, Discord-style activity ("Playing …").
- Voice/video calls, screen share with audio, minimized call window, call history in chat.
- Watch parties: YouTube or direct video links, shared play/pause/seek, reactions.
- Screenshot prevention is best effort on the web; the Android app blocks it, the iOS app hides content while the screen is recorded and reports screenshots.
- Group chats and servers do not exist yet. Do not design for them as if they did.
- No password recovery for encrypted history (deliberate).

## Brand Commitments

Product name: VSChat. The user confirmed that colors, fonts, logo and the current purple/cyan look can all be replaced.

## Evidence on Hand

No users, testimonials, press, or metrics yet. Do not invent any.

## Product Principles

1. Friends first: the people and what they are doing lead every screen; chrome stays out of the way.
2. Quiet trust: encryption is always on and always truthful, stated in plain words where it matters, never as decoration.
3. Feels native on a phone: touch targets, safe areas, and gestures behave like an installed app.
4. Calm for long evenings: dark, low-glare, readable for hours.
5. Honest states: say exactly what happened (delivered, opened, missed, reconnecting).
