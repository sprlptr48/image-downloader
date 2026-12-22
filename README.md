# Image Downloader

A Firefox for Android extension that finds the images on a page and saves them
as separate files in their original format, or as one ZIP. No data collection,
no third-party code, no build step.

Meant for saving pictures you have the right to keep, such as ones you bought.

**Status:** tested in desktop Firefox. The panel opens on Android; saving on
Android has not been verified yet.

## Use

Tap **Menu → Extensions → Image Downloader** on any page. Tap it again to close.

- Tap thumbnails to select, then **Save files** (separate images, original
  format) or **Download ZIP**.
- **Save** downloads a single image.
- **Tap to pick** saves the image you touch on the page, even under an overlay.
- **Rescan** after scrolling, for images that load late.

## Try it on your phone over USB (temporary, gone when the run ends)

1. Phone: enable Developer options → **USB debugging**.
2. Firefox on the phone: Settings → **Remote debugging via USB**.
3. Plug in, accept the prompt, check that `adb devices` lists the phone.
4. In this folder:

       npx web-ext run -t firefox-android --firefox-apk org.mozilla.firefox

   `adb devices` shows the serial to pass as `--adb-device` if asked.

## Install permanently

Firefox for Android only installs extensions signed by Mozilla. "Unlisted"
signing is free and does not publish the extension in the store.

1. Create API keys at https://addons.mozilla.org/developers/addon/api/key/
2. In this folder (PowerShell):

       $env:WEB_EXT_API_KEY = "<issuer>"
       $env:WEB_EXT_API_SECRET = "<secret>"
       npx web-ext sign --channel=unlisted --artifacts-dir ../dist --ignore-files README.md LICENSE amo-metadata.json

3. Copy the `.xpi` from `../dist` to the phone.
4. Firefox: Settings → About Firefox → tap the logo 5 times. Go back to
   Settings → **Install extension from file**.

To update, raise `version` in `manifest.json` and sign again.

## Publish on addons.mozilla.org

Set the API keys as above, then:

    npx web-ext sign --channel=listed --amo-metadata=amo-metadata.json --ignore-files README.md LICENSE amo-metadata.json

Mozilla reviews listed add-ons. Each upload needs a new `version`. A version
number already signed as unlisted cannot be reused.

## Limits

- Android has no extension downloads API, so files are saved through a
  download link. Firefox may ask you to confirm each one; ZIP asks once.
- Images drawn as tiles, inside DRM-protected viewers, or on a canvas holding
  cross-origin pixels cannot be saved whole.
- An expired `blob:` image is redrawn from the screen copy and saved as PNG.
- It gets the largest version the page refers to. If the site gives the full
  file only through its own purchase/download button, use that.

## License

[MIT](LICENSE)
