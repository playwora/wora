// @hiaaryan: The two things only the native window can answer, both macOS.
//
// Full screen: macOS starts animating a window in or out the moment it is asked, and only
// then tells anyone, so the page cannot fade first. The ask itself is held here instead.
// Every route in — the green button, the menu, the shortcut, the app's own call — ends at
// one method on the window, `toggleFullScreen:`; that is replaced with one that tells the
// page, and the page calls `toggle_fullscreen` once it has gone to black.
//
// Resizing: the webview hears when the size changes but not when the drag ends, and a hand
// resting mid-drag changes nothing, so the page cannot tell "paused" from "let go".

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::OnceLock;

use objc2::runtime::{AnyObject, Imp, Sel};
use objc2::{ffi, msg_send, sel};
use tauri::{AppHandle, Emitter, Manager};

type Toggle = unsafe extern "C-unwind" fn(*mut AnyObject, Sel, *mut AnyObject);

static APP: OnceLock<AppHandle> = OnceLock::new();
static ORIGINAL: OnceLock<Toggle> = OnceLock::new();

// @hiaaryan: Set by `toggle_fullscreen` for the one call that is meant to reach the window.
static THROUGH: AtomicBool = AtomicBool::new(false);

// @hiaaryan: The NSWindow behind the main window. Main thread only, as is everything here.
fn main_window(app: &AppHandle) -> Option<*mut AnyObject> {
    Some(app.get_webview_window("main")?.ns_window().ok()?.cast())
}

unsafe extern "C-unwind" fn requested(this: *mut AnyObject, cmd: Sel, sender: *mut AnyObject) {
    let held = !THROUGH.swap(false, Ordering::SeqCst);

    // @hiaaryan: If the page cannot be told, the switch goes ahead unfaded rather than not at all.
    if held
        && APP
            .get()
            .is_some_and(|app| app.emit("fullscreen-request", ()).is_ok())
    {
        return;
    }

    if let Some(original) = ORIGINAL.get() {
        unsafe { original(this, cmd, sender) }
    }
}

// @hiaaryan: Once: a second pass would save the replacement as the original and call itself forever.
pub(crate) fn install(app: &AppHandle) {
    let Some(window) = main_window(app) else {
        return;
    };
    let selector = sel!(toggleFullScreen:);

    unsafe {
        let class = ffi::object_getClass(window);
        let method = ffi::class_getInstanceMethod(class, selector);
        let Some(original) = (!method.is_null())
            .then(|| ffi::method_getImplementation(method))
            .flatten()
        else {
            return;
        };

        if ORIGINAL
            .set(std::mem::transmute::<Imp, Toggle>(original))
            .is_err()
        {
            return;
        }

        let _ = APP.set(app.clone());

        // @hiaaryan: Added to the window's own class, so every other NSWindow keeps the original.
        ffi::class_replaceMethod(
            class.cast_mut(),
            selector,
            std::mem::transmute::<Toggle, Imp>(requested),
            ffi::method_getTypeEncoding(method),
        );
    }
}

// @hiaaryan: The switch itself, for the page to call once nothing of it can be seen.
pub(crate) fn toggle_fullscreen(app: &AppHandle) {
    let Some(window) = main_window(app) else {
        return;
    };

    THROUGH.store(true, Ordering::SeqCst);

    let nobody: *mut AnyObject = std::ptr::null_mut();
    let _: () = unsafe { msg_send![window, toggleFullScreen: nobody] };
}

// @hiaaryan: Whether a hand is still on the window's edge.
pub(crate) fn resizing(app: &AppHandle) -> bool {
    main_window(app).is_some_and(|window| unsafe { msg_send![window, inLiveResize] })
}
