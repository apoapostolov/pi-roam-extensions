# Inline images

See images right in the Pi Roam chat, instead of opening each one from its file name.

![Inline image gallery in chat](docs/inline-images.png)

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

## Annotate an image

Open an image and choose **Annotate** to draw, highlight, add shapes or text, select and move marks, and undo or redo edits. Choose **area** to select a crop for downloading the annotated PNG. Crops cannot be attached: clear the area selection to attach the full image and annotations to the originating conversation’s draft. Select any mark and choose **Add or edit label**, or click its label to edit it. Text and pins open a label editor when created. Attaching does not send the draft; it adds a PNG (up to 20 MiB) and a compact JSON sidecar (up to 50 KiB). The sidecar contains ordered marks, labels, origins and normalized geometry relative to the original image, and the full-image rectangle in original pixels. It contains no source path. Both files and their contents may be sent to the model provider; a drawn mark is not redaction. Host attachment and model input limits may prevent delivery or interpretation. An attached file gets a unique filename, and the viewer waits for both file chips in the draft before closing. If confirmation times out, check the draft and remove any partial attachments before trying again. Attachment is unavailable in nested conversation drop zones to avoid attaching it to the wrong draft. The original image is never changed. Edits are kept separately for each image while its gallery remains mounted; they are not saved across a page reload. Download the PNG to keep them.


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


The annotation geometry and drawing layer are adapted from [Image Review](https://github.com/rolandkakonyi/pi-roam-image-review) by Roland Kákonyi, under the MIT license; see `LICENSE-image-review`.
