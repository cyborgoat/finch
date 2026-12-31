use crate::store::{err, Result, Store};
use semver::Version;
use serde::Deserialize;
use std::{process::Command, time::Duration};
use tauri::State;

const RELEASE_API: &str = "https://api.github.com/repos/x21labs/finch/releases/latest";
const RELEASE_PAGE: &str = "https://github.com/x21labs/finch/releases/latest";
const TAG_PREFIX: &str = "https://github.com/x21labs/finch/releases/tag/";

#[derive(Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Destination {
    Folder,
    Downloads,
    Organization,
    Author,
    Source,
    Releases,
    Docs,
    Issues,
    License,
    Ffmpeg,
    Sherpa,
}

// Keep file paths and external destinations under native control.
#[tauri::command]
pub fn open_destination(
    db: State<Store>,
    destination: Destination,
    language: Option<String>,
) -> Result<()> {
    let chinese = language.as_deref() == Some("zh");
    let target = match destination {
        Destination::Folder => db.root.as_os_str(),
        Destination::Downloads if chinese => "https://finch.x21labs.com/zh-CN#download".as_ref(),
        Destination::Downloads => "https://finch.x21labs.com/#download".as_ref(),
        Destination::Organization => "https://github.com/x21labs".as_ref(),
        Destination::Author => "https://github.com/cyborgoat".as_ref(),
        Destination::Source => "https://github.com/x21labs/finch".as_ref(),
        Destination::Releases => RELEASE_PAGE.as_ref(),
        Destination::Docs if chinese => {
            "https://github.com/x21labs/finch/tree/main/docs/zh-CN".as_ref()
        }
        Destination::Docs => "https://github.com/x21labs/finch/tree/main/docs".as_ref(),
        Destination::Issues => "https://github.com/x21labs/finch/issues/new".as_ref(),
        Destination::License => "https://github.com/x21labs/finch/blob/main/LICENSE".as_ref(),
        Destination::Ffmpeg => {
            "https://github.com/x21labs/finch/blob/main/src-tauri/third-party/FFmpeg-LGPL.txt"
                .as_ref()
        }
        Destination::Sherpa => "https://github.com/k2-fsa/sherpa-onnx/blob/master/LICENSE".as_ref(),
    };
    #[cfg(target_os = "macos")]
    let mut command = Command::new("/usr/bin/open");
    #[cfg(windows)]
    let mut command = Command::new("explorer.exe");
    #[cfg(not(any(windows, target_os = "macos")))]
    let mut command = Command::new("xdg-open");
    let mut child = command.arg(target).spawn().map_err(err)?;
    std::thread::spawn(move || {
        let _ = child.wait();
    });
    Ok(())
}

#[tauri::command]
pub async fn check_for_updates(app: tauri::AppHandle) -> Result<Option<String>> {
    latest_release(&app.package_info().version).await
}

fn update_client() -> Result<reqwest::Client> {
    reqwest::Client::builder()
        .https_only(true)
        .user_agent(concat!("Finch/", env!("CARGO_PKG_VERSION")))
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(6))
        .build()
        .map_err(err)
}

async fn latest_release(installed: &Version) -> Result<Option<String>> {
    let client = update_client()?;
    match api_release(&client, installed).await {
        Ok(version) => Ok(version),
        Err(error) => {
            // GitHub's web redirect is independent of anonymous API rate limits.
            eprintln!("Finch release API check failed: {error}");
            redirect_release(&client, installed).await
        }
    }
}

async fn api_release(client: &reqwest::Client, installed: &Version) -> Result<Option<String>> {
    #[derive(Deserialize)]
    struct Release {
        tag_name: String,
    }
    let release = client
        .get(RELEASE_API)
        .header(reqwest::header::ACCEPT, "application/vnd.github+json")
        .send()
        .await
        .map_err(err)?
        .error_for_status()
        .map_err(err)?
        .json::<Release>()
        .await
        .map_err(err)?;
    newer_version(installed, &release.tag_name)
}

async fn redirect_release(client: &reqwest::Client, installed: &Version) -> Result<Option<String>> {
    let response = client
        .get(RELEASE_PAGE)
        .send()
        .await
        .map_err(err)?
        .error_for_status()
        .map_err(err)?;
    if !response.status().is_redirection() {
        return Err("Expected a Finch release redirect".into());
    }
    let location = response
        .headers()
        .get(reqwest::header::LOCATION)
        .and_then(|value| value.to_str().ok())
        .ok_or("Missing Finch release redirect")?;
    redirected_version(installed, location)
}

fn redirected_version(installed: &Version, location: &str) -> Result<Option<String>> {
    let target = reqwest::Url::parse(RELEASE_PAGE)
        .unwrap()
        .join(location)
        .map_err(err)?;
    let tag = target
        .as_str()
        .strip_prefix(TAG_PREFIX)
        .ok_or("Invalid Finch release redirect")?;
    newer_version(installed, tag)
}

fn newer_version(installed: &Version, tag: &str) -> Result<Option<String>> {
    let version = tag
        .strip_prefix('v')
        .and_then(|value| Version::parse(value).ok())
        .filter(|version| version.pre.is_empty() && version.build.is_empty())
        .ok_or("Invalid Finch release tag")?;
    Ok(version
        .cmp_precedence(installed)
        .is_gt()
        .then(|| version.to_string()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    #[ignore = "contacts the public Finch release endpoint"]
    async fn live_finch_update_check() {
        let client = update_client().unwrap();
        let installed = Version::new(0, 0, 0);
        let version = api_release(&client, &installed).await.unwrap().unwrap();
        assert_eq!(
            redirect_release(&client, &installed)
                .await
                .unwrap()
                .as_deref(),
            Some(version.as_str())
        );
        eprintln!("Latest stable Finch release: {version}");
    }

    #[test]
    fn only_accepts_finch_tag_redirects() {
        let installed = Version::new(0, 0, 11);
        assert_eq!(
            redirected_version(&installed, "/x21labs/finch/releases/tag/v0.0.12"),
            Ok(Some("0.0.12".into()))
        );
        assert_eq!(
            redirected_version(
                &installed,
                "https://github.com/x21labs/finch/releases/tag/v0.0.11"
            ),
            Ok(None)
        );
        for path in [
            "//example.org/x21labs/finch/releases/tag/v1.0.0",
            "/x21labs/beam/releases/tag/v1.0.0",
            "/x21labs/finch/releases/tag/v1.0.0-beta",
            "/login",
        ] {
            assert!(redirected_version(&installed, path).is_err());
        }
    }

    #[test]
    fn offers_only_newer_stable_finch_releases() {
        let installed = Version::new(0, 0, 2);
        assert_eq!(
            newer_version(&installed, "v0.0.10"),
            Ok(Some("0.0.10".into()))
        );
        assert_eq!(newer_version(&installed, "v0.0.2"), Ok(None));
        assert_eq!(newer_version(&installed, "v0.0.1"), Ok(None));
        for tag in ["0.1.0", "vv0.1.0", "v0.1", "v0.1.0-beta", "v0.1.0+dev"] {
            assert!(newer_version(&installed, tag).is_err(), "{tag}");
        }
    }
}
