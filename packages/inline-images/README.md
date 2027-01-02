# Inline images

See images right in the Pi Roam chat, instead of opening each one from its file name.

![Inline image gallery in chat](docs/inline-images-1.png)

![Inline image gallery in chat](docs/inline-images.png)

Requires Pi Roam `^1.12.0` (1.12.0 or newer).

## Install

```text
pi-roam plugin install npm:@apoapostolov/pi-roam-inline-images
```

Or add this repository as a source and turn on **Inline Images** in Plugins.

## What shows

- **Under an answer:** the image files it mentions. If it mentions none, the images the agent read, generated or got from a tool in that turn.
- **Under your messages:** the images you attached, pasted or named with `@`.

## Layout

- One image: centered.
- Two images: two equal tiles side by side.
- Three or more: one large image on the left and a 2×2 grid on the right; the last cell shows `+N` for the rest.

Click an image to open the darkroom (zoom, pan, save, copy). Right-click an image for Save, Save as, Copy to clipboard and Copy to prompt.

PNG, JPEG, GIF, WebP, AVIF, BMP and SVG files show, up to 40 MB each.

## Limits

- An answer's images show once it is finished, not while the agent works.
- Images on the web stay links. Loading one by itself would tell its server that you read the answer, and its address can carry data out.
- Files are read as you, with your own access to the machine. One that has moved or that you may not read shows nothing.

## Develop

```sh
npm run format
npm run check
npm test
```

## License

MIT
