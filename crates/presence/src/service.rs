//! Keeps Discord up to date: connects when there is something to show, spaces updates out as
//! Discord requires, and tries again later when Discord is not running.

use std::future::Future;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde_json::{Value, json};
use tokio::sync::{mpsc, watch};
use tokio::time::{Instant, sleep, sleep_until, timeout};

use crate::ipc::{self, CLOSE, FRAME, HANDSHAKE, PING, PONG, read_frame, write_frame};
use crate::{Editing, activity};

/// How fast the service talks to Discord.
#[derive(Debug, Clone, Copy)]
pub struct Timing {
    /// Discord takes five updates in twenty seconds.
    pub between_updates: Duration,
    /// How long to wait before looking for Discord again.
    pub retry: Duration,
}

impl Default for Timing {
    fn default() -> Self {
        Self {
            between_updates: Duration::from_secs(4),
            retry: Duration::from_secs(15),
        }
    }
}

#[derive(Clone, Default, PartialEq)]
struct Wanted {
    application_id: String,
    activity: Option<Value>,
}

/// Says what the profile should show. Dropping it ends the service and clears the profile.
pub struct Presence {
    wanted: watch::Sender<Wanted>,
    started: u64,
}

/// Discord application ids are snowflakes: a long run of digits.
pub fn is_application_id(id: &str) -> bool {
    (15..=21).contains(&id.len()) && id.bytes().all(|b| b.is_ascii_digit())
}

impl Presence {
    /// Returns the handle and the work behind it, which the caller spawns on a Tokio runtime.
    pub fn new(
        paths: Vec<PathBuf>,
        timing: Timing,
    ) -> (Self, impl Future<Output = ()> + Send + 'static) {
        let (wanted, receiver) = watch::channel(Wanted::default());
        let started = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map_or(0, |since| since.as_secs());
        (Self { wanted, started }, run(receiver, paths, timing))
    }

    /// Shows `editing`. Without a valid application id the profile is left alone.
    pub fn show(&self, application_id: &str, editing: &Editing) {
        if !is_application_id(application_id) {
            return self.clear();
        }
        let next = Wanted {
            application_id: application_id.to_owned(),
            activity: Some(activity(editing, self.started)),
        };
        self.wanted.send_if_modified(|wanted| {
            let changed = *wanted != next;
            *wanted = next;
            changed
        });
    }

    /// Takes the activity off the profile.
    pub fn clear(&self) {
        self.wanted
            .send_if_modified(|wanted| wanted.activity.take().is_some());
    }
}

enum End {
    /// The handle is gone.
    Stop,
    /// Nothing to show any more, or for another application.
    Done,
    /// Discord is not there, or went away.
    Lost,
}

async fn run(mut wanted: watch::Receiver<Wanted>, paths: Vec<PathBuf>, timing: Timing) {
    loop {
        let current = wanted.borrow_and_update().clone();
        if current.activity.is_none() {
            if wanted.changed().await.is_err() {
                return;
            }
            continue;
        }
        match session(&mut wanted, &current.application_id, &paths, timing).await {
            End::Stop => return,
            End::Done => {}
            End::Lost => {
                sleep(timing.retry).await;
                if wanted.has_changed().is_err() {
                    return;
                }
            }
        }
    }
}

async fn session(
    wanted: &mut watch::Receiver<Wanted>,
    application_id: &str,
    paths: &[PathBuf],
    timing: Timing,
) -> End {
    let mut stream = None;
    for path in paths {
        if let Ok(open) = ipc::open(path).await {
            stream = Some(open);
            break;
        }
    }
    let Some(stream) = stream else {
        return End::Lost;
    };
    let (mut reader, mut writer) = tokio::io::split(stream);

    let hello = json!({ "v": 1, "client_id": application_id });
    if write_frame(&mut writer, HANDSHAKE, &hello).await.is_err() {
        return End::Lost;
    }
    // Discord answers with its READY event, or closes if it does not know the application.
    let answer = timeout(Duration::from_secs(5), read_frame(&mut reader)).await;
    if !matches!(answer, Ok(Ok((FRAME, _)))) {
        return End::Lost;
    }

    // Reading happens on its own task: a half read frame must not be dropped by `select!`.
    let (frames_in, mut frames) = mpsc::channel(8);
    let reading = tokio::spawn(async move {
        while let Ok(frame) = read_frame(&mut reader).await {
            if frames_in.send(frame).await.is_err() {
                break;
            }
        }
    });

    static NONCE: AtomicU64 = AtomicU64::new(1);
    let mut sent: Option<Option<Value>> = None;
    let mut next_update = Instant::now();
    let end = loop {
        let current = wanted.borrow_and_update().clone();
        if current.application_id != application_id {
            break End::Done;
        }
        let pending = sent.as_ref() != Some(&current.activity);
        // Taking the activity away is never held back.
        let due = current.activity.is_none() || Instant::now() >= next_update;
        if pending && due {
            let command = json!({
                "cmd": "SET_ACTIVITY",
                "args": { "pid": std::process::id(), "activity": current.activity },
                "nonce": NONCE.fetch_add(1, Ordering::Relaxed).to_string(),
            });
            if write_frame(&mut writer, FRAME, &command).await.is_err() {
                break End::Lost;
            }
            if current.activity.is_none() {
                break End::Done;
            }
            sent = Some(current.activity);
            next_update = Instant::now() + timing.between_updates;
            continue;
        }
        tokio::select! {
            changed = wanted.changed() => if changed.is_err() { break End::Stop },
            () = sleep_until(next_update), if pending => {}
            frame = frames.recv() => match frame {
                Some((PING, data)) => {
                    if write_frame(&mut writer, PONG, &data).await.is_err() {
                        break End::Lost;
                    }
                }
                Some((CLOSE, _)) | None => break End::Lost,
                Some(_) => {}
            },
        }
    };
    reading.abort();
    end
}
