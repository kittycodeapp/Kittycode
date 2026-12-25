use std::time::Duration;

use kittycode_protocol::*;
use tokio::io::BufReader;
use tokio::sync::mpsc;

#[tokio::test]
async fn framing_round_trips_unicode_and_extra_headers() {
    let mut buffer = Vec::new();
    write_message(&mut buffer, r#"{"a":"🐈"}"#).await.unwrap();
    buffer.extend_from_slice(b"Content-Type: x\r\ncontent-length: 2\r\n\r\n{}");
    let mut reader = BufReader::new(&buffer[..]);
    assert_eq!(
        read_message(&mut reader).await.unwrap().as_deref(),
        Some(r#"{"a":"🐈"}"#)
    );
    assert_eq!(
        read_message(&mut reader).await.unwrap().as_deref(),
        Some("{}")
    );
    assert_eq!(read_message(&mut reader).await.unwrap(), None);
}

#[tokio::test]
async fn talks_to_a_process_and_reports_its_exit() {
    let (sender, mut receiver) = mpsc::unbounded_channel();
    // Something that echoes every framed message back to us.
    let (command, args) = if cfg!(windows) {
        let echo = "process.stdin.pipe(process.stdout)";
        ("node", vec!["-e".to_string(), echo.to_string()])
    } else {
        ("cat", Vec::new())
    };
    let spec = LaunchSpec {
        command: command.into(),
        args,
        cwd: None,
        env: Default::default(),
        transport: Transport::Stdio,
        port: None,
    };
    let connection = launch(spec, move |event| {
        let _ = sender.send(event);
    })
    .await
    .unwrap();
    connection.send("{\"id\":1}".into()).unwrap();
    let event = tokio::time::timeout(Duration::from_secs(5), receiver.recv())
        .await
        .unwrap();
    assert!(matches!(event, Some(Event::Message(m)) if m == "{\"id\":1}"));

    drop(connection);
    let event = tokio::time::timeout(Duration::from_secs(5), receiver.recv())
        .await
        .unwrap();
    assert!(matches!(event, Some(Event::Closed(_))), "{event:?}");
}

/// npm installs language servers as `.cmd` scripts, which start the server as their child.
#[cfg(windows)]
#[tokio::test]
async fn a_script_and_the_server_it_started_are_both_stopped() {
    let directory = std::env::temp_dir().join(format!("kittycode-cmd-{}", std::process::id()));
    std::fs::create_dir_all(&directory).unwrap();
    let script = directory.join("echo.cmd");
    std::fs::write(
        &script,
        "@node -e \"process.stdin.pipe(process.stdout)\"\r\n",
    )
    .unwrap();

    let (sender, mut receiver) = mpsc::unbounded_channel();
    let spec = LaunchSpec {
        command: script.to_string_lossy().into_owned(),
        args: Vec::new(),
        cwd: None,
        env: Default::default(),
        transport: Transport::Stdio,
        port: None,
    };
    let connection = launch(spec, move |event| {
        let _ = sender.send(event);
    })
    .await
    .unwrap();
    connection.send("{\"id\":1}".into()).unwrap();
    let event = tokio::time::timeout(Duration::from_secs(30), receiver.recv())
        .await
        .unwrap();
    assert!(matches!(event, Some(Event::Message(m)) if m == "{\"id\":1}"));

    // The output only closes when `node`, which holds it too, has ended.
    drop(connection);
    let event = tokio::time::timeout(Duration::from_secs(15), receiver.recv())
        .await
        .unwrap();
    assert!(matches!(event, Some(Event::Closed(_))), "{event:?}");
    let _ = std::fs::remove_dir_all(directory);
}

#[tokio::test]
async fn missing_program_is_a_clear_error() {
    let spec = LaunchSpec {
        command: "kittycode-does-not-exist".into(),
        args: Vec::new(),
        cwd: None,
        env: Default::default(),
        transport: Transport::Stdio,
        port: None,
    };
    let error = launch(spec, |_| {}).await.unwrap_err();
    assert!(error.to_string().contains("kittycode-does-not-exist"));
}

#[tokio::test]
async fn connects_to_a_server_that_already_listens() {
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = listener.local_addr().unwrap().port();
    let server = tokio::spawn(async move {
        let (stream, _) = listener.accept().await.unwrap();
        let (read, mut write) = stream.into_split();
        let mut reader = BufReader::new(read);
        let message = read_message(&mut reader).await.unwrap().unwrap();
        write_message(&mut write, &message).await.unwrap();
        // Ends when the client goes away.
        read_message(&mut reader).await.unwrap()
    });
    let (sender, mut receiver) = mpsc::unbounded_channel();
    let spec = LaunchSpec {
        command: String::new(),
        args: Vec::new(),
        cwd: None,
        env: Default::default(),
        transport: Transport::Connect,
        port: Some(port),
    };
    let connection = launch(spec, move |event| {
        let _ = sender.send(event);
    })
    .await
    .unwrap();
    connection.send("{\"id\":2}".into()).unwrap();
    let event = tokio::time::timeout(Duration::from_secs(5), receiver.recv())
        .await
        .unwrap();
    assert!(matches!(event, Some(Event::Message(m)) if m == "{\"id\":2}"));
    drop(connection);
    assert_eq!(server.await.unwrap(), None);
}
