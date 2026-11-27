---
name: VSChat
description: Night Network. Friends as the lines still running tonight.
colors:
  night-navy: "#0d1424"
  panel: "#111a2e"
  panel-raised: "#162138"
  elevated: "#1c2945"
  line: "#253556"
  muted: "#8e9bb9"
  sign-white: "#f2efe6"
  route-blue: "#6fb4ff"
  route-blue-strong: "#8cc4ff"
  ink-on-blue: "#0b1a2e"
  route-teal: "#2ec4b6"
  status-running: "#3ad07a"
  status-idle: "#f0a13a"
  status-stop: "#ff5d50"
  status-offline: "#5f6b88"
typography:
  display:
    fontFamily: "Overpass, ui-sans-serif, system-ui, sans-serif"
    fontSize: "2.25rem"
    fontWeight: 800
    lineHeight: 1.05
    letterSpacing: "-0.03em"
  title:
    fontFamily: "Overpass, ui-sans-serif, system-ui, sans-serif"
    fontSize: "1.75rem"
    fontWeight: 800
    lineHeight: 1.2
    letterSpacing: "-0.02em"
  body:
    fontFamily: "Overpass, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.9375rem"
    fontWeight: 400
    lineHeight: 1.6
    letterSpacing: "0em"
  label:
    fontFamily: "Overpass, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 700
    lineHeight: 1.3
    letterSpacing: "0em"
rounded:
  sm: "6px"
  md: "8px"
  lg: "12px"
  xl: "16px"
  full: "9999px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "12px"
  lg: "16px"
  xl: "24px"
components:
  button-primary:
    backgroundColor: "{colors.route-blue}"
    textColor: "{colors.ink-on-blue}"
    rounded: "{rounded.md}"
    height: "48px"
    padding: "0 16px"
  button-primary-hover:
    backgroundColor: "{colors.route-blue-strong}"
  input:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.sign-white}"
    rounded: "{rounded.md}"
    height: "44px"
    padding: "0 12px"
  sign-band:
    backgroundColor: "{colors.route-blue}"
    textColor: "{colors.ink-on-blue}"
    height: "48px"
    padding: "0 16px"
  bubble-mine:
    backgroundColor: "{colors.route-blue}"
    textColor: "{colors.ink-on-blue}"
    rounded: "{rounded.xl}"
    padding: "8px 14px 6px"
  bubble-theirs:
    backgroundColor: "{colors.elevated}"
    textColor: "{colors.sign-white}"
    rounded: "{rounded.xl}"
    padding: "8px 14px 6px"
---

# Design System: VSChat

## Overview

**Night Network.** VSChat borrows the visual language of a city's late-night transit network: matte night-navy enamel, one route blue, and flat route-colour bullets. Each friend is a line on the board; their presence reads like a service status ("Running now", "Idle", "Not running"). The world contributes type, palette, density and one signature move. Navigation, inputs and controls stay the standard ones people already know from chat apps.

It is built for long evenings on a phone: dark, low-glare, flat. It deliberately refuses the category default of purple/cyan gradients, frosted glass and glow.

## Colors

### Primary
- **Route Blue** `#6fb4ff`: the one accent. The sidebar sign band, primary buttons, your own message bubbles, links, the focus ring, selection and the caret. Text on it is always **Ink on Blue** `#0b1a2e` (about 8:1).
- **Route Blue Strong** `#8cc4ff`: hover/pressed state of route-blue surfaces only.

### Secondary
- **Route Teal** `#2ec4b6`: secondary route colour, used for info icons and as a line on the route map.

### Neutral
- **Night Navy** `#0d1424` is the ground. Panels step up through `#111a2e` → `#162138` → `#1c2945`, and hairlines use `#253556`.
- **Sign White** `#f2efe6` is the text colour: warm and off-white, never pure white on navy.
- **Muted** `#8e9bb9` is secondary text, tinted blue from the ground rather than grey.

### Status
Green `#3ad07a` running/online, amber `#f0a13a` idle, red `#ff5d50` do-not-disturb, destructive and missed, slate `#5f6b88` offline. Status colours only appear where they carry meaning.

### Named Rules
- **The One Route Rule.** Route Blue is the only accent on any screen. Friend bullets are the only other source of hue, and each is that friend's own chosen colour.
- **The Flat Enamel Rule.** Fills are flat. No gradients, glows, frosted glass or blur used as decoration. A blur is allowed only where it does a job (the privacy shield over a chat), and so are dark scrims over video for legibility.

## Typography

One family: **Overpass**, a free typeface descended from the US Highway Gothic signage letters. It's self-hosted as a variable font in `client/public/fonts`.

### Hierarchy
- Display: 36px/800, -0.03em. Used only for the sign-in headline.
- Title: 28px/800, -0.02em. Page titles ("Log in", profile names).
- Body: 15px/400, line height 1.6. Messages and prose.
- Name: 15px/600, or 700 when unread.
- Label: 12–13px/700. Section labels ("Direct messages", "Online — 1") in sentence case.
- Times and counts use tabular figures (`.tabular`).

### Named Rules
- **Weight, Not Case.** Rank is carried by weight (400 → 600 → 700 → 800), never by uppercase, tracked micro-labels.

## Layout

A 4px grid. Desktop is a 300–320px sidebar plus the work area. Both top bars are exactly 48px tall, so the sign band and the chat header share one horizontal line. On phones the sidebar list is the home screen, and chats push in with a back arrow. Safe-area insets are respected everywhere.

## Elevation & Depth

Depth comes from stepping panel tones first. Real shadows (offset plus soft blur) are reserved for things that float: modals, toasts, the status menu, the incoming-call card and the mini call window.

## Shapes

Inputs and buttons use 8px corners and lists use rounded rows. Chat bubbles use 16px corners, with the corner on the sender's side tightened. Bullets, avatars and status dots are full circles. The app icon is two stations joined by a route line.

## Components

### Buttons
Primary buttons are a flat route-blue fill with ink text, 48px tall at full width (40px inline), and turn to route-blue-strong on hover. Secondary actions are a text colour on transparent with an elevated hover. Destructive actions use the stop colour, and hang-up is a red pill.

### Inputs / Fields
Inputs are a panel fill with a 1px line border, and the border turns route blue on focus; no ring or glow. A field whose container already shows focus opts out of the global outline.

### Navigation
The sidebar has the route-blue sign band (logo and wordmark), then search, Friends, and "Direct messages" rows. The active row is an elevated fill; there is no side stripe.

### Route Bullet (signature)
When there's no photo, the avatar is a flat disc in the friend's chosen route colour with their initial in 800 weight. The ink colour is computed for contrast. The status dot sits on the bullet's edge, ringed in the surface colour.

### Service Status Line
In a DM row, the second line shows, in priority order: typing → activity → last message → custom status → service status ("Running now", "Idle", "Do not disturb", "Not running"). A status change restyles the row in place.

## Do's and Don'ts

### Do:
- Use Route Blue for one job per region, with ink text on it.
- State encryption once per screen, in plain words.
- Draw icons from lucide (one stroke weight); use real SVG for illustrations.

### Don't:
- Don't add gradients, gradient text, glass, glow halos or coloured drop shadows.
- Don't use uppercase tracked eyebrow labels or emoji as icons.
- Don't bring back yellow as an accent (the user rejected it).
- Don't use the colours of transit lines inside controls; they are for identity and status only.
