# Range request test

Checks whether a web host serves part of a file (an HTTP Range request) correctly. Packed data files depend on this; see `assets/js/pack/reader.js`. Run it once on each host you're considering, before anything is built on packs.

## Files

- `range.html`: the test page. It asks the host twice for 100 bytes from the middle of `test.bin`, checks the bytes and prints the result. It only contacts its own site.
- `make-test-bin.mjs`: creates `test.bin` (5 MiB) on your computer. The file isn't kept in the project.

## Steps

1. Make the test file (needs Node 18 or later):

   ```
   cd tools/range-test
   node make-test-bin.mjs
   ```

   This writes `tools/range-test/test.bin` (5,242,880 bytes).

2. Upload `range.html` and `test.bin` to the host, in the same folder. Use a throwaway site or folder so the test file doesn't end up in the real site's history.
   - **Cloudflare Pages:** create a project with direct upload and upload a folder holding just these two files. Or run `npx wrangler pages deploy <folder>`.
   - **GitHub Pages:** push the two files to a throwaway repository and turn on Pages for it.

3. Open `https://<your-site>/range.html` in a browser. The big line at the top says **PASS** or **FAIL**. Under it, each of the two requests shows:
   - status;
   - bytes received;
   - Content-Range;
   - Content-Length;
   - Content-Encoding;
   - Content-Type;
   - Accept-Ranges;
   - Cache-Control;
   - Age;
   - CF-Cache-Status;
   - ETag.

   Take a screenshot of the whole page.

4. Also run the same check from a terminal, twice:

   ```
   curl -s -D - -o /dev/null -H 'Range: bytes=1000000-1000099' -H 'Accept-Encoding: gzip, br' https://<your-site>/test.bin
   ```

   Copy both outputs.

## What PASS means

Both requests must have all of these:

- status `206`;
- `Content-Range: bytes 1000000-1000099/5242880`;
- `Content-Length: 100`, and 100 bytes received;
- no `Content-Encoding` (or `identity`), which means the host doesn't re-compress the file;
- exactly the expected bytes, which the page recomputes and compares.

If the host ignores the Range header and starts sending the whole file (status `200`), the page stops the download at once and reports FAIL.

## What else to note

These don't decide PASS or FAIL, but they matter for packed data:

- **Request 2 `Age` or `CF-Cache-Status: HIT`:** the CDN cached the file and served the slice from its cache. This is good.
- **`Cache-Control`:** how long browsers may reuse data without asking again. GitHub Pages usually sends `max-age=600`; Cloudflare Pages often makes browsers revalidate.
- **Upload errors:** each host's per-file size limit. Cloudflare Pages allows 25 MiB per file.

Send the screenshot, both curl outputs, the host name and the date with your result.
