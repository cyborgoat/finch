use crate::{
    capture::{meter, Recorder},
    store::{err, Result, Store},
};
use std::{fs, path::Path, time::Duration};
use tauri::{
    Emitter, Listener, Manager, PhysicalPosition, State, WebviewUrl, WebviewWindow,
    WebviewWindowBuilder, WindowEvent,
};
use tokio::{sync::mpsc, time};

const WIDTH: f64 = 336.;
const HEIGHT: f64 = 48.;
type Point = PhysicalPosition<i32>;

fn placement(origin: Point, size: (u32, u32), scale: f64, saved: Option<Point>) -> Point {
    let pixels = |n: f64| (n * scale).round() as i32;
    let right = origin.x + (size.0 as i32 - pixels(WIDTH)).max(0);
    let bottom = origin.y + (size.1 as i32 - pixels(HEIGHT)).max(0);
    let p = saved.unwrap_or(Point::new(right - pixels(16.), origin.y + pixels(16.)));
    Point::new(p.x.clamp(origin.x, right), p.y.clamp(origin.y, bottom))
}

fn position(main: &WebviewWindow, path: &Path) -> tauri::Result<Option<tauri::Position>> {
    let saved: Option<Point> = fs::read(path)
        .ok()
        .and_then(|s| serde_json::from_slice(&s).ok());
    let previous = match saved {
        Some(p) => main.monitor_from_point(p.x.into(), p.y.into())?,
        None => None,
    };
    let (monitor, saved) = match previous {
        Some(m) => (m, saved),
        None => match main.current_monitor()?.or(main.primary_monitor()?) {
            Some(m) => (m, None),
            None => return Ok(None),
        },
    };
    let area = monitor.work_area();
    // Cocoa uses points across displays, while Windows uses physical pixels.
    let scale = monitor.scale_factor();
    #[cfg(target_os = "macos")]
    let saved = saved.map(|p| tauri::LogicalPosition::new(p.x, p.y).to_physical(scale));
    let point = placement(
        area.position,
        (area.size.width, area.size.height),
        scale,
        saved,
    );
    #[cfg(target_os = "macos")]
    let point = point.to_logical::<f64>(scale);
    Ok(Some(point.into()))
}

fn remember(panel: &WebviewWindow, path: &Path) -> Result<()> {
    let point = panel.outer_position().map_err(err)?;
    #[cfg(target_os = "macos")]
    let point = point.to_logical::<i32>(panel.scale_factor().map_err(err)?);
    fs::write(path, serde_json::to_vec(&point).map_err(err)?).map_err(err)
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "lowercase")]
enum Action {
    Ready,
    Restore,
    Stop,
}

async fn control(
    main: &WebviewWindow,
    panel: &WebviewWindow,
    rec: &State<'_, Recorder>,
    mut actions: mpsc::UnboundedReceiver<Action>,
    path: &Path,
) -> Result<bool> {
    // Keep the full recorder accessible until the controls and event listener mount.
    match time::timeout(Duration::from_secs(10), actions.recv()).await {
        Ok(Some(Action::Ready)) => (),
        Ok(_) => return Ok(false),
        Err(_) => return Err("The floating recorder did not start.".into()),
    }
    if let Some(point) = position(main, path).map_err(err)? {
        panel.set_position(point).map_err(err)?;
    }
    panel.show().map_err(err)?;
    main.minimize().map_err(err)?;
    let mut tick = time::interval(Duration::from_millis(250));
    tick.set_missed_tick_behavior(time::MissedTickBehavior::Skip);
    let mut minimized = false;
    loop {
        tokio::select! {
            action = actions.recv() => match action {
                Some(Action::Ready) => continue,
                Some(Action::Stop) => return Ok(true),
                Some(Action::Restore) | None => return Ok(false),
            },
            _ = tick.tick() => {
                // The user may also restore Finch from the Dock or taskbar.
                if main.is_minimized().map_err(err)? {
                    minimized = true;
                } else if minimized {
                    return Ok(false);
                }
                let status = meter(rec.clone())?;
                if status.elapsed >= crate::media::MAX_SECONDS as f64 {
                    return Ok(true);
                }
                panel.emit_to("recorder", "recorder-time", status).map_err(err)?;
            }
        }
    }
}

// The main webview awaits this command and remains the sole owner of stop_capture
// and its unsaved preview. Neither webview needs a background JS timer.
#[tauri::command]
pub async fn float_recorder(
    window: WebviewWindow,
    rec: State<'_, Recorder>,
    db: State<'_, Store>,
) -> Result<bool> {
    if window.label() != "main" || window.get_webview_window("recorder").is_some() {
        return Err("The floating recorder is already open.".into());
    }
    meter(rec.clone())?;
    let path = db.root.join("recorder-position.json");
    let panel =
        WebviewWindowBuilder::new(&window, "recorder", WebviewUrl::App("index.html".into()))
            .title("Finch")
            .inner_size(WIDTH, HEIGHT)
            .decorations(false)
            .resizable(false)
            .minimizable(false)
            .maximizable(false)
            .shadow(true)
            .always_on_top(true)
            .visible_on_all_workspaces(true)
            .skip_taskbar(true)
            .focused(false)
            .visible(false)
            .build()
            .map_err(err)?;
    let (send, actions) = mpsc::unbounded_channel();
    let sender = send.clone();
    let listener = window.app_handle().listen("recorder-action", move |event| {
        if let Ok(action) = serde_json::from_str(event.payload()) {
            let _ = sender.send(action);
        }
    });
    panel.on_window_event(move |event| match event {
        WindowEvent::CloseRequested { api, .. } => {
            api.prevent_close();
            let _ = send.send(Action::Restore);
        }
        WindowEvent::Destroyed => {
            let _ = send.send(Action::Restore);
        }
        _ => (),
    });
    let outcome = control(&window, &panel, &rec, actions, &path).await;
    window.app_handle().unlisten(listener);
    if panel.is_visible().unwrap_or(false) {
        let _ = remember(&panel, &path);
    }
    let _ = window.unminimize();
    let _ = window.set_focus();
    let _ = panel.destroy();
    outcome
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn fits_scaled_work_area_on_secondary_display() {
        let origin = Point::new(-2560, 48);
        let size = (2560, 1392);
        assert_eq!(placement(origin, size, 2., None), Point::new(-704, 80));
        assert_eq!(
            placement(origin, size, 2., Some(Point::new(-10, 1400))),
            Point::new(-672, 1344)
        );
        let moved = Point::new(-1700, 320);
        assert_eq!(placement(origin, size, 2., Some(moved)), moved);
    }
}
