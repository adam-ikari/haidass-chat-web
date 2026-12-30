//! Minimal wasm ABI for the JSON command bridge. Hosts allocate an input
//! buffer, write UTF-8 JSON, call `ar_request`, then read the output buffer.
//! No wasm-bindgen or external runtime dependency is required.

use std::alloc::{Layout, alloc, dealloc};
use std::slice;
use std::sync::Mutex;

use crate::bridge::handle_command;
use crate::runtime::Runtime;

static RUNTIME: Mutex<Option<Runtime>> = Mutex::new(None);
static OUTPUT: Mutex<Vec<u8>> = Mutex::new(Vec::new());

fn layout(len: u32) -> Option<Layout> {
    if len == 0 {
        return None;
    }
    Layout::from_size_align(len as usize, 1).ok()
}

#[unsafe(no_mangle)]
pub extern "C" fn ar_alloc(len: u32) -> *mut u8 {
    let Some(layout) = layout(len) else {
        return std::ptr::null_mut();
    };
    // SAFETY: layout has non-zero size with alignment 1.
    unsafe { alloc(layout) }
}

#[unsafe(no_mangle)]
pub unsafe extern "C" fn ar_free(ptr: *mut u8, len: u32) {
    if ptr.is_null() {
        return;
    }
    if let Some(layout) = layout(len) {
        // SAFETY: pointer came from ar_alloc with the same length.
        unsafe { dealloc(ptr, layout) };
    }
}

/// Handle one JSON command. Returns 0 on success, 1 on panic recovery.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn ar_request(ptr: *const u8, len: u32) -> i32 {
    let input: &[u8] = if ptr.is_null() || len == 0 {
        &[]
    } else {
        // SAFETY: host keeps the input allocation alive across the call.
        unsafe { slice::from_raw_parts(ptr, len as usize) }
    };
    let result = std::panic::catch_unwind(|| {
        let mut runtime = RUNTIME
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        handle_command(&mut runtime, input)
    });
    match result {
        Ok(output) => {
            let mut buffer = OUTPUT
                .lock()
                .unwrap_or_else(|poisoned| poisoned.into_inner());
            *buffer = output;
            0
        }
        Err(_) => {
            let mut buffer = OUTPUT
                .lock()
                .unwrap_or_else(|poisoned| poisoned.into_inner());
            *buffer = br#"{"ok":false,"error":"runtime panic"}"#.to_vec();
            1
        }
    }
}

#[unsafe(no_mangle)]
pub extern "C" fn ar_output_ptr() -> *const u8 {
    OUTPUT
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .as_ptr()
}

#[unsafe(no_mangle)]
pub extern "C" fn ar_output_len() -> u32 {
    OUTPUT
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .len() as u32
}
