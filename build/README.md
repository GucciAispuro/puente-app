# Desktop assets

Run `npm run icons` from the project root to regenerate the desktop icon,
the two macOS tray images and the web icons, including `web/public/mark.svg`.
The tray uses a simplified bridge so it stays readable at 16 pixels.

On macOS, `npm run micro:build` writes the optional
[AI Micro helper](../native/README.md) here. Keep that executable out of Git.
Packaged applications go in `release/`.
