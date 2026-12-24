# Publish Finch

The [Desktop workflow](../.github/workflows/desktop.yml) publishes a GitHub Release when a push to `main` on `x21labs/finch` changes the version in [package.json](../package.json). It compares the state before the entire push with the new commit. Pull requests, other branches and same-version pushes run checks without publishing.

Ordinary pushes and pull requests run frontend lint, tests, a production build and locked Rust tests on Windows. The three native installer builds run only for upstream releases and manual checks. Use a manual check before releasing changes specific to macOS.

## Prepare a version

1. Choose a new `major.minor.patch` version. Check [existing releases and tags](https://github.com/x21labs/finch/releases) first.
2. From the repository root, run `npm version X.Y.Z --no-git-tag-version` to update the npm manifest and lockfile. Match that version in `src-tauri/tauri.conf.json` and `src-tauri/Cargo.toml`. Run `cargo metadata --manifest-path src-tauri/Cargo.toml --format-version 1` to refresh the Finch entry in `Cargo.lock`. Review the diff for unrelated changes.
3. Update [release notes](release-notes.md), including the download names and tagged links. Review signing status, platform requirements and [audio dependencies](quickstart.md#build-and-test).
4. Merge or push the changes to `main` together. The [version check](../.github/version.py) rejects version mismatches and existing release tags. Let Actions create the tag.

## What gets published

One Linux runner downloads the pinned FFmpeg source with up to four retries, checks its SHA-256 and uploads it as the `ffmpeg-source` artifact for seven days. The Apple Silicon, Intel Mac and Windows runners each verify that same archive before compiling it. Release builds compile [audio-only FFmpeg](../scripts/build-ffmpeg.sh) from a SHA-256 verified archive, exercise the mixer on a fixture, verify the speaker models, lint the UI, run Rust tests and package Finch. The [DMG script](../scripts/universal-dmg.sh) combines the two native builds of Finch and FFmpeg with `lipo`, checks both architectures, ad hoc signs the app and verifies the disk image. There are no distribution certificates or notarization credentials in this workflow.

The FFmpeg source, build script and license ship in each app’s `third-party` resources. Only the final job has repository write access. It waits for all three builds, creates the universal disk image and publishes `Finch.dmg` and `Finch-X.Y.Z-x64-setup.exe` at the tested commit. Keep `Finch.dmg` stable for its direct download link; the Windows installer includes the version and architecture.

The [product website](website.md) refreshes the release badge after a successful desktop workflow. Its download buttons always use the latest published assets.

## Mac installer window

Local Tauri DMGs and the universal release share the background and icon positions in [tauri.conf.json](../src-tauri/tauri.conf.json) under `bundle.macOS.dmg`. The release script uses `dmgbuild` to write the Finder layout without opening Finder in CI. To reproduce it locally, install the Python packages pinned in the [Desktop workflow](../.github/workflows/desktop.yml) and run `bash scripts/universal-dmg.sh release` with both native Mac ZIPs in `release/`.

To update the guide, edit [render.swift](../src-tauri/dmg/render.swift) and run `swift src-tauri/dmg/render.swift` on macOS. Commit the regenerated `background.tiff`, which includes standard and Retina resolutions. Open the DMG in Finder to check the icon labels and the bottom of the guide. Update the [first-launch instructions](quickstart.md#install-a-release) and the background together when signing changes.

## Build installers without publishing

On `x21labs/finch`, choose **Desktop → Run workflow** on `main` and leave the publish checkbox clear. The workflow runs the release checks and saves both installers in the `finch-installers` artifact for seven days. It leaves tags and published downloads unchanged.

Use a new version for routine fixes so the update checker can detect them. If a published build must be replaced in place, verify both installers against the same tested commit, preserve the download names, move the tag to that commit and keep the release notes in sync with the shipped features.

## Recovery

Check the [Desktop runs](https://github.com/x21labs/finch/actions/workflows/desktop.yml). For a transient error, rerun failed jobs. If a fix needs a new commit, push it to `main`, then use **Run workflow** on `main` and select **Publish the current main version after fixing a failed release**. Confirm the version is still unpublished first. Inspect any existing draft or tag before retrying.
