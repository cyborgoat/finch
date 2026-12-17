# Publish Finch

The [Desktop workflow](../.github/workflows/desktop.yml) publishes a GitHub Release when a push to `main` on `x21labs/finch` changes the version in [frontend/package.json](../frontend/package.json). It compares the state before the entire push with the new commit. Pull requests, other branches and same-version pushes run checks without publishing.

## Prepare a version

1. Choose a new `major.minor.patch` version. Check [existing releases and tags](https://github.com/x21labs/finch/releases) first.
2. In `frontend`, run `npm version X.Y.Z --no-git-tag-version` to update the npm manifest and lockfile. Match that version in `src-tauri/tauri.conf.json` and `src-tauri/Cargo.toml`. Run `cargo metadata --manifest-path src-tauri/Cargo.toml --format-version 1` to refresh the Finch entry in `Cargo.lock`. Review the diff for unrelated changes.
3. Update [release notes](release-notes.md), including the download names and tagged links. Review signing status, platform requirements and [audio dependencies](quickstart.md#build-and-test).
4. Merge or push the changes to `main` together. The [version check](../.github/version.py) rejects version mismatches and existing release tags. Let Actions create the tag.

## What gets published

Native runners build on Apple Silicon, Intel macOS and x64 Windows. Release builds compile [audio-only FFmpeg](../frontend/scripts/build-ffmpeg.sh) from a SHA-256 verified archive, exercise the mixer on a fixture, verify the speaker models, lint the UI, run Rust tests and package Finch. The [DMG script](../frontend/scripts/universal-dmg.sh) combines the two native builds of Finch and FFmpeg with `lipo`, checks both architectures, ad hoc signs the app and verifies the disk image. There are no distribution certificates or notarization credentials in this workflow.

The FFmpeg source, build script and license ship in each app’s `third-party` resources. Only the final job has repository write access. It waits for all three builds, creates the universal disk image and publishes `Finch.dmg` and `Finch-Setup.exe` at the tested commit. Keep these filenames stable for the direct download links.

The [product website](website.md) refreshes the release badge after a successful desktop workflow. Its download buttons always use the latest published assets.

## Recovery

Check the [Desktop runs](https://github.com/x21labs/finch/actions/workflows/desktop.yml). For a transient error, rerun failed jobs. If a fix needs a new commit, push it to `main`, then use **Run workflow** on `main` and select **Publish the current main version after fixing a failed release**. Confirm the version is still unpublished first. Inspect any existing draft or tag before retrying. For an already published release, ship fixes under a new version.
