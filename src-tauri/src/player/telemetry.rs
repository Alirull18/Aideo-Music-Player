#![allow(dead_code)]

use std::sync::atomic::{AtomicU64, AtomicU32, AtomicBool, Ordering};

#[derive(Clone, Debug, Default)]
pub struct PlaybackTelemetry {
    pub attempt_id: Option<String>,
    pub is_buffering: bool,
    pub source_format: super::AudioFormatSnapshot,
    pub decoder_format: super::AudioFormatSnapshot,
}

impl PlaybackTelemetry {
    pub fn begin(&mut self, attempt_id: Option<String>) {
        *self = Self { attempt_id, is_buffering: true, ..Self::default() };
    }
}

pub static SESSION_DOWNLOADED_BYTES: AtomicU64 = AtomicU64::new(0);
pub static CURRENT_DOWNLOAD_SPEED_BPS: AtomicU32 = AtomicU32::new(0);
pub static STREAM_LATENCY_MS: AtomicU32 = AtomicU32::new(0);
pub static ACTIVE_STREAM_BUFFERED_BYTES: AtomicU64 = AtomicU64::new(0);
pub static ACTIVE_STREAM_TOTAL_BYTES: AtomicU64 = AtomicU64::new(0);

/// Consecutive WASAPI Exclusive failures for the CURRENT track
pub static EXCLUSIVE_STREAM_FAILURES: AtomicU32 = AtomicU32::new(0);
/// Ensures the "staying in Shared Mode" toast fires once per budget
pub static EXCLUSIVE_FALLBACK_NOTIFIED: AtomicBool = AtomicBool::new(false);

#[derive(serde::Serialize, Clone, Debug)]
pub struct NetworkTelemetry {
    pub session_downloaded_bytes: u64,
    pub current_download_rate_bps: u32,
    pub latency_ms: u32,
    pub active_stream_buffered_bytes: u64,
    pub active_stream_total_bytes: u64,
}

pub fn get_network_telemetry() -> NetworkTelemetry {
    NetworkTelemetry {
        session_downloaded_bytes: SESSION_DOWNLOADED_BYTES.load(Ordering::Relaxed),
        current_download_rate_bps: CURRENT_DOWNLOAD_SPEED_BPS.load(Ordering::Relaxed),
        latency_ms: STREAM_LATENCY_MS.load(Ordering::Relaxed),
        active_stream_buffered_bytes: ACTIVE_STREAM_BUFFERED_BYTES.load(Ordering::Relaxed),
        active_stream_total_bytes: ACTIVE_STREAM_TOTAL_BYTES.load(Ordering::Relaxed),
    }
}

#[derive(serde::Serialize, Clone, Debug, PartialEq)]
pub struct SignalPathStage {
    pub stage_id: String,
    pub title: String,
    pub subtitle: String,
    pub status: String, // "bit-perfect", "lossless", "enhanced", "resampled", "bypassed"
    pub details: Vec<(String, String)>,
}

#[derive(serde::Serialize, Clone, Debug, PartialEq)]
pub struct SignalPathReport {
    pub overall_fidelity: String, // "Bit-Perfect", "Lossless", "Enhanced", "Downsampled"
    pub color_tone: String,       // "cyan", "green", "purple", "amber"
    pub stages: Vec<SignalPathStage>,
}


#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn new_attempt_clears_previous_source_and_decoder_metadata() {
        let mut telemetry = PlaybackTelemetry::default();
        telemetry.begin(Some("old".into()));
        telemetry.source_format.channels = 2;
        telemetry.source_format.bits_per_sample = Some(24);
        telemetry.decoder_format.channels = 2;
        telemetry.is_buffering = false;
        telemetry.begin(Some("new".into()));
        assert_eq!(telemetry.attempt_id.as_deref(), Some("new"));
        assert!(telemetry.is_buffering);
        assert_eq!(telemetry.source_format, super::super::AudioFormatSnapshot::default());
        assert_eq!(telemetry.decoder_format, super::super::AudioFormatSnapshot::default());
    }
}
