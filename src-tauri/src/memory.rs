//! glibc allocator tuning (Linux only).
//!
//! Each dictation allocates multi-megabyte transient buffers — the captured
//! 16 kHz PCM (~64 KB per second, held twice: once for transcription, once
//! for the history WAV) plus the transcription engine's per-run mel/FFT
//! scratch (~80 KB per second of audio) — all freed within seconds.
//!
//! glibc's malloc serves allocations above its "mmap threshold" with a
//! private mmap that is returned to the OS on free. But the threshold is
//! *dynamic*: freeing an mmapped block raises it to that block's size (up to
//! 32 MB), so after the first dictation every later large buffer is served
//! from malloc arenas instead. Arena memory freed by the app is cached for
//! reuse, and interleaved small live allocations pin those pages, so the OS
//! never gets them back: RSS grows by roughly the transient-buffer volume of
//! each dictation, is never touched again, and slowly migrates to swap
//! (issue #1792 — measured at ~15 MB retained per 2-minute dictation;
//! pinning the threshold reduced that to ~0.5 MB).
//!
//! Both entry points are no-ops on non-glibc targets (Windows, macOS, musl):
//! this failure mode is specific to glibc's dynamic-threshold heuristic.

/// Pin glibc's mmap threshold so large transient buffers keep taking the
/// mmap path and are returned to the OS as soon as they are freed.
///
/// Must run before the workload allocates (called at the top of `run()`,
/// and of the transcription worker's own `run()`);
/// the cost is an mmap/munmap round-trip per multi-MB buffer, which is
/// negligible at dictation frequency.
#[cfg(all(target_os = "linux", target_env = "gnu"))]
pub fn init_allocator() {
    // SAFETY: FFI call with no memory arguments; mallopt only updates
    // malloc's internal parameters.
    unsafe {
        libc::mallopt(libc::M_MMAP_THRESHOLD, 128 * 1024);
    }
}

#[cfg(not(all(target_os = "linux", target_env = "gnu")))]
pub fn init_allocator() {}

/// Return freed-but-cached malloc arena memory to the OS.
///
/// Called once per finished transcription pipeline (see `FinishGuard`), and
/// by the transcription worker after each run or stream; it
/// sweeps whatever smaller-than-threshold churn still accumulates in the
/// arenas. Takes on the order of a millisecond, off the main thread.
#[cfg(all(target_os = "linux", target_env = "gnu"))]
pub fn trim_freed_memory() {
    // SAFETY: FFI call with no memory arguments; malloc_trim releases whole
    // free pages back to the OS via madvise and is thread-safe.
    unsafe {
        libc::malloc_trim(0);
    }
}

#[cfg(not(all(target_os = "linux", target_env = "gnu")))]
pub fn trim_freed_memory() {}

/// Ask Windows to trim this process's working set, so idle pages can be
/// reclaimed by the OS. Only call this when the main window is hidden or
/// minimized and no recording or transcription is active.
#[cfg(target_os = "windows")]
pub fn trim_working_set() {
    use windows::Win32::System::Memory::{
        SetProcessWorkingSetSizeEx, SETPROCESSWORKINGSETSIZEEX_FLAGS,
    };
    use windows::Win32::System::Threading::GetCurrentProcess;

    // SAFETY: GetCurrentProcess returns a pseudo-handle for this process, and
    // SetProcessWorkingSetSizeEx only changes this process's memory accounting.
    // Passing usize::MAX for both sizes asks Windows to remove as many pages
    // from the working set as it can.
    unsafe {
        let process = GetCurrentProcess();
        if let Err(error) = SetProcessWorkingSetSizeEx(
            process,
            usize::MAX,
            usize::MAX,
            SETPROCESSWORKINGSETSIZEEX_FLAGS(0),
        ) {
            log::debug!("Failed to trim the process working set: {error}");
        }
    }
}

#[cfg(not(target_os = "windows"))]
pub fn trim_working_set() {}

/// Trim the Windows working set only while the main window is hidden or
/// minimized and nothing is recording or transcribing.
pub fn trim_working_set_if_idle(app: &tauri::AppHandle) {
    #[cfg(target_os = "windows")]
    {
        use std::sync::Arc;
        use tauri::Manager;

        let hidden_or_minimized = match app.get_webview_window("main") {
            Some(window) => {
                !window.is_visible().unwrap_or(false) || window.is_minimized().unwrap_or(false)
            }
            None => true,
        };
        if !hidden_or_minimized {
            return;
        }

        let recording = app
            .try_state::<Arc<crate::managers::audio::AudioRecordingManager>>()
            .is_some_and(|audio| audio.is_recording());
        let transcribing = app
            .try_state::<Arc<crate::managers::transcription::TranscriptionManager>>()
            .is_some_and(|transcription| transcription.job_active());
        if recording || transcribing || crate::overlay::is_session_showing() {
            return;
        }

        trim_working_set();
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = app;
    }
}
