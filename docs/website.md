# Finch website

[finch.x21labs.com](https://finch.x21labs.com) is a static Next.js site hosted on Cloudflare Pages. It builds independently of the Tauri app. From the repository root, run the following commands with Node.js 24.

```sh
npm ci --prefix website
npm --prefix website run dev
```

Open [localhost:3000](http://localhost:3000). Run `npm --prefix website run build` to export the site to `website/out`. Check the preview at desktop and phone widths, including reduced motion and keyboard navigation.

## Content and downloads

Use fictional recordings for the walkthrough and screenshots. The [homepage video](../website/public/demo/finch.mp4) opens on a Chat answer, follows its citation to the transcript, then shows notes and the floating recorder. The Chat poster keeps the answer visible when autoplay is off. The Record and Chat tabs have separate videos. [Record](../website/public/demo/record.mp4) shows the timer above a meeting agenda, including pause, resume and restore. [Chat](../website/public/demo/chat.mp4) reopens a conversation from History, previews June’s comment and plays the transcript from 00:18. Use silent H.264 video and matching WebP posters at 1520 × 1096. Check the play and pause buttons and the reduced-motion view. Keep the posters, workflow images, social preview and icon in sync with the desktop UI. No microphone access or model credentials are needed to view the site.

The website computes a content hash of `public/demo/` when Next.js starts. Each video and screenshot URL includes that revision so browsers fetch the updated walkthrough after a deployment. Restart the development server after replacing media to refresh the revision.

The download buttons target the latest `Finch.dmg` and `Finch-Setup.exe` on [GitHub Releases](https://github.com/x21labs/finch/releases). Keep those filenames stable. The release badge uses `FINCH_RELEASE_TAG` at build time and falls back to the bundled release if unavailable. To preview a different badge, set that variable to a published tag such as `v0.0.3`.

## Production

The [website workflow](../.github/workflows/website.yml) runs on website changes to `main` in `x21labs/finch`, after successful main-branch desktop builds and on manual dispatch. It checks out the organization's main branch. Forks cannot deploy this project. The `website-production` GitHub environment requires `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN` with Cloudflare Pages Edit access to the hosting account.

The Direct Upload project is `finch`, with production branch `main` and host `finch-bao.pages.dev`. Attach `finch.x21labs.com` through Pages → Custom domains and confirm the CNAME for the `finch` subdomain. Verify HTTPS and both installer links after deployment.

For a manual deployment from a trusted checkout of the production branch, sign in to Wrangler, build with the current release tag, then run `npx wrangler@4 pages deploy website/out --project-name=finch --branch=main`. To roll back, promote a previous working deployment in Cloudflare Pages and correct the source on `main` before the next run.
