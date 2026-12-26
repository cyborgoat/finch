# Finch website

[finch.x21labs.com](https://finch.x21labs.com) is a static Next.js site hosted on Cloudflare Pages. It builds independently of the Tauri app. From the repository root, run the following commands with Node.js 24.

```sh
npm ci --prefix website
npm --prefix website run dev
```

Open [localhost:3000](http://localhost:3000). Run `npm --prefix website run build` to export the site to `website/out`. Check the preview at desktop and phone widths, including reduced motion and keyboard navigation.

## Languages

The English homepage at `/` and the Simplified Chinese homepage at `/zh-CN` share `app/home.tsx` and `app/site-layout.tsx`. Each route exports static HTML with its own language and metadata. Keep both strings in each `t(english, chinese)` call up to date, including accessible labels. Check that the language switch preserves the section and that links into `docs/zh-CN/` use explicit anchors matching the corresponding English heading IDs.

## Content and downloads

Use fictional meetings throughout the walkthrough. Each poster matches its video’s opening frame so the page stays consistent when autoplay is off.

| Demo | What to check |
| --- | --- |
| [Homepage](../website/public/demo/finch.mp4) | Open on Chat, follow the citation to the transcript, show notes and the floating recorder, then loop back to Chat. |
| [Record](../website/public/demo/record.mp4) | Minimize over the agenda, pause and resume the timer, then restore Finch. |
| [Chat](../website/public/demo/chat.mp4) | Reopen a conversation from History, preview June’s words and play the transcript from 00:18. |

Export silent H.264 video at 1520 × 1096 and 60 fps. Capture or render pointer movement, transitions and waveforms at that frame rate. Save the first frame as a WebP poster with the same base name. Check play, pause, the homepage loop and reduced motion. Keep screenshots and social previews in sync with the desktop UI.

The website computes a content hash of `public/demo/` when Next.js starts. Each video and screenshot URL includes that revision so browsers fetch the updated walkthrough after a deployment. Restart the development server after replacing media to refresh the revision.

The macOS download button targets the latest `Finch.dmg` on [GitHub Releases](https://github.com/x21labs/finch/releases). Keep that filename stable. The Windows button links to `Finch-X.Y.Z-x64-setup.exe` on the release from `FINCH_RELEASE_TAG`. The release badge uses `FINCH_RELEASE_TAG` at build time and falls back to the bundled release if unavailable. To preview a different badge and Windows link, set that variable to a published tag such as `v0.0.1`.

## Production

The [website workflow](../.github/workflows/website.yml) runs on website changes to `main` in `x21labs/finch`, after successful main-branch desktop builds and on manual dispatch. It checks out the organization's main branch. Forks cannot deploy this project. The `website-production` GitHub environment requires `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN` with Cloudflare Pages Edit access to the hosting account.

The Direct Upload project is `finch`, with production branch `main` and host `finch-bao.pages.dev`. Attach `finch.x21labs.com` through Pages → Custom domains and confirm the CNAME for the `finch` subdomain. Verify HTTPS and both installer links after deployment.

For a manual deployment from a trusted checkout of the production branch, sign in to Wrangler, build with the current release tag, then run `npx wrangler@4 pages deploy website/out --project-name=finch --branch=main`. To roll back, promote a previous working deployment in Cloudflare Pages and correct the source on `main` before the next run.
