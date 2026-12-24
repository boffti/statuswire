# Putting the wall on a TV

## Wall mode

Turn on **Wall mode** in the ⋯ menu, or press `W`. The wall then shows its tiles and nothing else: no header, no side panel, no timeline and no editing controls. It fills the screen without scrolling.

Wall mode lays the wall out as if the screen were 1280 by 720 and then scales it up to fill the real screen, so every word grows with the screen. On a 1920 by 1080 screen everything is drawn 1.5 times its usual size, and on 3840 by 2160, 3 times. A screen smaller than 1280 by 720 keeps the usual sizes.

Where even the usual sizes would cut services off (a screen under 1024 pixels wide, one too short for every service, or one too small for its incident cards), wall mode uses the phone layout instead, with as many columns as the width allows. Each service gets a tile while they fit, then an icon with its name, then the icon alone. When even icons do not fit, the last cell says "+N" and opens the full list, and incident cards that do not fit become one "+N incidents" row that opens the same list.

Adding `?wall` to the address opens the wall straight into wall mode, for example `https://app.statuswire.foo/?wall`. It works with a view link too: `https://app.statuswire.foo/?wall#w=<code>`. The menu switch adds or removes `?wall` in the address, so a reload keeps the mode. Nothing else is saved.

While wall mode is on, the wall asks the browser to keep the screen awake, with the Screen Wake Lock API. The wall asks again each time the tab is shown. A browser without the API, or one that says no, gets no lock and no message; turn off the TV's own sleep timer as well.

To leave wall mode, press `W` or `Esc`, or move the pointer to the top right corner and select **Leave wall mode**. On a touch screen the hidden button lets taps through to the service under it; touch the wall with two fingers at once to show it for 4 seconds, then tap it. The wall goes back to the layout it had before.

## Three ways to get it onto the TV

**The TV's own browser.** Open the wall's address with `?wall` in the browser built into the TV. The wall, its list and the wake lock all live in that browser. A view link is the easiest way to bring your list across, with the parts you chose: make it on your computer with **Get view link**, add `?wall` before the `#`, and open it on the TV.

**Casting a tab.** Open the wall with `?wall` in Chrome on a computer and cast the tab. Google's help says that "When casting a tab, you are limited to a maximum of 720p (if supported by your computer)", and that the computer has to stay on throughout the cast. ([Google Cast-enabled site vs. casting a tab](https://support.google.com/chromecast/answer/3265953?hl=en), read 2026-12-17.) So casting cannot show the wall sharper than 720p, and it stops when the computer is turned off.

**A small computer.** Plug any small computer that runs a current browser into the TV, and open the wall's address with `?wall` in that browser, set to full screen (`F`). This is the same as the first way, with a browser you choose.

## Embedding the wall in another page

**Copy embed code** in the ⋯ menu copies an `<iframe>` that shows your wall's catalogue services, with the parts you chose, read-only and in wall mode, inside another page such as an internal dashboard. It points at `/embed#w=<code>`, which holds the same code as a view link. The embedded wall never reads or changes the wall saved in that browser. `/embed` is the only address of the wall that another site may frame; every other address tells the browser to refuse.

The embed lays itself out like wall mode, so it fits any frame from 320 by 240 up without scrolling: the desktop layout where it fits, the phone layout everywhere else. [Putting the wall inside other tools](embed-anywhere.md) has the steps for Notion, Confluence, SharePoint, Datadog and signage players.
