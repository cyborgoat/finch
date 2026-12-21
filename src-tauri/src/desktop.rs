use crate::store::{err, Result, Store};
use serde::Deserialize;
use std::{process::Command, time::Duration};
use tauri::State;

#[derive(Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Destination {
    Folder,
    Releases,
    Docs,
    Issues,
    License,
    Ffmpeg,
    Sherpa,
}

// Keep file paths and external destinations under native control.
#[tauri::command]
pub fn open_destination(db: State<Store>, destination: Destination) -> Result<()> {
    let target = match destination {
        Destination::Folder => db.root.as_os_str(),
        Destination::Releases => "https://github.com/x21labs/finch/releases/latest".as_ref(),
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
pub async fn latest_version() -> Result<String> {
    #[derive(Deserialize)]
    struct Release {
        tag_name: String,
    }
    let release = reqwest::Client::builder()
        .user_agent(concat!("Finch/", env!("CARGO_PKG_VERSION")))
        .timeout(Duration::from_secs(12))
        .build()
        .map_err(err)?
        .get("https://api.github.com/repos/x21labs/finch/releases/latest")
        .send()
        .await
        .map_err(err)?
        .error_for_status()
        .map_err(err)?
        .json::<Release>()
        .await
        .map_err(err)?;
    Ok(release.tag_name.trim_start_matches('v').to_owned())
}
