use serde::{Deserialize, Serialize};
use std::{fs, io::Read, path::PathBuf, sync::Mutex};
use tauri::{AppHandle, Manager, PhysicalPosition, PhysicalSize, Window, WindowEvent};

#[derive(Clone, Copy, Serialize, Deserialize)]
struct Bounds {
    x: i32,
    y: i32,
    width: u32,
    height: u32,
}

#[derive(Default, Serialize, Deserialize)]
struct SavedWindow {
    normal: Option<Bounds>,
    maximized: bool,
}

#[derive(Default)]
pub(crate) struct WindowState(Mutex<SavedWindow>);

fn path(app: &AppHandle) -> Option<PathBuf> {
    Some(app.path().app_data_dir().ok()?.join("window-state.json"))
}

fn visible(window: &tauri::WebviewWindow, bounds: Bounds) -> bool {
    let (x, y) = (i64::from(bounds.x), i64::from(bounds.y));
    window.available_monitors().is_ok_and(|monitors| {
        monitors.iter().any(|monitor| {
            let pos = monitor.position();
            let size = monitor.size();
            let (mx, my) = (i64::from(pos.x), i64::from(pos.y));
            let visible_width =
                (x + i64::from(bounds.width)).min(mx + i64::from(size.width)) - x.max(mx);
            x >= mx
                && x + 80 <= mx + i64::from(size.width)
                && y >= my
                && y + 32 <= my + i64::from(size.height)
                && visible_width >= 160
        })
    })
}

pub(crate) fn restore(app: &AppHandle) {
    let Some(window) = app.get_webview_window("main") else {
        return;
    };
    let Some(file) = path(app).and_then(|path| fs::File::open(path).ok()) else {
        return;
    };
    let Ok(saved) = serde_json::from_reader::<_, SavedWindow>(file.take(4096)) else {
        return;
    };
    if let Some(bounds) = saved.normal.filter(|bounds| {
        bounds.width > 0 && bounds.height > 0 && bounds.width <= 16_384 && bounds.height <= 16_384
    }) {
        if visible(&window, bounds) {
            let _ = window.set_size(PhysicalSize::new(bounds.width, bounds.height));
            let _ = window.set_position(PhysicalPosition::new(bounds.x, bounds.y));
        }
    }
    if saved.maximized {
        let _ = window.maximize();
    }
    if let Ok(mut state) = app.state::<WindowState>().0.lock() {
        *state = saved;
    }
}

fn update(window: &Window) {
    let Ok(false) = window.is_minimized() else {
        return;
    };
    let Ok(maximized) = window.is_maximized() else {
        return;
    };
    if let Ok(mut state) = window.state::<WindowState>().0.lock() {
        state.maximized = maximized;
        if !maximized {
            if let (Ok(position), Ok(size)) = (window.outer_position(), window.inner_size()) {
                if size.width > 0 && size.height > 0 {
                    state.normal = Some(Bounds {
                        x: position.x,
                        y: position.y,
                        width: size.width,
                        height: size.height,
                    });
                }
            }
        }
    }
}

pub(crate) fn save(app: &AppHandle) {
    let Some(path) = path(app) else {
        return;
    };
    let state = app.state::<WindowState>();
    let Ok(saved) = state.0.lock() else {
        return;
    };
    if saved.normal.is_none() && !saved.maximized {
        return;
    }
    let (Some(parent), Ok(content)) = (path.parent(), serde_json::to_vec(&*saved)) else {
        return;
    };
    if fs::create_dir_all(parent).is_ok() {
        let _ = crate::storage::write_atomically(&path, &content);
    }
}

pub(crate) fn handle_event(window: &Window, event: &WindowEvent) {
    if window.label() != "main" {
        return;
    }
    match event {
        WindowEvent::Moved(_)
        | WindowEvent::Resized(_)
        | WindowEvent::ScaleFactorChanged { .. } => update(window),
        WindowEvent::CloseRequested { .. } => {
            update(window);
            save(window.app_handle());
        }
        _ => {}
    }
}
