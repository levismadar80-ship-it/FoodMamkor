<!-- claude-projects-attribution: {"github_login":"sapirschnapp"} -->
_Requested by **many files are missing from the bladerfnios, devicesh pkt8** · [project thread](https://claude.ai/code/project/chan_012An1cYf6zVpChkmTfa5HWa?thread=cmsg_012An1cYf6zVpChkmTfa5HWa4XHew3BHPjv6W8cxkbFMJY)_

Title: fix: a tap on the middle of a photo opens it, also beside a video (MEH-4467)

On a phone, a business with a video and four photos had a small photo over the middle of the big one. A tap there changed the photo instead of opening it.

With a video the row of small photos stands above «סרטון», at the height of the photo's middle. It now has three places, the last one «+N», so it ends before the middle, and stands 4px higher.

Fix proof: `ImageGalleryGrid.test.jsx`, «a video and 4 photos» and «a video and 12 photos», fail with four places
Prevents: the same test, for 2, 3, 4 and 12 photos
Siblings: the gallery without a video was measured the same way: the middle is free
New tests: `ImageGalleryGrid.test.jsx`, four cases of a gallery with a video
Measured: a model of the row in Chromium, 10 phone widths (320 to 767) by 7 text sizes (100% to 200%): 56 of 70 covered the middle before, 0 after. Not opened on a real page: no demo business has both a video and four photos.

Refs MEH-4467

🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_01NkoF2a5dRBY7whcWCaHpp6
