//! 更新包续传单测共用的本地 HTTP 服务器：可记录 Range 请求、返回 206 / 200、
//! 或按更短的响应体后断开连接来模拟弱网中断。

use std::io::{BufRead, BufReader, Write};
use std::net::{Shutdown, TcpListener, TcpStream};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;

#[derive(Clone, Debug)]
pub(crate) struct RecordedRequest {
    pub path: String,
    pub range: Option<String>,
}

pub(crate) struct Reply {
    pub status: u16,
    pub content_range: Option<String>,
    pub content_length: usize,
    pub body: Vec<u8>,
}

impl Reply {
    pub fn full(body: Vec<u8>) -> Self {
        let content_length = body.len();
        Self {
            status: 200,
            content_range: None,
            content_length,
            body,
        }
    }
}

pub(crate) struct TestServer {
    base: String,
    requests: Arc<Mutex<Vec<RecordedRequest>>>,
    stop: Arc<AtomicBool>,
    handle: Option<thread::JoinHandle<()>>,
}

impl TestServer {
    pub fn start(handler: impl Fn(&RecordedRequest) -> Reply + Send + 'static) -> Self {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        listener.set_nonblocking(true).unwrap();
        let port = listener.local_addr().unwrap().port();
        let requests = Arc::new(Mutex::new(Vec::new()));
        let stop = Arc::new(AtomicBool::new(false));
        let reqs = requests.clone();
        let stop_flag = stop.clone();
        let handle = thread::spawn(move || {
            while !stop_flag.load(Ordering::SeqCst) {
                match listener.accept() {
                    Ok((stream, _)) => serve(stream, &reqs, &handler),
                    Err(err) if err.kind() == std::io::ErrorKind::WouldBlock => {
                        thread::sleep(Duration::from_millis(5));
                    }
                    Err(_) => break,
                }
            }
        });
        Self {
            base: format!("http://127.0.0.1:{port}"),
            requests,
            stop,
            handle: Some(handle),
        }
    }

    pub fn url(&self, path: &str) -> String {
        format!("{}{}", self.base, path)
    }

    pub fn requests(&self) -> Vec<RecordedRequest> {
        self.requests.lock().unwrap().clone()
    }

    pub fn requests_for(&self, path: &str) -> Vec<RecordedRequest> {
        self.requests()
            .into_iter()
            .filter(|req| req.path == path)
            .collect()
    }
}

impl Drop for TestServer {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::SeqCst);
        if let Some(handle) = self.handle.take() {
            let _ = handle.join();
        }
    }
}

fn serve(
    mut stream: TcpStream,
    requests: &Mutex<Vec<RecordedRequest>>,
    handler: &impl Fn(&RecordedRequest) -> Reply,
) {
    let _ = stream.set_read_timeout(Some(Duration::from_secs(2)));
    let mut reader = BufReader::new(match stream.try_clone() {
        Ok(clone) => clone,
        Err(_) => return,
    });
    let mut request_line = String::new();
    if reader.read_line(&mut request_line).unwrap_or(0) == 0 {
        return;
    }
    let path = request_line
        .split_whitespace()
        .nth(1)
        .unwrap_or("/")
        .to_owned();
    let mut range = None;
    loop {
        let mut line = String::new();
        if reader.read_line(&mut line).unwrap_or(0) == 0 || line.trim().is_empty() {
            break;
        }
        if let Some((name, value)) = line.split_once(':') {
            if name.trim().eq_ignore_ascii_case("range") {
                range = Some(value.trim().to_owned());
            }
        }
    }
    let request = RecordedRequest { path, range };
    requests.lock().unwrap().push(request.clone());
    let reply = handler(&request);
    let reason = match reply.status {
        200 => "OK",
        206 => "Partial Content",
        416 => "Range Not Satisfiable",
        _ => "Error",
    };
    let mut head = format!(
        "HTTP/1.1 {} {}\r\nContent-Length: {}\r\nConnection: close\r\n",
        reply.status, reason, reply.content_length
    );
    if let Some(content_range) = reply.content_range {
        head.push_str(&format!("Content-Range: {content_range}\r\n"));
    }
    head.push_str("\r\n");
    let _ = stream.write_all(head.as_bytes());
    let _ = stream.write_all(&reply.body);
    let _ = stream.flush();
    let _ = stream.shutdown(Shutdown::Write);
}

/// 从 `Range: bytes=N-` 提取起始偏移；无 Range 头或格式异常时视为 0。
pub(crate) fn range_offset(request: &RecordedRequest) -> usize {
    request
        .range
        .as_deref()
        .and_then(|value| value.strip_prefix("bytes="))
        .and_then(|value| value.strip_suffix('-'))
        .and_then(|value| value.parse().ok())
        .unwrap_or(0)
}

/// 构造从 `offset` 起的内容响应：`body_len` 小于剩余长度时用于模拟连接中断。
pub(crate) fn partial_reply(offset: usize, payload: &[u8], body_len: usize) -> Reply {
    let total = payload.len();
    let end = (offset + body_len).min(total);
    let body = payload[offset..end].to_vec();
    if offset == 0 {
        Reply {
            status: 200,
            content_range: None,
            content_length: total,
            body,
        }
    } else {
        Reply {
            status: 206,
            content_range: Some(format!("bytes {offset}-{}/{total}", total - 1)),
            content_length: total - offset,
            body,
        }
    }
}
